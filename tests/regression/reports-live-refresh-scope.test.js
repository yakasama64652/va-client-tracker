// Regression test for: "Live updates from teammates can silently swap
// what you're looking at in Reports." refreshUI() only branched on
// Accounts Hub vs. everything else when appView is 'reports', so a live
// update while viewing the Scorecard Report silently re-rendered Overview
// instead. Fixed by adding the missing reportsSubView==='scorecard' branch.
const { withPage, assert, BASE_URL } = require('../helpers');

async function callAndTrack(page, subView, watchedFns) {
  return page.evaluate(({ subView, watchedFns }) => {
    // Bare identifiers: appView/reportsSubView are `let` globals in
    // index.html's classic script, so they are NOT own properties of
    // `window` — window.appView = ... would silently write an unrelated
    // shadow property instead of the binding the app's code actually reads.
    appView = 'reports';
    reportsSubView = subView;
    const calls = [];
    const originals = {};
    watchedFns.forEach(name => {
      originals[name] = window[name];
      window[name] = function (...args) {
        calls.push(name);
        return originals[name] ? originals[name].apply(this, args) : undefined;
      };
    });
    try { refreshUI(); } catch (e) { calls.push('ERROR:' + e.message); }
    watchedFns.forEach(name => { window[name] = originals[name]; });
    return calls;
  }, { subView, watchedFns });
}

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => {
      if (typeof store !== 'undefined') store.agency = [{ id: 'a1', name: 'Test Agency' }];
    });

    const watched = ['renderScorecardReportPage', 'renderReports', 'renderAmHub', 'renderShowRateReportPage'];

    const scorecardCalls = await callAndTrack(page, 'scorecard', watched);
    assert(scorecardCalls.includes('renderScorecardReportPage'), 'Scorecard sub-view: expected renderScorecardReportPage() to run, got: ' + scorecardCalls.join(','));
    assert(!scorecardCalls.includes('renderReports'), 'Scorecard sub-view: renderReports() (Overview) ran instead of/alongside the Scorecard report: ' + scorecardCalls.join(','));

    const accountsCalls = await callAndTrack(page, 'accounts', watched);
    assert(accountsCalls.includes('renderAmHub'), 'Accounts Hub sub-view regressed: expected renderAmHub() to run, got: ' + accountsCalls.join(','));

    const showRateCalls = await callAndTrack(page, 'showrate', watched);
    assert(showRateCalls.includes('renderShowRateReportPage'), 'Show Rate Report sub-view: expected renderShowRateReportPage() to run, got: ' + showRateCalls.join(','));
    assert(!showRateCalls.includes('renderReports'), 'Show Rate Report sub-view: renderReports() (Overview) ran instead of/alongside it: ' + showRateCalls.join(','));

    const overviewCalls = await callAndTrack(page, 'overview', watched);
    assert(overviewCalls.includes('renderReports'), 'Overview sub-view regressed: expected renderReports() to run, got: ' + overviewCalls.join(','));
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
