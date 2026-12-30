// Regression test for the "All Details" Agency Accountability view being
// rebuilt as a master/detail split (a scrollable name list on the left,
// one agency's full record on the right) instead of one very wide table
// with 10+ columns. The underlying data functions (rows(): search,
// filters, sort) are untouched — only the presentation changed — so this
// verifies: nothing is auto-selected on a fresh load (a calm LAVA-logo
// placeholder shows instead of guessing which agency to open), the list
// shows every filtered agency, selecting one updates the detail panel,
// a Close ("X") icon on the open record returns to that same
// placeholder, search still narrows the list (and reverts to the
// placeholder — not a fallback guess — if the selected agency gets
// filtered out), the Edit/Delete icons and the inline status dropdown
// still wire to the exact same functions the old table used
// (openDrawer/confirmDelete/inlineFieldHTML), the embedded VA section's
// "Add VA" still wires to openVaDrawer, and switching to "VA Names
// Only" / "Org Chart" (and to a completely different tab) still renders
// normally, untouched by this change.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });

    await page.evaluate(() => {
      store.agency = [
        { id: 'ag1', agency: 'Sutkay Insurance', contact: 'Paul Sutkay', number: '312.725.9778', state: 'IL', poc: 'Alicia', projectManager: 'Victoria', teamLeader: 'RJ', mustContact: 'paul@sutkay.com', salesRep: 'Celina', status: 'Active', notes: 'no reply' },
        { id: 'ag2', agency: 'Harbor Vale Agency', contact: 'Jane Cruz', number: '555-0000', state: 'VA', poc: 'Karla', projectManager: 'Rez', teamLeader: 'Martin', mustContact: '', salesRep: 'Mike', status: 'Email', notes: '' },
        { id: 'ag3', agency: 'Northbridge Underwriters', contact: 'Sam Lee', number: '555-1111', state: 'CA', poc: 'Alicia', projectManager: 'Rez', teamLeader: 'RJ', mustContact: '', salesRep: 'Austin', status: 'Client Concern', notes: '' },
      ];
      store.vas = [ { id: 'va1', agency_id: 'ag1', name: 'Maria Santos', checkinStatus: 'Week 3', retention: 'Active' } ];
      store.notes = []; store.activity = []; store.scorecards = [];
      setTab('agency'); // resets agencyVaViewMode to 'grouped' ("All Details") and renders
    });

    // The list shows all 3 agencies; nothing is auto-selected on a fresh
    // load — the placeholder (LAVA logo) shows instead of guessing.
    const initial = await page.evaluate(() => ({
      hasWrap: !!document.querySelector('.amd-wrap'),
      itemCount: document.querySelectorAll('.amd-list-item').length,
      selectedName: document.querySelector('.amd-list-item.on .amd-list-name')?.textContent,
      detailTitle: document.querySelector('.amd-detail-head h2')?.textContent,
      vaCountOnFirstItem: document.querySelector('.amd-list-item .amd-list-va')?.textContent,
      hasEmptyState: !!document.querySelector('.amd-empty-state'),
      emptyIconSrc: document.querySelector('.amd-empty-icon')?.getAttribute('src'),
      emptyWordSrc: document.querySelector('.amd-empty-word')?.getAttribute('src'),
      hasCloseBtn: !!document.getElementById('amdCloseBtn'),
    }));
    assert(initial.hasWrap, 'Expected the master/detail layout to render for the default "All Details" agency view');
    assert(initial.itemCount === 3, 'Expected all 3 agencies in the list, got: ' + initial.itemCount);
    assert(!initial.selectedName, 'Expected no agency to be highlighted as selected on a fresh load, got: ' + initial.selectedName);
    assert(!initial.detailTitle, 'Expected no detail record shown on a fresh load, got: ' + initial.detailTitle);
    assert(initial.hasEmptyState && initial.emptyIconSrc && initial.emptyWordSrc, 'Expected the LAVA logo placeholder to show instead, got emptyState=' + initial.hasEmptyState + ' iconSrc=' + initial.emptyIconSrc + ' wordSrc=' + initial.emptyWordSrc);
    assert(!initial.hasCloseBtn, 'Expected no Close icon while nothing is selected (nothing to close)');
    assert(initial.vaCountOnFirstItem === '1 VA', 'Expected the VA count badge on the list item, got: ' + initial.vaCountOnFirstItem);

    // Clicking an agency in the list opens its record. Selecting a row now
    // runs through the scoped Ember Beam transition (runAmdDetailTransition())
    // — a ~170ms delay before the detail panel actually updates — so give it
    // a moment before checking.
    await page.evaluate(() => { [...document.querySelectorAll('.amd-list-item')].find(el => el.textContent.includes('Sutkay')).click(); });
    await page.waitForTimeout(220);
    const afterFirstClick = await page.evaluate(() => ({
      detailTitle: document.querySelector('.amd-detail-head h2')?.textContent,
      hasCloseBtn: !!document.getElementById('amdCloseBtn'),
    }));
    assert(afterFirstClick.detailTitle === 'Sutkay Insurance', 'Expected clicking an agency to open its record, got: ' + afterFirstClick.detailTitle);
    assert(afterFirstClick.hasCloseBtn, 'Expected a Close icon once a record is open');

    // The Close ("X") icon returns to the same placeholder as a fresh load.
    await page.click('#amdCloseBtn');
    await page.waitForTimeout(220);
    const afterClose = await page.evaluate(() => ({
      detailTitle: document.querySelector('.amd-detail-head h2')?.textContent,
      hasEmptyState: !!document.querySelector('.amd-empty-state'),
      selectedName: document.querySelector('.amd-list-item.on .amd-list-name')?.textContent,
    }));
    assert(!afterClose.detailTitle && afterClose.hasEmptyState, 'Expected the Close icon to return to the LAVA-logo placeholder');
    assert(!afterClose.selectedName, 'Expected no list item to stay highlighted after closing');

    // Clicking a different agency in the list updates the detail panel.
    await page.evaluate(() => { [...document.querySelectorAll('.amd-list-item')].find(el => el.textContent.includes('Northbridge')).click(); });
    await page.waitForTimeout(220);
    const afterSelect = await page.evaluate(() => ({
      detailTitle: document.querySelector('.amd-detail-head h2')?.textContent,
      selectedName: document.querySelector('.amd-list-item.on .amd-list-name')?.textContent,
      contactField: document.querySelector('.ac-view')?.textContent, // Agency Contacts block (contacts list)
    }));
    assert(afterSelect.detailTitle === 'Northbridge Underwriters', 'Expected selecting a row to update the detail panel, got: ' + afterSelect.detailTitle);
    assert(afterSelect.selectedName === 'Northbridge Underwriters', 'Expected the clicked row to become the highlighted one');
    assert(afterSelect.contactField.includes('Sam Lee'), 'Expected the detail grid to show that agency\'s own fields, got: ' + afterSelect.contactField);

    // Search still narrows the list (rows() itself is untouched). While
    // the selected agency still matches, the selection persists...
    const stillMatching = await page.evaluate(() => {
      search = 'North';
      render();
      return { itemCount: document.querySelectorAll('.amd-list-item').length, detailTitle: document.querySelector('.amd-detail-head h2')?.textContent };
    });
    assert(stillMatching.itemCount === 1, 'Expected search to narrow the list to 1 match, got: ' + stillMatching.itemCount);
    assert(stillMatching.detailTitle === 'Northbridge Underwriters', 'Expected the still-matching selected agency to stay open, got: ' + stillMatching.detailTitle);

    // ...but once the selected agency gets filtered OUT entirely, the
    // panel reverts to the placeholder rather than guessing at a
    // different agency to show instead.
    const searched = await page.evaluate(() => {
      search = 'Sutkay';
      render();
      return {
        itemCount: document.querySelectorAll('.amd-list-item').length,
        detailTitle: document.querySelector('.amd-detail-head h2')?.textContent,
        hasEmptyState: !!document.querySelector('.amd-empty-state'),
      };
    });
    assert(searched.itemCount === 1, 'Expected search to narrow the list to 1 match, got: ' + searched.itemCount);
    assert(!searched.detailTitle && searched.hasEmptyState, 'Expected the detail panel to revert to the placeholder once the selected agency is filtered out, got detailTitle=' + searched.detailTitle);
    await page.evaluate(() => { search = ''; render(); });
    await page.evaluate(() => { [...document.querySelectorAll('.amd-list-item')].find(el => el.textContent.includes('Sutkay')).click(); });
    await page.waitForTimeout(220);

    // Edit / Delete icons still wire to the exact same functions the old
    // wide table used — stub them to confirm the correct record index is
    // passed, without actually opening the real drawer/confirm dialog.
    const editDelete = await page.evaluate(() => {
      let editIdx = null, delIdx = null;
      window.__origOpenDrawer = openDrawer; window.__origConfirmDelete = confirmDelete;
      openDrawer = (i) => { editIdx = i; };
      confirmDelete = (i) => { delIdx = i; };
      document.querySelector('.amd-detail-head [data-edit]').click();
      document.querySelector('.amd-detail-head [data-del]').click();
      openDrawer = window.__origOpenDrawer; confirmDelete = window.__origConfirmDelete;
      const expectedIdx = store.agency.findIndex(a => a.id === 'ag1');
      return { editIdx, delIdx, expectedIdx };
    });
    assert(editDelete.editIdx === editDelete.expectedIdx, 'Expected the Edit icon to call openDrawer with the selected agency\'s index, got: ' + editDelete.editIdx);
    assert(editDelete.delIdx === editDelete.expectedIdx, 'Expected the Delete icon to call confirmDelete with the selected agency\'s index, got: ' + editDelete.delIdx);

    // The inline status dropdown (no full drawer needed for a quick status
    // change) is the same inlineFieldHTML() the old table used.
    const inlineStatus = await page.evaluate(() => {
      const el = document.querySelector('.amd-detail-head [data-inline-kind="agency-status"]');
      return el ? { kind: el.dataset.inlineKind, id: el.dataset.inlineId, val: el.dataset.inlineVal } : null;
    });
    assert(inlineStatus && inlineStatus.kind === 'agency-status' && inlineStatus.id === 'ag1' && inlineStatus.val === 'Active', 'Expected the same inline-editable status control as the old table, got: ' + JSON.stringify(inlineStatus));

    // The Notes block sits on its own, full width, instead of being
    // squeezed into the same grid cell size as one-line fields.
    const notesBlock = await page.evaluate(() => document.querySelector('.amd-notes-block')?.textContent || '');
    assert(notesBlock.includes('no reply'), 'Expected the agency\'s Notes to render in their own block, got: ' + notesBlock);

    // The embedded VA section is now a card per VA (not a dense 13-column
    // table), built from the same helpers renderVaSubtable() always used —
    // the VA's name, its own inline-editable Check-in Status, and "Add VA"
    // must all still work exactly as before.
    const vaSection = await page.evaluate(() => {
      let addedFor = null;
      window.__origOpenVaDrawer = openVaDrawer;
      openVaDrawer = (agencyId) => { addedFor = agencyId; };
      const card = document.querySelector('.amd-va-section .va-card');
      const hasVaRow = !!card;
      const vaName = card ? card.querySelector('.va-card-name')?.textContent : null;
      const checkinInline = card ? card.querySelector('[data-inline-kind="va-checkinStatus"]') : null;
      const checkinInlineId = checkinInline ? checkinInline.dataset.inlineId : null;
      document.querySelector('.amd-va-section [data-va-add]')?.click();
      openVaDrawer = window.__origOpenVaDrawer;
      return { hasVaRow, addedFor, vaName, checkinInlineId };
    });
    assert(vaSection.hasVaRow, 'Expected the selected agency\'s existing VA to show as a card in the embedded VA section');
    assert(vaSection.vaName === 'Maria Santos', 'Expected the VA card to show the VA\'s name, got: ' + vaSection.vaName);
    assert(vaSection.checkinInlineId === 'va1', 'Expected the VA card\'s Check-in Status to still be the same inline-editable control, got: ' + vaSection.checkinInlineId);
    assert(vaSection.addedFor === 'ag1', 'Expected "Add VA" in the detail panel to open the VA drawer for the selected agency, got: ' + vaSection.addedFor);

    // "VA Names Only" and "Org Chart" — the other two view modes — are
    // untouched by this change.
    const otherModes = await page.evaluate(() => {
      agencyVaViewMode = 'flat'; render();
      const flatHasVa = document.getElementById('tbody').textContent.includes('Maria Santos');
      agencyVaViewMode = 'org'; render();
      const orgHasCard = !!document.querySelector('.org-chart-card');
      agencyVaViewMode = 'grouped'; render();
      return { flatHasVa, orgHasCard };
    });
    assert(otherModes.flatHasVa, 'Expected "VA Names Only" view to still list VAs by name, unaffected');
    assert(otherModes.orgHasCard, 'Expected "Org Chart" view to still render its cards, unaffected');

    // A completely different tab (Client Notes/Records) still renders the
    // normal wide table — this change is scoped to Agency Accountability only.
    const notesTabStillNormal = await page.evaluate(() => {
      setTab('notes');
      return document.getElementById('thead').querySelectorAll('th').length > 0 && !document.querySelector('.amd-wrap');
    });
    assert(notesTabStillNormal, 'Expected Client Notes/Records to still render its normal table, untouched by the agency-only change');
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
