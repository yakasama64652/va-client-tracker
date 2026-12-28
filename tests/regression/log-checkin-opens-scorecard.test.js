// "Log check-in" (Today page, VA cards, bell) opens the VA's Score Card
// docked on the left with the Client Note/Record drawer beside it, the same
// pair the scorecard's "+ Add Client Note/Record" button makes. A VA in their
// first 6 weeks gets the weekly scorecard; after that, the monthly one. The
// note is prefilled with the VA, agency, Account Manager and next check-in
// label, and closing it hands the borrowed tab back.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.route('**/api/write', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: null, error: null }) }));
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => {
      const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none';
      const iso = d => { const x = new Date(TODAY + d * 864e5); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
      store.agency = [{ id: 'ag1', agency: 'Sample Insurance Co', status: 'Active', poc: 'Alicia', teamLeader: 'Tess' }];
      store.vas = [
        { id: 'w1', agency_id: 'ag1', name: 'Nina New', retention: 'Active', startDate: iso(-20), nextCheckin: iso(0) },
        { id: 'm1', agency_id: 'ag1', name: 'Olga Old', retention: 'Active', startDate: iso(-200), nextCheckin: iso(-2) },
      ];
      store.notes = [{ id: 1, va: 'Nina New', agency: 'Sample Insurance Co', checkinType: 'Week 2 check-in', date: '12/01/2026' }];
      store.scorecards = []; store.activity = [];
      myAccess = { loaded: true, enforced: true, admin: true, amNames: [] };
      refreshUI(); goToday();
    });

    const state = () => page.evaluate(() => {
      const sel = k => { const el = document.querySelector(`#drawerBody [data-k="${k}"]`); return el ? el.value : null; };
      const ov = document.getElementById('scOverlay');
      return {
        scOpen: ov.classList.contains('open'), paired: ov.classList.contains('paired'),
        title: document.getElementById('scTitle').textContent.trim(),
        first: (document.getElementById('scFirstName') || {}).value || '',
        drawerOpen: document.getElementById('drawer').classList.contains('open'),
        va: sel('va'), agency: sel('agency'), am: sel('accountManager'), type: sel('checkinType'), tab,
      };
    });

    await page.click('#todayView [data-log-checkin="w1"]');
    await page.waitForTimeout(300);
    const w = await state();
    assert(w.scOpen && w.paired, 'Scorecard should open docked beside the note, got: ' + JSON.stringify(w));
    assert(/First 6-Week/.test(w.title), 'A VA 20 days in should get the weekly scorecard, got: ' + w.title);
    assert(w.first === 'Nina', 'Scorecard should be for Nina, got: ' + w.first);
    assert(w.drawerOpen && w.va === 'Nina New' && w.agency === 'Sample Insurance Co' && w.am === 'Alicia', 'Note drawer should be prefilled for Nina, got: ' + JSON.stringify(w));
    assert(w.type === 'Week 3 check-in', 'Next check-in label should follow Week 2, got: ' + w.type);
    assert(w.tab === 'notes', 'Drawer should borrow the notes tab while open, got: ' + w.tab);

    await page.evaluate(() => { closeDrawer(); closeScorecard(); });
    const back = await page.evaluate(() => tab);
    assert(back !== 'notes', 'Closing the note should restore the previous tab, got: ' + back);

    await page.click('#todayView [data-log-checkin="m1"]');
    await page.waitForTimeout(300);
    const m = await state();
    assert(m.scOpen && m.paired && /Monthly/.test(m.title), 'A VA 200 days in should get the monthly scorecard, got: ' + JSON.stringify(m));
    assert(m.drawerOpen && m.va === 'Olga Old' && m.type === 'Month 3 check-in', 'Note drawer should be prefilled for Olga with Month 3, got: ' + JSON.stringify(m));

    // Closing just the scorecard keeps the note open, for a note-only check-in.
    await page.evaluate(() => closeScorecard());
    const noteOnly = await state();
    assert(!noteOnly.scOpen && noteOnly.drawerOpen && noteOnly.va === 'Olga Old', 'Closing the scorecard should leave the note open, got: ' + JSON.stringify(noteOnly));
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
