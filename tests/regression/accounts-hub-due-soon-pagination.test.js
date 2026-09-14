// Regression test for Reports > Accounts Hub > Health > "Due within 7
// days": that list used to show up to 25 rows with a "+N more" note and no
// way to see the rest. It's now paginated 10 per page with Previous/Next
// buttons, matching the pattern already used elsewhere in Reports (e.g.
// "Average score by agency", "Flagged VAs"). This seeds 12 VAs all due
// within the next 7 days (more than one page) and checks: page 1 shows
// exactly 10, the pager and Next button appear, Next reveals the
// remaining 2, Previous returns to page 1, and a small list (<=10) shows
// no pager at all.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });

    await page.evaluate(() => {
      const z = n => ('0' + n).slice(-2);
      const iso = d => d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate());
      const today = new Date();
      const agencies = [];
      const vas = [];
      for (let i = 0; i < 12; i++) {
        const agId = 'ag' + i;
        agencies.push({ id: agId, agency: 'Due Soon Agency ' + i, status: 'Active' });
        const due = new Date(today);
        due.setDate(due.getDate() + (i % 7)); // spread across days 0-6 (all "due within 7 days")
        vas.push({ id: 'va' + i, agency_id: agId, name: 'VA ' + i, nextCheckin: iso(due) });
      }
      store.agency = agencies;
      store.vas = vas;
      amHubSearch = '';
      amHubPocFilter = '';
      amhDueSoonPage = 1;
      amHubMode = 'health';
      appView = 'reports';
      reportsSubView = 'accounts';
      renderReportsArea(); // shows #agencyDetailsPanel and calls renderAmHub()
    });
    await page.waitForTimeout(200);

    const readState = async () => page.evaluate(() => {
      const panel = document.getElementById('amhDueSoonPanel');
      const rows = panel ? panel.querySelectorAll('[data-alert-va]').length : 0;
      const heading = panel ? panel.querySelector('h4').textContent : null;
      const nextBtn = document.getElementById('amhDueSoonNext');
      const prevBtn = document.getElementById('amhDueSoonPrev');
      return {
        rows,
        heading,
        hasNext: !!nextBtn,
        hasPrev: !!prevBtn,
        nextDisabled: nextBtn ? nextBtn.disabled : null,
        prevDisabled: prevBtn ? prevBtn.disabled : null,
      };
    });

    const page1 = await readState();
    assert(page1.heading && page1.heading.includes('(12)'), 'Expected the "Due within 7 days" heading to show the full count (12), got: ' + page1.heading);
    assert(page1.rows === 10, 'Expected page 1 of the Due within 7 days list to show exactly 10 rows, got ' + page1.rows);
    assert(page1.hasNext && page1.hasPrev, 'Expected Previous/Next buttons to render once the list exceeds 10 rows');
    assert(page1.prevDisabled === true, 'Expected Previous to be disabled on page 1');
    assert(page1.nextDisabled === false, 'Expected Next to be enabled on page 1 (12 rows > 10 per page)');

    // Click Next: should show the remaining 2 rows, Next now disabled.
    await page.click('#amhDueSoonNext');
    await page.waitForTimeout(150);
    const page2 = await readState();
    assert(page2.rows === 2, 'Expected page 2 of the Due within 7 days list to show the remaining 2 rows, got ' + page2.rows);
    assert(page2.nextDisabled === true, 'Expected Next to be disabled on the last page');
    assert(page2.prevDisabled === false, 'Expected Previous to be enabled on page 2');

    // Click Previous: back to page 1's 10 rows.
    await page.click('#amhDueSoonPrev');
    await page.waitForTimeout(150);
    const backToPage1 = await readState();
    assert(backToPage1.rows === 10, 'Expected Previous to return to page 1 with 10 rows, got ' + backToPage1.rows);

    // A list of 10 or fewer must show no pager at all.
    await page.evaluate(() => {
      store.vas = store.vas.slice(0, 8);
      amhDueSoonPage = 1;
      renderAmHub();
    });
    await page.waitForTimeout(150);
    const smallList = await readState();
    assert(smallList.rows === 8, 'Expected all 8 rows to show when the list is under the 10-per-page cap, got ' + smallList.rows);
    assert(!smallList.hasNext && !smallList.hasPrev, 'Expected no Previous/Next buttons when the Due within 7 days list has 10 or fewer rows');
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
