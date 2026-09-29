// Regression test for "Last Contact Date" (Agency Accountability > Virtual
// Assistants, between Start Date and Next Check-in): computed live from
// Client Notes/Records' most recent entry for that VA (matched by VA name +
// agency name, same convention as vaTasksLookup/renderVaProfile), not a
// stored field — so it's automatically in sync with whatever's logged
// there, across devices, with no migration step. Colored red/green only
// when that latest note is a weekly/monthly check-in explicitly tagged
// No show/Show; any other meeting type, or an untagged/Skip/Rescheduled
// status, stays the default (uncolored) text; no notes at all shows an
// em-dash. Also verifies the "point and show" hover tooltip on that cell
// (the same generic [data-tip-title]/[data-tip-items] floating tooltip
// used elsewhere) surfaces the actual note's details — check-in/meeting
// type, channel, status, account manager, notes text — or a clear
// "no notes logged yet" message when there's nothing to show.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });

    await page.evaluate(() => {
      store.agency = [{ id: 'ag1', agency: 'Test Insurance Co', status: 'Active' }];
      store.vas = [
        { id: 'va1', agency_id: 'ag1', name: 'Weekly Show VA', startDate: '2026-01-05', nextCheckin: '2026-09-20' },
        { id: 'va2', agency_id: 'ag1', name: 'Weekly NoShow VA', startDate: '2026-01-05', nextCheckin: '2026-09-20' },
        { id: 'va3', agency_id: 'ag1', name: 'Onboarding Only VA', startDate: '2026-01-05', nextCheckin: '2026-09-20' },
        { id: 'va4', agency_id: 'ag1', name: 'No Notes VA', startDate: '2026-01-05', nextCheckin: '2026-09-20' },
      ];
      store.notes = [
        // Older note for the same VA — the NEWER one below must win.
        { id: 'n0', agency: 'Test Insurance Co', va: 'Weekly Show VA', date: '2026-08-01', checkinType: 'Week 1 check-in', status: 'No show' },
        { id: 'n1', agency: 'Test Insurance Co', va: 'Weekly Show VA', date: '2026-09-10', checkinType: 'Week 3 check-in', channel: 'Zoom', status: 'Show', accountManager: 'Alicia', notes: 'Great call, on top of tasks.' },
        { id: 'n2', agency: 'Test Insurance Co', va: 'Weekly NoShow VA', date: '2026-09-11', checkinType: 'Month 2 check-in', status: 'No show' },
        { id: 'n3', agency: 'Test Insurance Co', va: 'Onboarding Only VA', date: '2026-09-12', checkinType: 'Onboarding', status: '' },
      ];
      setTab('agency'); // "All Details" — nothing is auto-selected, so click the one agency below
    });
    await page.waitForTimeout(300);
    await page.click('.amd-list-item');
    // Selecting a row now runs through the scoped Ember Beam transition
    // (runAmdDetailTransition()) — a ~170ms delay before the detail panel
    // actually updates.
    await page.waitForTimeout(220);

    const rows = await page.evaluate(() => {
      const cells = {};
      document.querySelectorAll('.va-card').forEach(card => {
        const name = card.querySelector('.va-card-name')?.textContent.trim();
        if (!name) return;
        const lastContactEl = card.querySelector('.va-card-grid .va-name-hover');
        cells[name] = { text: lastContactEl.textContent.trim(), html: lastContactEl.innerHTML };
      });
      return cells;
    });

    assert(rows['Weekly Show VA'].text === '09/10/2026', 'Expected the NEWER note\'s date to win over the older one, got: ' + JSON.stringify(rows['Weekly Show VA']));
    assert(rows['Weekly Show VA'].html.includes('va-lastcontact-green'), 'Expected a weekly check-in tagged Show to render green, got: ' + rows['Weekly Show VA'].html);

    assert(rows['Weekly NoShow VA'].text === '09/11/2026', 'Expected the monthly check-in\'s date, got: ' + JSON.stringify(rows['Weekly NoShow VA']));
    assert(rows['Weekly NoShow VA'].html.includes('va-lastcontact-red'), 'Expected a monthly check-in tagged No show to render red, got: ' + rows['Weekly NoShow VA'].html);

    assert(rows['Onboarding Only VA'].text === '09/12/2026', 'Expected the Onboarding note\'s date to still show, got: ' + JSON.stringify(rows['Onboarding Only VA']));
    assert(!rows['Onboarding Only VA'].html.includes('va-lastcontact-red') && !rows['Onboarding Only VA'].html.includes('va-lastcontact-green'), 'Expected an Onboarding (non weekly/monthly) note to stay uncolored regardless of status, got: ' + rows['Onboarding Only VA'].html);

    assert(rows['No Notes VA'].text === '—', 'Expected a VA with no Client Notes/Records entries to show an em-dash, got: ' + JSON.stringify(rows['No Notes VA']));

    // The field sits between Start Date and Next Check-in in the card's grid.
    const oneCardLabels = await page.evaluate(() => Array.from(document.querySelector('.va-card').querySelectorAll('.va-card-grid .amd-field-label')).map(el => el.textContent.trim()));
    const startIdx = oneCardLabels.indexOf('Start Date'), lastContactIdx = oneCardLabels.indexOf('Last Contact'), nextIdx = oneCardLabels.indexOf('Next Check-in');
    assert(startIdx >= 0 && lastContactIdx === startIdx + 1 && nextIdx === lastContactIdx + 1, 'Expected "Last Contact" to sit directly between "Start Date" and "Next Check-in", got labels: ' + oneCardLabels.join(','));

    // "Point and show": hovering the cell surfaces the note's actual details.
    const cellFor = name => page.locator('.va-card').filter({ hasText: name }).locator('.va-card-grid .va-name-hover');
    await cellFor('Weekly Show VA').hover();
    await page.waitForTimeout(150);
    let tip = await page.evaluate(() => document.getElementById('repChartTip')?.innerText || '');
    assert(tip.includes('Weekly Show VA — Last Contact'), 'Expected the tooltip title to name the VA, got: ' + tip);
    assert(tip.includes('Week 3 check-in') && tip.includes('Show') && tip.includes('09/10/2026'), 'Expected the tooltip to show the note\'s check-in type, status, and date, got: ' + tip);

    await cellFor('No Notes VA').hover();
    await page.waitForTimeout(150);
    tip = await page.evaluate(() => document.getElementById('repChartTip')?.innerText || '');
    assert(/no client notes\/records entries/i.test(tip), 'Expected a clear "no notes yet" message for a VA with none, got: ' + tip);
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
