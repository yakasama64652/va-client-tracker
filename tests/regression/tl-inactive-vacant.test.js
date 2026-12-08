// Regression test: a Team Leader marked Inactive (or removed) in Internal
// Data — e.g. Vince — drops off every Team Leader dropdown, and every
// account still carrying their name shows a blank (vacant) Team Leader:
// in the agency table, the Agency drawer's select, and Team Lead grouping.
// Marking them Active again before the account is saved brings the name
// back; the parked name (_tlVacated) never reaches the database payload.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });

    const r = await page.evaluate(() => {
      internalTeamMembers = [
        { id: 'tl1', status: 'active', team: 'customerSuccess', name: 'Ferdinand Jr. Alvarez', designation: 'Team Lead', pos: 0 },
        { id: 'tl2', status: 'active', team: 'customerSuccess', name: 'Martin Dominic Salcedo', designation: 'Team Lead', pos: 1 },
        { id: 'tl3', status: 'inactive', team: 'customerSuccess', name: 'Vincent Gasmin', designation: 'Team Lead', pos: 2 },
      ];
      store.agency = [
        { id: 'a1', agency: 'Harbor Agency', teamLeader: 'Vince', status: 'Active' },
        { id: 'a2', agency: 'RJ Agency', teamLeader: 'RJ', status: 'Active' },
        { id: 'a3', agency: 'Full Name Agency', teamLeader: 'Martin Dominic Salcedo', status: 'Active' },
      ];
      tab = 'agency'; refreshUI();
      const byId = id => store.agency.find(a => a.id === id);
      return {
        list: picklists.teamLeader.slice(),
        v: byId('a1').teamLeader, rj: byId('a2').teamLeader, full: byId('a3').teamLeader,
        payload: fieldsOnly('agency', byId('a1')),
      };
    });
    assert(!r.list.includes('Vince'), 'Expected inactive Vince to be gone from the Team Leader dropdown, got: ' + r.list.join(','));
    assert(r.list.includes('RJ') && r.list.includes('Martin'), 'Expected active Team Leads in the dropdown, got: ' + r.list.join(','));
    assert(r.v === '', 'Expected the account led by inactive Vince to show a blank Team Leader, got: ' + r.v);
    assert(r.rj === 'RJ' && r.full === 'Martin Dominic Salcedo', 'Expected accounts of active Team Leads (short or full name) untouched, got: ' + r.rj + ' / ' + r.full);
    assert(!('_tlVacated' in r.payload) && r.payload.teamLeader === '', 'Expected the save payload to carry only SCHEMA fields with a blank Team Leader, got: ' + JSON.stringify(r.payload));

    // The table shows no "Vince" anywhere, and the drawer select sits on blank.
    const tableHasVince = await page.evaluate(() => /\bVince\b/.test(document.getElementById('tbody') ? document.getElementById('tbody').textContent : document.body.textContent));
    assert(!tableHasVince, 'Expected no "Vince" left in the agency table');
    const drawer = await page.evaluate(() => {
      openDrawer(store.agency.findIndex(a => a.id === 'a1'));
      const sel = document.querySelector('#drawerBody select[data-k="teamLeader"]');
      return sel ? { value: sel.value, opts: [...sel.options].map(o => o.value) } : null;
    });
    assert(drawer && drawer.value === '' && !drawer.opts.includes('Vince'), 'Expected the drawer Team Leader select blank with no Vince option, got: ' + JSON.stringify(drawer));
    await page.evaluate(() => { try { closeDrawer(); } catch (e) {} });

    // Removed outright (row deleted) behaves the same as Inactive.
    const removed = await page.evaluate(() => {
      internalTeamMembers = internalTeamMembers.filter(m => m.id !== 'tl2');
      refreshUI();
      return { list: picklists.teamLeader.slice(), full: store.agency.find(a => a.id === 'a3').teamLeader };
    });
    assert(!removed.list.includes('Martin') && removed.full === '', 'Expected a removed Team Lead to drop off and their account to go vacant, got: ' + JSON.stringify(removed));

    // Marked Active again before any save: the name comes back.
    const back = await page.evaluate(() => {
      internalTeamMembers.find(m => m.id === 'tl3').status = 'active';
      refreshUI();
      return { list: picklists.teamLeader.slice(), v: store.agency.find(a => a.id === 'a1').teamLeader };
    });
    assert(back.list.includes('Vince') && back.v === 'Vince', 'Expected reactivating Vince to restore him and his account, got: ' + JSON.stringify(back));
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
