// A VA marked Resigned, Terminated or Buyout has left LAVA: no check-in
// notification, count or "due" list may include them, even when an old
// Next Check-in date (past, today or future) is still on their record.
// A VA whose leaving date is still ahead (pendingRetention) is still
// working, so they keep showing until that day.
// Covers: the bell (list + red count), the Today page, Reports > Overview's
// Overdue / Due within 7 days drill-downs, Team Lead Performance's overdue
// and due-soon counts, and Office View's working roster.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.route('**/api/write', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: null, error: null }) }));
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });

    const r = await page.evaluate(() => {
      const iso = d => { const x = new Date(TODAY + d * 864e5); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
      store.agency = [{ id: 'ag1', agency: 'Sample Insurance Co', status: 'Active', poc: 'Alicia', teamLeader: 'Tess' }];
      store.vas = [
        { id: 'a1', agency_id: 'ag1', name: 'Ann Active', retention: 'Active', nextCheckin: iso(-3) },
        { id: 'p1', agency_id: 'ag1', name: 'Leo Leaving', retention: 'Active', pendingRetention: 'Buyout', retentionDate: iso(10), nextCheckin: iso(0) },
        { id: 'r1', agency_id: 'ag1', name: 'Rita Resigned', retention: 'Resigned', nextCheckin: iso(2) },
        { id: 't1', agency_id: 'ag1', name: 'Tom Terminated', retention: 'Terminated', nextCheckin: iso(-1) },
        { id: 'b1', agency_id: 'ag1', name: 'Bea Buyout', retention: 'Buyout', nextCheckin: iso(0) },
      ];
      store.notes = []; store.scorecards = []; store.activity = [];
      myAccess = { loaded: true, enforced: true, admin: true, amNames: [] };
      tab = 'agency'; refreshUI();
      const out = {};
      renderAlerts();
      out.bell = [...document.querySelectorAll('#sidebar [data-log-checkin]')].map(b => b.dataset.logCheckin);
      out.bellDot = document.getElementById('bellDot').textContent.trim();
      goToday();
      out.today = [...document.querySelectorAll('#todayView .td-row [data-log-checkin]')].map(b => b.dataset.logCheckin);
      document.getElementById('viewSelect').value = 'reports'; setView('reports');
      const names = html => ['Ann Active', 'Leo Leaving', 'Rita Resigned', 'Tom Terminated', 'Bea Buyout'].filter(n => html.includes(n));
      out.repOverdue = names(repDetailData('overdue').html);
      out.repDueSoon = names(repDetailData('dueSoon').html);
      const g = tlpBuildGroups().find(x => x.tl === 'Tess');
      out.tl = { overdue: g.overdue, dueSoon: g.dueSoon };
      out.office = officeComputeData().workingVas.map(v => v.id);
      return out;
    });

    const gone = ['r1', 't1', 'b1'];
    assert(!r.bell.some(id => gone.includes(id)), 'Bell must not list Resigned/Terminated/Buyout VAs, got: ' + r.bell.join(','));
    assert(r.bell.includes('a1') && r.bell.includes('p1'), 'Bell should still list working VAs (incl. one leaving later), got: ' + r.bell.join(','));
    assert(r.bellDot === '2', 'Bell count should be 2 (Ann overdue + Leo due today), got: ' + r.bellDot);
    assert(!r.today.some(id => gone.includes(id)), 'Today page must not list VAs who left, got: ' + r.today.join(','));
    assert(r.today.includes('a1') && r.today.includes('p1'), 'Today page should list working VAs, got: ' + r.today.join(','));
    assert(r.repOverdue.join() === 'Ann Active', 'Reports overdue list should only have Ann, got: ' + r.repOverdue.join(','));
    assert(r.repDueSoon.join() === 'Leo Leaving', 'Reports due-soon list should only have Leo, got: ' + r.repDueSoon.join(','));
    assert(r.tl.overdue === 1 && r.tl.dueSoon === 1, 'Team Lead counts should be 1 overdue / 1 due soon, got: ' + JSON.stringify(r.tl));
    assert(!r.office.some(id => gone.includes(id)), 'Office View must not seat VAs who left, got: ' + r.office.join(','));
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
