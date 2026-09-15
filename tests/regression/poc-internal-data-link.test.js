// Regression test for connecting Agency Accountability's POC field to
// Internal Data — the same connection as Team Leader. POC used to offer
// its own "+ Add New..." shortcut against a separately-maintained
// accountManager picklist; picklists.accountManager is now a live getter
// over whoever is designated "Account Manager (POC)" under Internal
// Data's Customer Success team, mapped through known short names (e.g.
// "Alicia Almanza" -> "Alicia") so existing agency records keep working,
// with 'Cancelled' still tacked on (an agency status, not a person, so it
// isn't part of the picklist itself). Verifies the POC field's options
// reflect Internal Data and that the field no longer offers "+ Add New...".
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });

    const derived = await page.evaluate(() => {
      internalTeamMembers = [
        { id: 'poc1', team: 'customerSuccess', name: 'Alicia Almanza', email: 'alicia@lavaautomation.com', designation: 'Account Manager (POC)', designationOther: '', eaFor: '', pos: 0 },
        { id: 'poc2', team: 'customerSuccess', name: 'Brand New POC', email: 'bnp@lavaautomation.com', designation: 'Account Manager (POC)', designationOther: '', eaFor: '', pos: 1 },
        { id: 'notpoc', team: 'customerSuccess', name: 'Edmar Quirante', email: 'edmar@lavaautomation.com', designation: 'Team Lead', designationOther: '', eaFor: '', pos: 2 },
      ];
      return picklists.accountManager.slice();
    });
    assert(derived.includes('Alicia'), 'Expected the known short name "Alicia" to appear for Alicia Almanza, got: ' + derived.join(','));
    assert(derived.includes('Brand New POC'), 'Expected a POC with no known short-name mapping to appear under their full name, got: ' + derived.join(','));
    assert(!derived.includes('Edmar Quirante') && !derived.includes('Ed'), 'Expected a Team Lead, not a POC, to be excluded from the derived list, got: ' + derived.join(','));
    assert(derived.includes('Karla') && derived.includes('Niccole'), 'Expected the legacy default short names to still be present alongside the derived ones, got: ' + derived.join(','));

    // The Agency drawer's POC field: options reflect Internal Data, plus
    // 'Cancelled', and no "+ Add New..." option anymore.
    await page.evaluate(() => { tab = 'agency'; openDrawer(null); });
    await page.waitForTimeout(150);
    const pocState = await page.evaluate(() => {
      const sel = document.querySelector('#drawerBody select[data-k="poc"]');
      return {
        hasPicklistAttr: sel ? sel.dataset.picklist : undefined,
        values: sel ? Array.from(sel.options).map(o => o.value) : [],
      };
    });
    assert(!pocState.hasPicklistAttr, 'Expected the POC select to have no data-picklist attribute (no "+ Add New..." wiring), got: ' + pocState.hasPicklistAttr);
    assert(!pocState.values.includes('__add_new__'), 'Expected no "+ Add New..." option on the POC field, got: ' + pocState.values.join(','));
    assert(pocState.values.includes('Alicia') && pocState.values.includes('Brand New POC'), 'Expected the POC field\'s options to include the Internal-Data-derived names, got: ' + pocState.values.join(','));
    assert(pocState.values.includes('Cancelled'), 'Expected "Cancelled" to still be a POC option (an agency status, not a picklist entry), got: ' + pocState.values.join(','));
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
