// Regression test for the "Content thin" detail breakdown: the badge
// behind sopContentCheckBadge()/sopContentCheckDetailHTML() must render
// the exact word count, step-marker count, and gap list a manager needs
// to see WHY a doc landed on its verdict, not just the pass/fail label.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    const badge = await page.evaluate(() => {
      return sopContentCheckBadge({
        verdict: 'thin', wordCount: 120, hasSteps: false, stepMarkers: 1,
        thresholds: { minWordsEmpty: 50, minWordsComplete: 300, minStepMarkers: 3 },
        gaps: ['Fairly short — 120 words found, 300+ expected for a thorough SOP.'],
        checkedAt: Date.now(),
      });
    });
    assert(badge && badge.text === 'Content thin', 'Expected "thin" verdict to produce a "Content thin" badge, got: ' + JSON.stringify(badge));

    const html = await page.evaluate(() => {
      return sopContentCheckDetailHTML({
        verdict: 'thin', wordCount: 120, hasSteps: false, stepMarkers: 1,
        thresholds: { minWordsEmpty: 50, minWordsComplete: 300, minStepMarkers: 3 },
        gaps: ['Fairly short — 120 words found, 300+ expected for a thorough SOP.'],
        checkedAt: Date.now(),
      });
    });
    assert(html.includes('120'), 'Detail HTML missing the actual word count (120): ' + html.slice(0, 200));
    assert(html.includes('300+ expected'), 'Detail HTML missing the word-count threshold: ' + html.slice(0, 200));
    assert(html.includes('3+ expected'), 'Detail HTML missing the step-marker threshold: ' + html.slice(0, 200));
    assert(html.includes('Fairly short'), 'Detail HTML missing the gap explanation text: ' + html.slice(0, 200));

    // Empty and complete verdicts must map to their own distinct badges.
    const emptyBadge = await page.evaluate(() => sopContentCheckBadge({ verdict: 'empty' }));
    assert(emptyBadge.text === 'Content empty', 'Expected "empty" verdict to produce "Content empty" badge, got: ' + JSON.stringify(emptyBadge));
    const completeBadge = await page.evaluate(() => sopContentCheckBadge({ verdict: 'complete' }));
    assert(completeBadge.text === 'Content OK', 'Expected "complete" verdict to produce "Content OK" badge, got: ' + JSON.stringify(completeBadge));

    const nullBadge = await page.evaluate(() => sopContentCheckBadge(null));
    assert(nullBadge === null, 'Expected no contentCheck to produce no badge, got: ' + JSON.stringify(nullBadge));
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
