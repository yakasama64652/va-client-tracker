// Regression test for: "freeze the top portion (VA Name, Agency, VA
// Email, etc. and above, until the search bar)" while scrolling the SOP
// table. The column header row must stay pinned at the top while the VA
// rows scroll underneath it — and everything above the table (stats
// cards, page title, search/filter toolbar, "Showing X of Y" row, synced
// scrollbar) must always stay visible too, since none of it should ever
// need to be scrolled past to reach the frozen header.
//
// Implementation note this test guards against regressing: the column
// header's position:sticky only works because #sopView .tbl-scroll has a
// real, bounded height + its own vertical scrollbar — position:sticky
// inside a plain auto-height overflow-x:auto box (the app-wide default
// every other table still uses) never actually engages, regardless of
// what `top` offset it's given, because that box's own scroll position
// never moves; only the page around it does. Bounding the box height is
// what makes it engage.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);
    // Wait for the Google web fonts before rendering the SOP view. If they
    // land after it, the filter <select>s re-measure 1px shorter on the next
    // scroll and the header appears to "move" - a font-timing race, not a
    // pinning bug (it made this test flaky depending on network speed).
    await page.evaluate(() => (document.fonts ? document.fonts.ready : null)).catch(() => {});
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });

    await page.evaluate(() => {
      const agencies = [], vas = [];
      for (let i = 0; i < 60; i++) {
        agencies.push({ id: 'ag' + i, agency: 'Agency ' + i, status: 'Active' });
        vas.push({ id: 'va' + i, name: 'VA ' + i, agency_id: 'ag' + i, email: 'va' + i + '@x.com', typeOfVa: 'General', retention: 'Active', checkinStatus: '' });
      }
      store.agency = agencies; store.vas = vas; store.notes = []; store.activity = []; store.scorecards = [];
      setView('sop');
    });
    await page.waitForTimeout(400);

    const theadTopBefore = await page.evaluate(() => document.querySelector('#sopView thead th').getBoundingClientRect().top);
    const statsVisibleBefore = await page.evaluate(() => {
      const r = document.querySelector('#sopView .stats').getBoundingClientRect();
      return r.top >= 0 && r.top < window.innerHeight;
    });
    assert(statsVisibleBefore, 'Expected the stats cards to be visible before any scrolling');

    // Realistic incremental wheel scroll with the cursor over the table —
    // mirrors how a real user actually scrolls through a long VA list.
    for (let i = 0; i < 12; i++) {
      await page.mouse.move(700, 500);
      await page.mouse.wheel(0, 200);
      await page.waitForTimeout(30);
    }
    await page.waitForTimeout(200);

    const theadTopAfter = await page.evaluate(() => document.querySelector('#sopView thead th').getBoundingClientRect().top);
    assert(Math.abs(theadTopAfter - theadTopBefore) < 2, `Expected the column header row to stay pinned in place while scrolling, but it moved from ${theadTopBefore}px to ${theadTopAfter}px`);

    const pageScrollY = await page.evaluate(() => window.scrollY);
    assert(pageScrollY === 0, `Expected the outer page to never need to scroll (everything above the table fits in view), but window.scrollY is ${pageScrollY}`);

    const boxScrollTop = await page.evaluate(() => document.querySelector('#sopView .tbl-scroll').scrollTop);
    assert(boxScrollTop > 0, 'Expected the wheel scroll to have scrolled the VA rows internally, but the table box never moved');

    const statsVisibleAfter = await page.evaluate(() => {
      const r = document.querySelector('#sopView .stats').getBoundingClientRect();
      return r.top >= 0 && r.top < window.innerHeight;
    });
    assert(statsVisibleAfter, 'Expected the stats cards to still be visible after scrolling through the VA list');

    // Confirm the table actually scrolled far enough to reach later rows
    // (i.e. this isn't just "nothing moved" masquerading as "it's frozen").
    const lastVisibleRowsText = await page.evaluate(() => {
      const box = document.querySelector('#sopView .tbl-scroll');
      box.scrollTop = box.scrollHeight;
      return true;
    });
    await page.waitForTimeout(150);
    // SOP rows are sorted alphabetically by name (sopRows()), not
    // numerically — "VA 9" sorts after "VA 59" as a string, so it's the
    // real last row, not "VA 59".
    const lastRowText = await page.evaluate(() => {
      const rows = document.querySelectorAll('#sopView tbody tr');
      return rows[rows.length - 1] ? rows[rows.length - 1].textContent : '';
    });
    assert(lastRowText.includes('VA 9'), `Expected the alphabetically-last VA ("VA 9") to be reachable by scrolling the table, got row text: ${lastRowText.slice(0, 40)}`);
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
