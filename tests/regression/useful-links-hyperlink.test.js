// Regression test for: once a Useful Link has both a name and a URL, it
// should render as a clickable hyperlink (not raw inputs), with copy and
// edit icons added alongside the existing delete icon. Clicking edit
// should bring back the inputs, pre-filled and focused on the name field;
// finishing that edit (both fields still filled) should convert it back
// to a hyperlink automatically.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    try { await page.context().grantPermissions(['clipboard-read', 'clipboard-write']); } catch (e) {}
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });
    await page.evaluate(() => { usefulLinks.length = 0; usefulLinksEditing.clear(); saveUsefulLinksLocal(); renderUsefulLinks(); });

    // Add a row and fill in only the name — with the URL still empty, it
    // must stay as plain inputs, not a hyperlink.
    await page.click('#usefulLinksAddBtn');
    await page.fill('#usefulLinksBody [data-ul-name]', 'Onboarding Guide');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(100);
    let hasLink = await page.evaluate(() => !!document.querySelector('#usefulLinksBody .ul-link'));
    assert(!hasLink, 'A row with only a name (no URL yet) should not render as a hyperlink');
    let hasInputs = await page.evaluate(() => !!document.querySelector('#usefulLinksBody [data-ul-name]'));
    assert(hasInputs, 'A row with only a name should still show editable inputs');

    // Now fill in the URL and tab away (a real focus-driven blur, not a
    // programmatic one) — this must NOT kick focus out of the field
    // before the value is committed (see usefulLinkFinishEdit's comment).
    await page.fill('#usefulLinksBody [data-ul-url]', 'https://example.com/onboarding');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(150);

    const linkInfo = await page.evaluate(() => {
      const a = document.querySelector('#usefulLinksBody .ul-link');
      return a ? { text: a.textContent, href: a.getAttribute('href'), target: a.target } : null;
    });
    assert(linkInfo, 'Expected the row to render as a hyperlink once both name and URL are filled');
    assert(linkInfo.text === 'Onboarding Guide', `Expected the hyperlink text to be the link's name, got: ${linkInfo.text}`);
    assert(linkInfo.href === 'https://example.com/onboarding', `Expected the hyperlink href to be the link's URL, got: ${linkInfo.href}`);
    assert(linkInfo.target === '_blank', 'Expected the hyperlink to open in a new tab');

    hasInputs = await page.evaluate(() => !!document.querySelector('#usefulLinksBody [data-ul-name]'));
    assert(!hasInputs, 'Expected the raw inputs to be gone once the row converted to a hyperlink');

    // Copy icon: must put the URL on the clipboard.
    const copyBtn = await page.$('#usefulLinksBody [data-ul-copy]');
    assert(copyBtn, 'Expected a copy-link icon button on the hyperlink row');
    await copyBtn.click();
    await page.waitForTimeout(150);
    const clipboardText = await page.evaluate(() => navigator.clipboard.readText()).catch(() => null);
    if (clipboardText !== null) {
      assert(clipboardText === 'https://example.com/onboarding', `Expected the copy button to copy the link's URL, clipboard has: ${clipboardText}`);
    }
    const toastShown = await page.evaluate(() => document.getElementById('toast')?.classList.contains('show'));
    assert(toastShown, 'Expected a confirmation toast after copying the link');

    // Edit icon: must bring back editable inputs, pre-filled, focused on name.
    const editBtn = await page.$('#usefulLinksBody [data-ul-edit]');
    assert(editBtn, 'Expected an edit icon button on the hyperlink row');
    await editBtn.click();
    await page.waitForTimeout(150);
    const editState = await page.evaluate(() => {
      const nameInp = document.querySelector('#usefulLinksBody [data-ul-name]');
      const urlInp = document.querySelector('#usefulLinksBody [data-ul-url]');
      return {
        nameVal: nameInp ? nameInp.value : null,
        urlVal: urlInp ? urlInp.value : null,
        nameFocused: document.activeElement === nameInp,
      };
    });
    assert(editState.nameVal === 'Onboarding Guide', `Expected the edit inputs to be pre-filled with the existing name, got: ${editState.nameVal}`);
    assert(editState.urlVal === 'https://example.com/onboarding', `Expected the edit inputs to be pre-filled with the existing URL, got: ${editState.urlVal}`);
    assert(editState.nameFocused, 'Expected clicking Edit to focus the name field');

    // Change the name and finish editing — should convert back to a
    // hyperlink automatically, showing the updated name.
    await page.fill('#usefulLinksBody [data-ul-name]', 'Onboarding Guide (Updated)');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(150);
    const updatedLinkText = await page.evaluate(() => document.querySelector('#usefulLinksBody .ul-link')?.textContent);
    assert(updatedLinkText === 'Onboarding Guide (Updated)', `Expected the hyperlink to reflect the edited name, got: ${updatedLinkText}`);

    // Delete icon must still work from the hyperlink (display) row.
    await page.click('#usefulLinksBody [data-ul-remove]');
    await page.waitForTimeout(100);
    const remaining = await page.evaluate(() => usefulLinks.length);
    assert(remaining === 0, `Expected the link to be removed, but usefulLinks still has ${remaining} entr${remaining === 1 ? 'y' : 'ies'}`);
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
