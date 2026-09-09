// Regression test for the mobile load/layout check: at phone widths, the
// page itself must never grow a horizontal scrollbar. Two real bugs found
// during that check both did exactly this:
//  1) switching .lb-shell to flex-direction:column below 980px left
//     .lb-main unconstrained on its new cross axis (width), so a wide
//     table's intrinsic size dragged the whole page 800-1200px wider than
//     the viewport instead of scrolling inside its own .tbl-scroll.
//  2) the topbar's search box + two selects + several icon buttons never
//     wrapped, so that single row kept extending hundreds of pixels past
//     the viewport edge on any screen narrower than its full content.
// html{overflow-x:hidden} is the backstop for anything else transformed
// off-canvas (e.g. the closed drawer) that would otherwise still count
// toward the page's scrollable area.
const { withPage, assert, BASE_URL } = require('../helpers');

const VIEWPORTS = [
  { name: 'iPhone SE (375px)', width: 375, height: 667 },
  { name: 'iPhone 12 (390px)', width: 390, height: 844 },
  { name: 'iPad (768px)', width: 768, height: 1024 },
];

module.exports = async function run() {
  for (const vp of VIEWPORTS) {
    const errors = await withPage(async (page) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(800);

      await page.evaluate(() => {
        const ov = document.getElementById('loginOverlay');
        if (ov) ov.style.display = 'none';
        store.agency = [{ id: 'a1', agency: 'Sample Agency', status: 'Active' }];
        store.vas = []; store.notes = []; store.activity = []; store.scorecards = [];
        refreshUI();
      });
      await page.waitForTimeout(300);

      // Real-world signal: can the page actually be scrolled sideways?
      // (scrollWidth alone isn't the right check — an off-canvas element
      // transformed out of view can still enlarge scrollWidth while
      // overflow-x:hidden correctly keeps it from ever being reachable.)
      await page.mouse.wheel(500, 0);
      await page.waitForTimeout(100);
      const scrollXAfterDashboard = await page.evaluate(() => window.scrollX);
      assert(scrollXAfterDashboard === 0, `${vp.name}: dashboard scrolled horizontally by ${scrollXAfterDashboard}px after a sideways wheel gesture`);

      await page.evaluate(() => { if (typeof setView === 'function') setView('sop'); });
      await page.waitForTimeout(300);
      await page.mouse.wheel(500, 0);
      await page.waitForTimeout(100);
      const scrollXAfterSop = await page.evaluate(() => window.scrollX);
      assert(scrollXAfterSop === 0, `${vp.name}: SOP view scrolled horizontally by ${scrollXAfterSop}px after a sideways wheel gesture`);
    });
    assert(errors.length === 0, `${vp.name}: page threw JS errors: ` + errors.join('; '));
  }
};
