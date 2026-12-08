// Regression test for connecting Agency Accountability's Team Leader
// picklist to Internal Data: picklists.teamLeader is now a live getter
// over whoever is designated "Team Lead" under Internal Data's Customer
// Success team, mapped through known short names (e.g. "Ferdinand Jr.
// Alvarez" -> "RJ") so existing agency records keep working. Legacy names
// are only a fallback until Internal Data lists an active Team Lead. Also
// verifies the Agency drawer's Team Leader field no longer offers its own
// "+ Add New..." shortcut (that now only happens via Internal Data).
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });

    const derived = await page.evaluate(() => {
      internalTeamMembers = [
        { id: 'tl1', team: 'customerSuccess', name: 'Ferdinand Jr. Alvarez', email: 'rj@lavaautomation.com', designation: 'Team Lead', designationOther: '', eaFor: '', pos: 0 },
        { id: 'tl2', team: 'customerSuccess', name: 'Brand New Person', email: 'bnp@lavaautomation.com', designation: 'Team Lead', designationOther: '', eaFor: '', pos: 1 },
        { id: 'notlead', team: 'customerSuccess', name: 'Alicia Almanza', email: 'alicia@lavaautomation.com', designation: 'Account Manager (POC)', designationOther: '', eaFor: '', pos: 2 },
      ];
      return picklists.teamLeader.slice();
    });
    assert(derived.includes('RJ'), 'Expected the known short name "RJ" to appear for Ferdinand Jr. Alvarez, got: ' + derived.join(','));
    assert(derived.includes('Brand New Person'), 'Expected a Team Lead with no known short-name mapping to appear under their full name, got: ' + derived.join(','));
    assert(!derived.includes('Alicia Almanza'), 'Expected an Account Manager (POC), not a Team Lead, to be excluded from the derived list, got: ' + derived.join(','));
    // Once Internal Data lists any active Team Lead it's the whole truth:
    // legacy short names nobody in Internal Data holds (Ed, Vince here) are
    // no longer offered — their accounts go vacant instead (see
    // tl-inactive-vacant.test.js).
    assert(!derived.includes('Ed') && !derived.includes('Vince'), 'Expected legacy names not in Internal Data to drop off once it lists active Team Leads, got: ' + derived.join(','));
    // ...but with Internal Data empty (not loaded yet) the legacy list is
    // the fallback, so the dropdown is never empty.
    const fallback = await page.evaluate(() => { const keep = internalTeamMembers; internalTeamMembers = []; const l = picklists.teamLeader.slice(); internalTeamMembers = keep; return l; });
    assert(fallback.includes('Vince') && fallback.includes('RJ'), 'Expected the legacy list as a fallback while Internal Data is empty, got: ' + fallback.join(','));

    // Assigning to picklists.teamLeader directly must not throw (old code
    // path this used to support) — it just warns and has no effect.
    const setDidNotThrow = await page.evaluate(() => {
      try { picklists.teamLeader = ['Should Not Stick']; return true; } catch (e) { return false; }
    });
    assert(setDidNotThrow, 'Expected assigning to picklists.teamLeader to warn, not throw');
    const stillDerived = await page.evaluate(() => picklists.teamLeader.includes('RJ') && !picklists.teamLeader.includes('Should Not Stick'));
    assert(stillDerived, 'Expected picklists.teamLeader to keep reflecting Internal Data after a direct-assignment attempt, not the assigned value');

    // The Agency drawer's Team Leader field no longer offers "+ Add New...".
    await page.evaluate(() => { tab = 'agency'; openDrawer(null); });
    await page.waitForTimeout(150);
    const teamLeaderSelectState = await page.evaluate(() => {
      const sel = document.querySelector('#drawerBody select[data-k="teamLeader"]');
      return {
        hasPicklistAttr: sel ? sel.dataset.picklist : undefined,
        hasAddNewOption: sel ? Array.from(sel.options).some(o => o.value === '__add_new__') : null,
        hasDerivedOption: sel ? Array.from(sel.options).some(o => o.value === 'RJ') : null,
      };
    });
    assert(!teamLeaderSelectState.hasPicklistAttr, 'Expected the Team Leader select to have no data-picklist attribute (no "+ Add New..." wiring), got: ' + teamLeaderSelectState.hasPicklistAttr);
    assert(teamLeaderSelectState.hasAddNewOption === false, 'Expected no "+ Add New..." option on the Team Leader field');
    assert(teamLeaderSelectState.hasDerivedOption === true, 'Expected the Team Leader field\'s options to include the Internal-Data-derived "RJ"');
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
