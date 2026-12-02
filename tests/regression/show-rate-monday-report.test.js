// Regression test for the Monday show rate report (Reports > Show Rate
// Report card, Copy report, and the server copy in api/_showrate.js used by
// "Email to me" and the Monday cron). Verifies:
// - one check-in per ACCOUNT per day: two VAs from the same agency on the
//   same date count once;
// - Skip and Rescheduled are left out of every total;
// - Weekly vs. Monthly split by Check-in / Meeting;
// - per-Account-Manager filtering by the agency's POC;
// - for "All", the average show rate is the average of each AM's own rate;
// - the browser (index.html) and server (api/_showrate.js) produce the
//   exact same numbers and report text for the same notes.
const path = require('path');
const { withPage, assert, BASE_URL } = require('../helpers');
const server = require(path.join(__dirname, '..', '..', 'api', '_showrate.js'));

const AGENCIES = [
  { agency: 'Classic Coverage Group', poc: 'Alicia' },
  { agency: 'Covura', poc: 'Alicia' },
  { agency: 'Hardenbergh Insurance Group', poc: 'Alicia' },
  { agency: 'Ramey King Insurance Agency', poc: 'Karla' },
  { agency: 'Harbor Mutual', poc: 'Karla' }
];
// Week of Mon 2026-11-30 .. Fri 2026-12-04
const NOTES = [
  // Alicia weekly: Classic x2 VAs same day = 1 show; Covura no show; Hardenbergh show (email date format)
  { date: '2026-11-30', agency: 'Classic Coverage Group', va: 'A', checkinType: 'Week 2 check-in', status: 'Show' },
  { date: '2026-11-30', agency: 'Classic Coverage Group', va: 'B', checkinType: 'Week 3 check-in', status: 'Show' },
  { date: '2026-12-01', agency: 'Covura', va: 'C', checkinType: 'Week 1 check-in', status: 'No show' },
  { date: '12/02/2026', agency: 'Hardenbergh Insurance Group', va: 'D', checkinType: 'Week 4 check-in', status: 'Show' },
  // Same account on a different day counts again
  { date: '2026-12-03', agency: 'Classic Coverage Group', va: 'A', checkinType: 'Week 2 check-in', status: 'Show' },
  // Alicia monthly: 1 show, 1 no show, plus Skip + Rescheduled that must not count
  { date: '2026-12-01', agency: 'Classic Coverage Group', va: 'E', checkinType: 'Month 7 check-in', status: 'Show' },
  { date: '2026-12-02', agency: 'Covura', va: 'F', checkinType: 'Month 4 check-in', status: 'No show' },
  { date: '2026-12-02', agency: 'Hardenbergh Insurance Group', va: 'G', checkinType: 'Month 9 check-in', status: 'Skip' },
  { date: '2026-12-04', agency: 'Classic Coverage Group', va: 'H', checkinType: 'Month 5 check-in', status: 'Rescheduled' },
  // Karla weekly: 1 show of 1; monthly: 2 VAs same account same day no show = 1 no show
  { date: '2026-12-01', agency: 'Ramey King Insurance Agency', va: 'I', checkinType: 'Week 1 check-in', status: 'Show' },
  { date: '2026-12-03', agency: 'Harbor Mutual', va: 'J', checkinType: 'Month 3 check-in', status: 'No show' },
  { date: '2026-12-03', agency: 'Harbor Mutual', va: 'K', checkinType: 'Month 6 check-in', status: 'No show' },
  // Different week: must not leak in
  { date: '2026-12-07', agency: 'Covura', va: 'C', checkinType: 'Week 2 check-in', status: 'Show' }
];

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    const res = await page.evaluate(({ notes, agencies }) => {
      store.notes = notes.map(n => Object.assign({}, n));
      store.agency = agencies.map((a, i) => Object.assign({ id: 'a' + i, status: 'Active' }, a));
      const key = weekInfo('2026-11-30').key;
      const amNames = ['Alicia', 'Karla'];
      const realAms = picklists.accountManager;
      // pin the AM list so "All" is deterministic
      Object.defineProperty(picklists, 'accountManager', { configurable: true, get: () => amNames });
      const alicia = showRateReportData(key, 'Alicia');
      const all = showRateReportData(key, '');
      const texts = { alicia: showRateReportText(alicia), all: showRateReportText(all) };
      appView = 'reports'; reportsSubView = 'showrate'; showRateWeekKey = key; showRateAmFilter = 'Alicia';
      renderReportsArea();
      const card = document.querySelector('#srBody .sr-rep');
      const panels = Array.from(document.querySelectorAll('#srBody .rep-kpis')).map(p => Array.from(p.querySelectorAll('.rk-num')).map(e => e.textContent.trim()));
      return { key, alicia, all, texts, cardText: card ? card.textContent.replace(/\s+/g, ' ') : '', hasCopy: !!document.getElementById('srCopyBtn'), hasEmail: !!document.getElementById('srEmailBtn'), panels, realAmsType: typeof realAms };
    }, { notes: NOTES, agencies: AGENCIES });

    const a = res.alicia;
    assert(a.weekly.total === 4 && a.weekly.show === 3 && a.weekly.noShow === 1 && a.weekly.rate === 75, 'Alicia weekly should be 4 total / 3 show / 1 no show / 75%, got ' + JSON.stringify(a.weekly));
    assert(a.monthly.total === 2 && a.monthly.show === 1 && a.monthly.noShow === 1 && a.monthly.rate === 50, 'Alicia monthly should be 2 / 1 / 1 / 50% (Skip and Rescheduled excluded), got ' + JSON.stringify(a.monthly));
    const all = res.all;
    // Karla weekly 100% (1/1), monthly 0% (0/1); Alicia 75% / 50% -> averages 88% (87.5 rounds up) and 25%
    assert(all.weekly.total === 5 && all.weekly.rate === 88, 'Team weekly should total 5 with average rate 88%, got ' + JSON.stringify(all.weekly));
    assert(all.monthly.total === 3 && all.monthly.noShow === 2 && all.monthly.rate === 25, 'Team monthly should total 3 (2 no show) with average rate 25%, got ' + JSON.stringify(all.monthly));

    // server copy must agree exactly
    const sAlicia = server.buildReport(NOTES, AGENCIES, res.key, 'Alicia');
    const sAll = server.buildReport(NOTES, AGENCIES, res.key, '', ['Alicia', 'Karla']);
    const norm = b => [b.total, b.show, b.noShow, b.rate].join('/');
    ['weekly', 'monthly'].forEach(c => {
      assert(norm(sAlicia[c]) === norm(a[c]), 'Server and page disagree on Alicia ' + c + ': ' + norm(sAlicia[c]) + ' vs ' + norm(a[c]));
      assert(norm(sAll[c]) === norm(all[c]), 'Server and page disagree on team ' + c + ': ' + norm(sAll[c]) + ' vs ' + norm(all[c]));
    });
    assert(server.reportText(sAlicia) === res.texts.alicia, 'Emailed report text differs from the Copy report text (Alicia)');
    assert(server.reportText(sAll) === res.texts.all, 'Emailed report text differs from the Copy report text (All)');
    assert(sAlicia.weekLabel === a.weekLabel, 'Week labels differ: ' + sAlicia.weekLabel + ' vs ' + a.weekLabel);
    assert(server.lastWeekKeyPH(Date.UTC(2026, 11, 7, 10, 0)) === '2026-11-30', 'Monday Dec 7 6 PM PH should report on the week of Nov 30');

    assert(res.hasCopy && res.hasEmail, 'Report card should have Copy report and Email to me buttons');
    assert(/Average show rate\s*75%/.test(res.cardText), 'Report card should show Alicia weekly average show rate 75%: ' + res.cardText.slice(0, 300));
    assert(res.panels.length === 2 && res.panels[0][0] === '3' && res.panels[0][1] === '4', 'Weekly panel should count accounts (3 of 4), got ' + JSON.stringify(res.panels));
  });
  assert(errors.length === 0, 'Unexpected page errors: ' + errors.join(' | '));
};
