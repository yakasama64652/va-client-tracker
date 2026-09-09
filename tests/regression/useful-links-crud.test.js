// Regression test for the "Useful links/templates" sidebar section:
// add/edit/remove must update both the in-memory usefulLinks array and
// the rendered rows in #usefulLinksBody, and localStorage must retain the
// list so the section still has content after a reload with no network.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    // The login overlay sits on top of the whole app until a session
    // exists; hiding it here is just to let real clicks reach the sidebar
    // underneath — this test is about the Useful Links wiring, not login.
    await page.evaluate(() => {
      const ov = document.getElementById('loginOverlay');
      if (ov) ov.style.display = 'none';
    });

    // Start from a clean slate regardless of whatever localStorage already had.
    await page.evaluate(() => {
      usefulLinks.length = 0;
      saveUsefulLinksLocal();
      renderUsefulLinks();
    });

    let rowCount = await page.evaluate(() => document.querySelectorAll('#usefulLinksBody .ul-row').length);
    assert(rowCount === 0, 'Expected 0 rows after clearing, got ' + rowCount);
    const emptyText = await page.evaluate(() => document.getElementById('usefulLinksBody').textContent);
    assert(emptyText.includes('No links yet'), 'Expected empty-state message, got: ' + emptyText);

    // Add
    await page.click('#usefulLinksAddBtn');
    rowCount = await page.evaluate(() => document.querySelectorAll('#usefulLinksBody .ul-row').length);
    assert(rowCount === 1, 'Expected 1 row after clicking add, got ' + rowCount);

    // Fill in name + url via real keystrokes (so this exercises the actual oninput wiring)
    await page.fill('#usefulLinksBody [data-ul-name]', 'Onboarding Guide');
    await page.fill('#usefulLinksBody [data-ul-url]', 'https://example.com/onboarding');
    // Blur the url field so its onchange (which re-renders the row to show
    // the new "open link" icon) settles before the next click. Without this,
    // the click on Remove itself triggers that blur mid-gesture, replacing
    // the button under the pointer with a new DOM node between mousedown and
    // mouseup — the browser then never fires 'click' since the two don't
    // match, silently swallowing that first click. Same race a real person
    // could hit by editing a URL and clicking Remove in one motion.
    await page.keyboard.press('Tab');
    await page.waitForTimeout(100);

    const stored = await page.evaluate(() => usefulLinks[0]);
    assert(stored.name === 'Onboarding Guide', 'usefulLinks[0].name not updated by typing, got: ' + JSON.stringify(stored));
    assert(stored.url === 'https://example.com/onboarding', 'usefulLinks[0].url not updated by typing, got: ' + JSON.stringify(stored));

    // localStorage persistence — don't assume the exact key name, just
    // confirm SOMETHING with this link name landed in localStorage.
    const anyKeyHasIt = await page.evaluate(() => {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        const v = localStorage.getItem(k) || '';
        if (v.includes('Onboarding Guide')) return true;
      }
      return false;
    });
    assert(anyKeyHasIt, 'Expected the new link to be persisted to localStorage');

    // Remove
    await page.click('#usefulLinksBody [data-ul-remove]');
    rowCount = await page.evaluate(() => document.querySelectorAll('#usefulLinksBody .ul-row').length);
    assert(rowCount === 0, 'Expected 0 rows after removing, got ' + rowCount);
    const lenAfterRemove = await page.evaluate(() => usefulLinks.length);
    assert(lenAfterRemove === 0, 'Expected usefulLinks array to be empty after removing, got length ' + lenAfterRemove);
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
