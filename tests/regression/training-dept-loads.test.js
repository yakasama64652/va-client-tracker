// Smoke test for TrainingDept.html — first regression coverage for this
// file. Guards the boot sequence specifically: loadIdxRoster()/loadSopRows()
// used to read index.html's agency_accountability/agency_vas/sops tables
// directly with the anon key via a second `idxSupabase` client; those three
// tables are now RLS-locked (see index.html's Supabase lockdown), so reads
// go through the gated /api/training-roster proxy instead. This just
// verifies the page still boots cleanly with that rewiring in place — no
// leftover reference to the removed idxSupabase client, no unhandled
// rejection from the roster fetch failing (there's no real backend here).
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/TrainingDept.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    const title = await page.evaluate(() => document.title);
    assert(title && title.length > 0, 'Expected the page to render a title, got: ' + title);
  });
  // TrainingDept.html calls its own /api/* endpoints (session checks, the
  // roster proxy, etc.) unconditionally during boot, and this test harness
  // is a plain static file server with none of those serverless functions
  // running — Chrome logs every one of those as a "Failed to load resource"
  // console error regardless of whether the page's own JS handles the
  // rejection gracefully (it does; see loadIdxRoster/loadSopRows try/catch).
  // Only a real page error (an actual uncaught JS exception) should fail
  // this test.
  const realErrors = errors.filter(e => !e.startsWith('console.error: Failed to load resource'));
  assert(realErrors.length === 0, 'Page threw JS errors: ' + realErrors.join('; '));
};
