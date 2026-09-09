// Regression test for: "CSV export can grab the wrong data if you're in
// Reports or SOP." exportCsv() used to only guard the Accounts Hub
// sub-view — Reports Overview, Reports Scorecard, and SOP all fell
// through and silently downloaded whatever the stale `tab` variable last
// pointed to. Fixed by blocking export for the whole non-dashboard appView.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    await page.evaluate(() => {
      window.__downloadCalls = [];
      window.download = (name, content, type) => window.__downloadCalls.push({ name, content, type });
      if (typeof store !== 'undefined') {
        store.agency = [{ id: 'a1', name: 'Test Agency' }];
      }
    });

    const cases = [
      { appView: 'reports', reportsSubView: 'overview', expectBlocked: true, label: 'Reports Overview' },
      { appView: 'reports', reportsSubView: 'scorecard', expectBlocked: true, label: 'Reports Scorecard' },
      { appView: 'reports', reportsSubView: 'accounts', expectBlocked: true, label: 'Reports Accounts Hub' },
      { appView: 'sop', reportsSubView: 'overview', expectBlocked: true, label: 'SOP' },
      { appView: 'dashboard', reportsSubView: 'overview', expectBlocked: false, label: 'Dashboard (control)' },
    ];

    for (const c of cases) {
      // Bare identifiers, not window.appView/window.reportsSubView: these
      // are declared with `let` at the top level of index.html's classic
      // script, and `let` globals are NOT own properties of `window` — the
      // app's functions read the lexical binding, so writing through
      // `window.x = ...` would silently create an unrelated shadow copy.
      await page.evaluate(({ nextAppView, nextReportsSubView }) => {
        appView = nextAppView;
        reportsSubView = nextReportsSubView;
        tab = 'agency';
        window.__downloadCalls.length = 0;
      }, { nextAppView: c.appView, nextReportsSubView: c.reportsSubView });
      await page.evaluate(() => { try { exportCsv(); } catch (e) { window.__err = e.message; } });
      await page.waitForTimeout(150);
      const dlCount = await page.evaluate(() => window.__downloadCalls.length);
      if (c.expectBlocked) {
        assert(dlCount === 0, `${c.label}: expected CSV export to be blocked, but download() was called ${dlCount} time(s)`);
      } else {
        assert(dlCount === 1, `${c.label}: expected CSV export to work, but download() was called ${dlCount} time(s)`);
      }
    }
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
