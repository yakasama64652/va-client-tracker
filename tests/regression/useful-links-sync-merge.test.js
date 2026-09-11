// Regression test for a real bug: a link added while the cloud table was
// missing a column this app now writes (is_folder/folder_id, added for
// the folders feature) saved fine to localStorage and stayed visible —
// right up until the next page load, when loadUsefulLinks() replaced the
// whole local list with whatever the cloud fetch returned, silently
// wiping out the link that never made it to the cloud.
//
// loadUsefulLinks() now MERGES the cloud fetch into the existing local
// list instead of replacing it outright, so a row the cloud fetch didn't
// return (because it was never successfully synced) survives instead of
// disappearing. This test simulates exactly that: a locally-known link
// the mocked cloud fetch "doesn't know about" must still be there after
// loadUsefulLinks() runs.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    // Playwright tries routes in most-recently-registered-first order, so
    // the broad catch-all must be registered BEFORE the specific one for
    // the specific mock to actually win for useful_links requests.
    await page.route('**/*.supabase.co/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    // A cloud fetch of useful_links that "forgot" a row a device already
    // has locally — the exact shape of the bug (a failed/incomplete sync).
    await page.route('**/rest/v1/useful_links**', (route) => {
      if (route.request().method() === 'GET') {
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([
            { id: 'cloud-only', name: 'Cloud Only Link', url: 'https://example.com/cloud', pos: 0, is_folder: false, folder_id: null },
          ]),
        });
      } else {
        route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      }
    });

    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'load' });
    await page.waitForTimeout(800);
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });

    // Seed a link that exists ONLY locally — standing in for one that was
    // added while the cloud write was silently failing.
    await page.evaluate(() => {
      usefulLinks.length = 0;
      usefulLinks.push({ id: 'local-only', name: 'Local Only Link', url: 'https://example.com/local', pos: 1, isFolder: false, folderId: null });
      saveUsefulLinksLocal();
    });

    await page.evaluate(() => { ensureSupa(); CLOUD = true; });
    await page.evaluate(() => loadUsefulLinks());
    await page.waitForTimeout(200);

    const result = await page.evaluate(() => ({
      ids: usefulLinks.map(r => r.id).sort(),
      localLinkStillThere: usefulLinks.some(r => r.id === 'local-only'),
      cloudLinkPresent: usefulLinks.some(r => r.id === 'cloud-only'),
    }));

    assert(result.localLinkStillThere, `Expected the local-only link to survive a merge with an incomplete cloud fetch, got ids: ${JSON.stringify(result.ids)}`);
    assert(result.cloudLinkPresent, `Expected the cloud-only link to also be present after merging, got ids: ${JSON.stringify(result.ids)}`);

    // Confirm it's not just in memory — it must have been re-saved locally too.
    const persisted = await page.evaluate(() => {
      try { return JSON.parse(localStorage.getItem('lava_useful_links_v1') || '[]').some(r => r.id === 'local-only'); }
      catch (e) { return false; }
    });
    assert(persisted, 'Expected the merged list (including the local-only link) to be saved back to localStorage');
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
