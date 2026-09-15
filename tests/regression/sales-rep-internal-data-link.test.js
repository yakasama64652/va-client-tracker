// Regression test for connecting Agency Accountability's Sales Rep field to
// Internal Data — the same connection as Team Leader/POC. picklists.salesRep
// is now a live getter over whoever is designated "Sales Team" under
// Internal Data's Sales team (there's no separate "Sales Rep" designation —
// every non-EA Sales Team member is a sales rep), mapped through known short
// names (e.g. "Johnny Walker" -> "Johnny") so existing agency records keep
// working, with the old static list ('Celina','Johnny','Mike','Austin') kept
// alongside as the legacy fallback rather than dropped.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });

    const derived = await page.evaluate(() => {
      internalTeamMembers = [
        { id: 'sr1', team: 'sales', name: 'Johnny Walker', email: 'johnny@lavaautomation.com', designation: 'Sales Team', designationOther: '', eaFor: '', pos: 0 },
        { id: 'sr2', team: 'sales', name: 'Brand New Rep', email: 'bnr@lavaautomation.com', designation: 'Sales Team', designationOther: '', eaFor: '', pos: 1 },
        { id: 'notrep', team: 'sales', name: 'Some EA', email: 'ea@lavaautomation.com', designation: 'Executive Assistant', designationOther: '', eaFor: 'Johnny Walker', pos: 2 },
      ];
      return picklists.salesRep.slice();
    });
    assert(derived.includes('Johnny'), 'Expected the known short name "Johnny" to appear for Johnny Walker, got: ' + derived.join(','));
    assert(derived.includes('Brand New Rep'), 'Expected a Sales Team member with no known short-name mapping to appear under their full name, got: ' + derived.join(','));
    assert(!derived.includes('Some EA'), 'Expected an Executive Assistant, not a Sales Team member, to be excluded from the derived list, got: ' + derived.join(','));
    // Legacy default short names must still be present so an agency record
    // already set to one of them doesn't go orphaned.
    assert(derived.includes('Celina') && derived.includes('Mike') && derived.includes('Austin'), 'Expected the legacy default short names to still be present alongside the derived ones, got: ' + derived.join(','));

    // Assigning to picklists.salesRep directly must not throw — it just warns.
    const setDidNotThrow = await page.evaluate(() => {
      try { picklists.salesRep = ['Should Not Stick']; return true; } catch (e) { return false; }
    });
    assert(setDidNotThrow, 'Expected assigning to picklists.salesRep to warn, not throw');
    const stillDerived = await page.evaluate(() => picklists.salesRep.includes('Johnny') && !picklists.salesRep.includes('Should Not Stick'));
    assert(stillDerived, 'Expected picklists.salesRep to keep reflecting Internal Data after a direct-assignment attempt, not the assigned value');

    // The Agency drawer's Sales Rep field: options reflect Internal Data,
    // plus the leading blank option it already had.
    await page.evaluate(() => { tab = 'agency'; openDrawer(null); });
    await page.waitForTimeout(150);
    const salesRepState = await page.evaluate(() => {
      const sel = document.querySelector('#drawerBody select[data-k="salesRep"]');
      return { values: sel ? Array.from(sel.options).map(o => o.value) : [] };
    });
    assert(salesRepState.values[0] === '', 'Expected the Sales Rep field to keep its leading blank option, got: ' + salesRepState.values.join(','));
    assert(salesRepState.values.includes('Johnny') && salesRepState.values.includes('Brand New Rep'), 'Expected the Sales Rep field\'s options to include the Internal-Data-derived names, got: ' + salesRepState.values.join(','));
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
