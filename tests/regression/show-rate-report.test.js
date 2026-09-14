// Regression test for the Reports > Show Rate Report page — the
// Weekly/Monthly check-in attendance report requested for Client
// Notes/Records. Verifies the week picker lists a week built from actual
// note dates, that Weekly vs. Monthly buckets are split correctly by
// checkinType, that Show/No-show counts and totals only include notes with
// status 'Show' or 'No show' (Skip/Rescheduled excluded, matching the
// existing 8-week chart's convention), that notes outside the selected
// week are excluded, that the show rate is Show ÷ (Show+No-show) × 100 —
// i.e. show ÷ ALL weekly (or monthly) check-ins, not show ÷ no-show — and
// renders as "—" instead of a divide-by-zero result only when a bucket has
// zero Show/No-show check-ins at all, and that the breakdown table's Score
// column (between Check-in/Meeting and Status) shows each note's recorded
// score, or "—" when a note has none.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    const seeded = await page.evaluate(() => {
      // Monday 2026-01-05 through Friday 2026-01-09 is one business week
      // per weekInfo(); 2026-01-12 (the next Monday) is a different week
      // used to prove cross-week isolation.
      store.notes = [
        // Target week — Weekly check-ins: 3 Show, 1 No show.
        { date: '2026-01-05', agency: 'Acme Agency', va: 'Val VA', checkinType: 'Week 1 check-in', status: 'Show', score: '18/18' },
        { date: '2026-01-06', agency: 'Beta Agency', va: 'Bo VA', checkinType: 'Week 2 check-in', status: 'Show' },
        { date: '2026-01-07', agency: 'Gamma Agency', va: 'Gia VA', checkinType: 'Week 3 check-in', status: 'Show' },
        { date: '2026-01-08', agency: 'Delta Agency', va: 'Dov VA', checkinType: 'Week 4 check-in', status: 'No show' },
        // Target week — Monthly check-ins: 2 Show, 2 No show.
        { date: '2026-01-05', agency: 'Epsilon Agency', va: 'Eli VA', checkinType: 'Month 3 check-in', status: 'Show' },
        { date: '2026-01-06', agency: 'Zeta Agency', va: 'Zoe VA', checkinType: 'Month 4 check-in', status: 'Show' },
        { date: '2026-01-07', agency: 'Eta Agency', va: 'Eva VA', checkinType: 'Month 5 check-in', status: 'No show' },
        { date: '2026-01-08', agency: 'Theta Agency', va: 'Theo VA', checkinType: 'Month 6 check-in', status: 'No show' },
        // Target week — Skip/Rescheduled notes: must not affect counts.
        { date: '2026-01-09', agency: 'Iota Agency', va: 'Ian VA', checkinType: 'Week 5 check-in', status: 'Skip' },
        { date: '2026-01-09', agency: 'Kappa Agency', va: 'Kai VA', checkinType: 'Month 7 check-in', status: 'Rescheduled' },
        // A different week — must not leak into the target week's counts.
        { date: '2026-01-12', agency: 'Lambda Agency', va: 'Lex VA', checkinType: 'Week 1 check-in', status: 'Show' },
      ];
      appView = 'reports';
      reportsSubView = 'showrate';
      const w = weekInfo('2026-01-05');
      showRateWeekKey = w.key;
      renderReportsArea();
      return { weekKey: w.key, weekLabel: w.label };
    });

    await page.waitForTimeout(150);

    const weekOptionPresent = await page.evaluate((key) => {
      const sel = document.getElementById('srWeekSel');
      return sel ? Array.from(sel.options).some(o => o.value === key) : false;
    }, seeded.weekKey);
    assert(weekOptionPresent, 'Expected the week picker to list the week built from seeded note dates (' + seeded.weekLabel + ')');

    const panels = await page.evaluate(() => {
      const kpis = Array.from(document.querySelectorAll('#srBody .rep-kpis'));
      const readPanel = (panelEl) => {
        const nums = Array.from(panelEl.querySelectorAll('.rep-kpi .rk-num')).map(el => el.textContent.trim());
        return { show: nums[0], total: nums[1], rate: nums[2] };
      };
      return kpis.map(readPanel);
    });
    assert(panels.length === 2, 'Expected two KPI panels (Weekly and Monthly), got ' + panels.length);

    const [weekly, monthly] = panels;
    assert(weekly.show === '3', 'Weekly show count wrong: expected 3, got ' + weekly.show);
    assert(weekly.total === '4', 'Weekly total (show+no-show) wrong: expected 4, got ' + weekly.total);
    assert(weekly.rate === '75%', 'Weekly show rate wrong: expected 75% (3÷4×100), got ' + weekly.rate);

    assert(monthly.show === '2', 'Monthly show count wrong: expected 2, got ' + monthly.show);
    assert(monthly.total === '4', 'Monthly total (show+no-show) wrong: expected 4, got ' + monthly.total);
    assert(monthly.rate === '50%', 'Monthly show rate wrong: expected 50% (2÷4×100), got ' + monthly.rate);

    const tableRowCount = await page.evaluate(() => document.querySelectorAll('#srBody table tbody tr').length);
    // 4 weekly + 4 monthly + 1 skip + 1 rescheduled = 10 rows for the target
    // week; the 2026-01-12 note and any Quarterly/Onboarding/Other notes
    // are out of scope and must not appear.
    assert(tableRowCount === 10, 'Expected 10 rows in the check-ins table for the target week, got ' + tableRowCount);

    const otherWeekLeaked = await page.evaluate(() => Array.from(document.querySelectorAll('#srBody table tbody tr td')).some(td => td.textContent.includes('Lambda Agency')));
    assert(!otherWeekLeaked, 'A note from a different week (2026-01-12) leaked into the selected week\'s table');

    const scoreCells = await page.evaluate(() => {
      const headers = Array.from(document.querySelectorAll('#srBody table thead th')).map(th => th.textContent.trim());
      const scoreColIdx = headers.indexOf('Score');
      const acmeRow = Array.from(document.querySelectorAll('#srBody table tbody tr')).find(tr => tr.textContent.includes('Acme Agency'));
      const betaRow = Array.from(document.querySelectorAll('#srBody table tbody tr')).find(tr => tr.textContent.includes('Beta Agency'));
      return {
        headers,
        scoreColIdx,
        acmeScore: acmeRow ? acmeRow.children[scoreColIdx].textContent.trim() : null,
        betaScore: betaRow ? betaRow.children[scoreColIdx].textContent.trim() : null,
      };
    });
    assert(scoreCells.scoreColIdx > scoreCells.headers.indexOf('Check-in / Meeting') && scoreCells.scoreColIdx < scoreCells.headers.indexOf('Status'), 'Expected a Score column between Check-in / Meeting and Status, got headers: ' + scoreCells.headers.join(','));
    assert(scoreCells.acmeScore === '18/18', 'Expected Acme Agency\'s row to show its recorded score 18/18, got ' + scoreCells.acmeScore);
    assert(scoreCells.betaScore === '—', 'Expected a note with no score to render "—" in the Score column, got ' + scoreCells.betaScore);

    // A bucket with shows but zero no-shows is now a well-defined 100%
    // (show ÷ all check-ins), not a divide-by-zero — confirm it reads 100%.
    await page.evaluate(() => {
      store.notes = [
        { date: '2026-02-02', agency: 'Solo Agency', va: 'So VA', checkinType: 'Week 1 check-in', status: 'Show' },
      ];
      const w = weekInfo('2026-02-02');
      showRateWeekKey = w.key;
      renderReportsArea();
    });
    await page.waitForTimeout(150);
    const allShowRate = await page.evaluate(() => {
      const panel = document.querySelector('#srBody .rep-kpis');
      return panel ? panel.querySelectorAll('.rep-kpi .rk-num')[2].textContent.trim() : null;
    });
    assert(allShowRate === '100%', 'Expected show rate to be 100% when every weekly check-in that week was a Show, got ' + allShowRate);

    // Edge case: zero Show/No-show check-ins at all (only a Skip note) must
    // render as "—", not a divide-by-zero Infinity/NaN.
    await page.evaluate(() => {
      store.notes = [
        { date: '2026-03-02', agency: 'Skip Only Agency', va: 'Sk VA', checkinType: 'Week 1 check-in', status: 'Skip' },
      ];
      const w = weekInfo('2026-03-02');
      showRateWeekKey = w.key;
      renderReportsArea();
    });
    await page.waitForTimeout(150);
    const zeroTotalRate = await page.evaluate(() => {
      const panel = document.querySelector('#srBody .rep-kpis');
      return panel ? panel.querySelectorAll('.rep-kpi .rk-num')[2].textContent.trim() : null;
    });
    assert(zeroTotalRate === '—', 'Expected show rate to render as "—" when there are zero Show/No-show check-ins that week, got ' + zeroTotalRate);
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
