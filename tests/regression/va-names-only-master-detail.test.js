// Regression test for "VA Names Only" (Agency Accountability) being
// rebuilt as the same master/detail split as "All Details" — a
// scrollable VA list on the left (across every filtered agency), one
// VA's full record on the right — instead of one 13-column table row
// per VA. Reuses the exact same field-grid classes as the agency detail
// panel (.amd-grid etc.) for visual consistency, and the exact same
// inline-edit spans, Scorecard buttons, and Edit/Remove VA wiring the
// old table row used. Verifies: the list spans VAs from multiple
// agencies, selecting one updates the detail panel (including which
// agency it belongs to), search still narrows the list with a sensible
// fallback, Edit/Remove VA still wire to the same functions, the
// inline-editable fields are the same ones as before, and switching to
// "All Details" / "Org Chart" still works.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });

    await page.evaluate(() => {
      store.agency = [
        { id: 'ag1', agency: 'Sutkay Insurance', status: 'Active' },
        { id: 'ag2', agency: 'Harbor Vale Agency', status: 'Email' },
      ];
      store.vas = [
        { id: 'va1', agency_id: 'ag1', name: 'Alejandre Liwag', email: 'alejandre@x.com', checkinStatus: 'Check in as Needed', typeOfVa: 'General VA', retention: 'Active', status: 'Email', notes: 'doing great' },
        { id: 'va2', agency_id: 'ag2', name: 'Maria Santos', email: 'maria@x.com', checkinStatus: 'Week 3', retention: 'Client Concern', status: 'Zoom' },
      ];
      store.notes = []; store.activity = []; store.scorecards = [];
      setTab('agency');
      agencyVaViewMode = 'flat'; // "VA Names Only"
      buildFilters();
      render();
    });

    // The list spans VAs from BOTH agencies; the first is selected by default.
    const initial = await page.evaluate(() => ({
      hasWrap: !!document.querySelector('.amd-wrap'),
      itemCount: document.querySelectorAll('.amd-list-item').length,
      detailTitle: document.querySelector('.amd-detail-head h2')?.textContent,
      detailAgency: document.querySelector('.amd-detail-agency')?.textContent,
    }));
    assert(initial.hasWrap, 'Expected the master/detail layout for "VA Names Only" too');
    assert(initial.itemCount === 2, 'Expected both VAs (from both agencies) in the list, got: ' + initial.itemCount);
    assert(initial.detailTitle === 'Alejandre Liwag', 'Expected the first VA selected by default, got: ' + initial.detailTitle);
    assert(initial.detailAgency === 'Sutkay Insurance', 'Expected the detail panel to name which agency the VA belongs to, got: ' + initial.detailAgency);

    // Clicking a different VA updates the detail panel, including its agency.
    await page.evaluate(() => { [...document.querySelectorAll('.amd-list-item')].find(el => el.textContent.includes('Maria Santos')).click(); });
    const afterSelect = await page.evaluate(() => ({
      detailTitle: document.querySelector('.amd-detail-head h2')?.textContent,
      detailAgency: document.querySelector('.amd-detail-agency')?.textContent,
      emailShown: document.querySelector('.amd-grid').textContent.includes('maria@x.com'),
    }));
    assert(afterSelect.detailTitle === 'Maria Santos', 'Expected selecting a VA to update the detail panel, got: ' + afterSelect.detailTitle);
    assert(afterSelect.detailAgency === 'Harbor Vale Agency', 'Expected the detail panel to show that VA\'s own agency, got: ' + afterSelect.detailAgency);
    assert(afterSelect.emailShown, 'Expected the selected VA\'s own email in the detail grid');

    // Search still narrows the list, with a sensible fallback when the
    // selected VA gets filtered out.
    const searched = await page.evaluate(() => {
      search = 'Alejandre';
      render();
      return { itemCount: document.querySelectorAll('.amd-list-item').length, detailTitle: document.querySelector('.amd-detail-head h2')?.textContent };
    });
    assert(searched.itemCount === 1, 'Expected search to narrow the VA list to 1 match, got: ' + searched.itemCount);
    assert(searched.detailTitle === 'Alejandre Liwag', 'Expected the detail panel to fall back to the only remaining match, got: ' + searched.detailTitle);
    await page.evaluate(() => { search = ''; render(); });

    // Edit VA / Remove VA still wire to the exact same functions.
    const editDelete = await page.evaluate(() => {
      let editedFor = null, deletedId = null;
      window.__origOpenVaDrawer = openVaDrawer; window.__origConfirmDeleteVa = confirmDeleteVa;
      openVaDrawer = (agencyId, vaId) => { editedFor = { agencyId, vaId }; };
      confirmDeleteVa = (id) => { deletedId = id; };
      document.querySelector('.amd-detail-head [data-va-edit]').click();
      document.querySelector('.amd-detail-head [data-va-del]').click();
      openVaDrawer = window.__origOpenVaDrawer; confirmDeleteVa = window.__origConfirmDeleteVa;
      return { editedFor, deletedId };
    });
    assert(editDelete.editedFor && editDelete.editedFor.agencyId === 'ag1' && editDelete.editedFor.vaId === 'va1', 'Expected Edit VA to open the drawer for the selected VA, got: ' + JSON.stringify(editDelete.editedFor));
    assert(editDelete.deletedId === 'va1', 'Expected Remove VA to call confirmDeleteVa with the selected VA\'s id, got: ' + editDelete.deletedId);

    // The same inline-editable Check-in Status control as the old table row.
    const inlineCheckin = await page.evaluate(() => {
      const el = document.querySelector('.amd-detail-head ~ .amd-grid [data-inline-kind="va-checkinStatus"]');
      return el ? { id: el.dataset.inlineId, val: el.dataset.inlineVal } : null;
    });
    assert(inlineCheckin && inlineCheckin.id === 'va1' && inlineCheckin.val === 'Check in as Needed', 'Expected the same inline-editable Check-in Status control as before, got: ' + JSON.stringify(inlineCheckin));

    // "All Details" and "Org Chart" — the other two view modes — still work.
    const otherModes = await page.evaluate(() => {
      agencyVaViewMode = 'grouped'; render();
      // "All Details" starts with nothing auto-selected (its own, separately
      // tested behavior) — here we're only confirming switching to it still
      // renders its own master/detail layout at all, unaffected by this view.
      const groupedOk = !!document.querySelector('.amd-wrap') && !!document.querySelector('.amd-empty-state');
      agencyVaViewMode = 'org'; render();
      const orgOk = !!document.querySelector('.org-chart-card');
      agencyVaViewMode = 'flat'; render();
      return { groupedOk, orgOk };
    });
    assert(otherModes.groupedOk, 'Expected "All Details" to still render its own master/detail view, unaffected');
    assert(otherModes.orgOk, 'Expected "Org Chart" to still render its cards, unaffected');
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
