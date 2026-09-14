// Regression test for adding a new POC (Account Manager) option from the
// Agency Accountability drawer. POC used to be a frozen opts array
// (Alicia/Karla/Niccole/Cancelled) with no way to add a name; it now reads
// live from the same accountManager picklist already used elsewhere in the
// app (Client Notes' Account Manager field, the Client Show Rate panel's
// AM filter, and the new Show Rate Report AM filter), via a getter, plus a
// fixed 'Cancelled' status value that isn't a real manager name and so
// isn't part of that picklist. Verifies: the POC select offers "+ Add
// New...", picking it opens the shared picklist-name modal, saving a new
// name adds it to picklists.accountManager, selects it on the field, and
// makes it available immediately elsewhere (the drawer field re-rendered
// fresh) — and that 'Cancelled' is still present throughout.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });

    await page.evaluate(() => { tab = 'agency'; openDrawer(null); });
    await page.waitForTimeout(150);

    const initial = await page.evaluate(() => {
      const sel = document.querySelector('#drawerBody select[data-k="poc"]');
      return {
        hasPicklistAttr: sel ? sel.dataset.picklist : null,
        values: sel ? Array.from(sel.options).map(o => o.value) : [],
      };
    });
    assert(initial.hasPicklistAttr === 'accountManager', 'Expected the POC select to carry data-picklist="accountManager", got: ' + initial.hasPicklistAttr);
    assert(['Alicia', 'Karla', 'Niccole', 'Cancelled'].every(v => initial.values.includes(v)), 'Expected POC to include Alicia/Karla/Niccole/Cancelled, got: ' + initial.values.join(','));
    assert(initial.values.includes('__add_new__'), 'Expected a "+ Add New..." option on the POC select, got: ' + initial.values.join(','));

    // Picking "+ Add New..." opens the shared picklist-name modal.
    await page.selectOption('#drawerBody select[data-k="poc"]', '__add_new__');
    await page.waitForTimeout(150);
    const modalState = await page.evaluate(() => ({
      open: document.getElementById('picklistOverlay').classList.contains('open'),
      title: document.getElementById('picklistTitle').textContent,
    }));
    assert(modalState.open, 'Expected selecting "+ Add New..." on POC to open the picklist-name modal');
    assert(modalState.title === 'Add Account Manager', 'Expected the modal title to read "Add Account Manager" (POC\'s values are Account Manager names), got: ' + modalState.title);

    // Save a brand-new name.
    await page.fill('#picklistNameInput', 'Priya');
    await page.click('#picklistSaveBtn');
    await page.waitForTimeout(150);

    const afterSave = await page.evaluate(() => {
      const sel = document.querySelector('#drawerBody select[data-k="poc"]');
      return {
        modalClosed: !document.getElementById('picklistOverlay').classList.contains('open'),
        selectValue: sel ? sel.value : null,
        selectHasOption: sel ? Array.from(sel.options).some(o => o.value === 'Priya') : false,
        picklistHasIt: picklists.accountManager.includes('Priya'),
      };
    });
    assert(afterSave.modalClosed, 'Expected the picklist modal to close after saving');
    assert(afterSave.picklistHasIt, 'Expected "Priya" to be added to picklists.accountManager');
    assert(afterSave.selectHasOption, 'Expected the POC select to gain a "Priya" option immediately');
    assert(afterSave.selectValue === 'Priya', 'Expected the POC select to be set to the newly-added name, got: ' + afterSave.selectValue);

    // Re-opening the drawer fresh (a new record) shows the new name as a
    // normal option, and 'Cancelled' is still there — nothing got dropped.
    await page.evaluate(() => { closeDrawer(); openDrawer(null); });
    await page.waitForTimeout(150);
    const fresh = await page.evaluate(() => {
      const sel = document.querySelector('#drawerBody select[data-k="poc"]');
      return sel ? Array.from(sel.options).map(o => o.value) : [];
    });
    assert(fresh.includes('Priya'), 'Expected "Priya" to persist as a normal POC option on a freshly-opened drawer, got: ' + fresh.join(','));
    assert(fresh.includes('Cancelled'), 'Expected "Cancelled" to still be a POC option after adding a new Account Manager name, got: ' + fresh.join(','));
    assert(fresh.includes('Alicia') && fresh.includes('Karla') && fresh.includes('Niccole'), 'Expected the original Alicia/Karla/Niccole names to still be present, got: ' + fresh.join(','));
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
