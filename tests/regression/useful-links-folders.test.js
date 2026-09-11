// Regression test for folders in "Useful links/templates". A folder is
// just another row in the same usefulLinks array (isFolder:true), and a
// link nested inside one just carries that folder's id as folderId —
// existing top-level links/behavior must stay completely unaffected.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'load' });
    await page.waitForTimeout(800);
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });
    await page.evaluate(() => {
      usefulLinks.length = 0; usefulLinksEditing.clear(); usefulFoldersExpanded.clear();
      saveUsefulLinksLocal(); renderUsefulLinks();
    });

    // The header "+" (top-level add) must still add a plain top-level
    // link — regression check for a real bug caught while building this:
    // wiring .onclick = usefulLinkAdd directly (instead of a wrapper)
    // passes the click MouseEvent as the folderId argument.
    await page.click('#usefulLinksAddBtn');
    const topLevelAfterHeaderAdd = await page.evaluate(() => ({ count: usefulLinks.length, folderId: usefulLinks[0].folderId }));
    assert(topLevelAfterHeaderAdd.count === 1, `Expected the header + button to add exactly one row, got ${topLevelAfterHeaderAdd.count}`);
    assert(topLevelAfterHeaderAdd.folderId == null, `Expected the header + button to add a TOP-LEVEL link (folderId null), got folderId: ${JSON.stringify(topLevelAfterHeaderAdd.folderId)}`);
    await page.click('#usefulLinksBody [data-ul-remove]'); // clean up before the real test below

    // Create a folder.
    await page.click('#usefulFolderAddBtn');
    await page.waitForTimeout(100);
    const folderCreated = await page.evaluate(() => usefulLinks.find(r => r.isFolder));
    assert(folderCreated, 'Expected clicking the folder-add button to create a folder row');
    const folderId = folderCreated.id;
    const nameFocused = await page.evaluate((fid) => document.activeElement === document.querySelector(`[data-ul-folder-name="${fid}"]`), folderId);
    assert(nameFocused, 'Expected the new folder\'s name field to be focused immediately');

    // Rename it.
    await page.fill(`[data-ul-folder-name="${folderId}"]`, 'Onboarding Docs');
    await page.waitForTimeout(100);
    const renamed = await page.evaluate((fid) => usefulLinks.find(r => r.id === fid).name, folderId);
    assert(renamed === 'Onboarding Docs', `Expected the folder to be renamed, got: ${renamed}`);

    // Add a link inside the folder via its own + button.
    await page.click(`[data-ul-folder-addlink="${folderId}"]`);
    await page.waitForTimeout(100);
    const nested = await page.evaluate((fid) => usefulLinks.find(r => !r.isFolder && r.folderId === fid), folderId);
    assert(nested, 'Expected a new link to be created with folderId set to the folder it was added from');
    const nestedId = nested.id;

    const linkInputFocused = await page.evaluate((lid) => document.activeElement === document.querySelector(`[data-ul-name="${lid}"]`), nestedId);
    assert(linkInputFocused, 'Expected the new nested link\'s name field to be focused');

    // Fill it in — must still convert to a hyperlink exactly like a
    // top-level link does, just rendered inside the folder's body.
    await page.fill(`[data-ul-name="${nestedId}"]`, 'Onboarding Checklist');
    await page.fill(`[data-ul-url="${nestedId}"]`, 'https://docs.google.com/document/d/abc');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(150);

    const nestedLink = await page.evaluate((lid) => {
      const folderBody = document.querySelector(`[data-ul-folder-toggle]`).closest('.ul-folder').querySelector('.ul-folder-body');
      const a = folderBody ? folderBody.querySelector('.ul-link') : null;
      return a ? { text: a.textContent, href: a.getAttribute('href') } : null;
    }, nestedId);
    assert(nestedLink, 'Expected the nested link to render as a hyperlink inside the folder body once both fields are filled');
    assert(nestedLink.text === 'Onboarding Checklist', `Expected the nested hyperlink text to match, got: ${nestedLink.text}`);
    assert(nestedLink.href === 'https://docs.google.com/document/d/abc', `Expected the nested hyperlink href to match, got: ${nestedLink.href}`);

    // Collapse/expand toggle.
    let bodyVisible = await page.evaluate((fid) => !!document.querySelector(`.ul-folder-body`), folderId);
    assert(bodyVisible, 'Expected the folder body to be visible (expanded) by default after creation');
    await page.click(`[data-ul-folder-toggle="${folderId}"]`);
    await page.waitForTimeout(100);
    bodyVisible = await page.evaluate(() => !!document.querySelector('.ul-folder-body'));
    assert(!bodyVisible, 'Expected the folder body to be hidden after collapsing it');
    await page.click(`[data-ul-folder-toggle="${folderId}"]`);
    await page.waitForTimeout(100);
    bodyVisible = await page.evaluate(() => !!document.querySelector('.ul-folder-body'));
    assert(bodyVisible, 'Expected the folder body to be visible again after expanding it back');

    // Deleting a folder must NOT delete the links inside it — they move
    // back to the top level instead.
    await page.click(`[data-ul-folder-remove="${folderId}"]`);
    await page.waitForTimeout(100);
    const afterFolderDelete = await page.evaluate((lid) => {
      const link = usefulLinks.find(r => r.id === lid);
      return { linkStillExists: !!link, linkFolderId: link ? link.folderId : undefined, folderStillExists: usefulLinks.some(r => r.isFolder) };
    }, nestedId);
    assert(afterFolderDelete.linkStillExists, 'Deleting a folder must not delete the links that were inside it');
    assert(afterFolderDelete.linkFolderId == null, `Expected the link to move back to top-level (folderId null) after its folder was deleted, got: ${JSON.stringify(afterFolderDelete.linkFolderId)}`);
    assert(!afterFolderDelete.folderStillExists, 'Expected the folder row itself to be gone after deleting it');
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
