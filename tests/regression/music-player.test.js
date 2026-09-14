// Regression test for the sidebar's music search + mini player. The real
// YouTube Data API call and the real YouTube IFrame Player are both out of
// scope for an automated test (network-dependent, quota-consuming, and the
// IFrame Player API script is mocked away here rather than loaded for
// real) — this instead verifies the parts entirely under this app's
// control: /api/youtube-search is called with the search text and the
// signed-in session token, results render as clickable rows, clicking one
// updates the mini player bar (title/channel/controls), Stop clears it
// back out, an empty query clears results instead of searching, and a
// failed search shows the server's error message instead of throwing.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    let lastSearchBody = null;
    await page.route('**/api/youtube-search', (route) => {
      const body = JSON.parse(route.request().postData() || '{}');
      lastSearchBody = body;
      if (body.q === 'trigger-error') {
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'Quota exceeded for today.' }) });
        return;
      }
      if (body.q === 'no-results-query') {
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, results: [] }) });
        return;
      }
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          results: [
            { videoId: 'abc123', title: 'Lofi Beats to Focus To', channel: 'Chill Channel', thumbnail: 'https://example.com/thumb1.jpg' },
            { videoId: 'def456', title: 'Synthwave Radio', channel: 'Retro Sounds', thumbnail: 'https://example.com/thumb2.jpg' },
          ],
        }),
      });
    });
    // The real IFrame Player API is intentionally never exercised here —
    // this just keeps the <script src="https://www.youtube.com/iframe_api">
    // tag from hanging on a real network request during the test.
    await page.route('**/youtube.com/iframe_api**', route => route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }));

    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });
    await page.evaluate(() => { try { localStorage.setItem('lava_auth_ok', 'fake-session-token-for-test'); } catch (e) {} });

    // Search and verify the request + rendered results.
    await page.fill('#musicSearchInput', 'lofi beats');
    await page.click('#musicSearchBtn');
    await page.waitForTimeout(200);

    assert(lastSearchBody && lastSearchBody.q === 'lofi beats', 'Expected /api/youtube-search to be called with q="lofi beats", got: ' + JSON.stringify(lastSearchBody));
    assert(lastSearchBody.credentialHash === 'fake-session-token-for-test', 'Expected the search request to include the signed-in session token as credentialHash');

    const rowTexts = await page.$$eval('#musicResults .music-result-row .music-result-title', els => els.map(el => el.textContent));
    assert(rowTexts.length === 2, 'Expected 2 result rows to render, got ' + rowTexts.length);
    assert(rowTexts.includes('Lofi Beats to Focus To'), 'Expected a result row titled "Lofi Beats to Focus To", got: ' + rowTexts.join(', '));

    // Click a result: the mini player bar should show it.
    await page.click('#musicResults .music-result-row:first-child');
    await page.waitForTimeout(150);
    const playerState = await page.evaluate(() => ({
      barVisible: document.getElementById('musicPlayerBar').style.display !== 'none',
      title: document.querySelector('#musicPlayerBar .music-player-title') ? document.querySelector('#musicPlayerBar .music-player-title').textContent : null,
      hasPlayPause: !!document.getElementById('musicPlayPauseBtn'),
      hasStop: !!document.getElementById('musicStopBtn'),
      currentTrackVideoId: musicCurrentTrack ? musicCurrentTrack.videoId : null,
    }));
    assert(playerState.barVisible, 'Expected the mini player bar to become visible after clicking a result');
    assert(playerState.title === 'Lofi Beats to Focus To', 'Expected the player bar to show the clicked track\'s title, got: ' + playerState.title);
    assert(playerState.hasPlayPause && playerState.hasStop, 'Expected Play/Pause and Stop controls in the player bar');
    assert(playerState.currentTrackVideoId === 'abc123', 'Expected musicCurrentTrack to be set to the clicked video, got: ' + playerState.currentTrackVideoId);

    // Stop clears the player back out.
    await page.click('#musicStopBtn');
    await page.waitForTimeout(150);
    const afterStop = await page.evaluate(() => ({
      barVisible: document.getElementById('musicPlayerBar').style.display !== 'none',
      currentTrack: musicCurrentTrack,
    }));
    assert(!afterStop.barVisible, 'Expected the player bar to hide again after Stop');
    assert(afterStop.currentTrack === null, 'Expected musicCurrentTrack to be cleared after Stop');

    // An empty query clears results instead of firing a search.
    lastSearchBody = null;
    await page.fill('#musicSearchInput', '');
    await page.click('#musicSearchBtn');
    await page.waitForTimeout(150);
    const emptyResultsHtml = await page.evaluate(() => document.getElementById('musicResults').innerHTML.trim());
    assert(emptyResultsHtml === '', 'Expected an empty query to clear the results list without searching, got: ' + emptyResultsHtml);
    assert(lastSearchBody === null, 'Expected an empty query not to call /api/youtube-search at all');

    // A query with zero matches shows an empty-state message, not a blank box.
    await page.fill('#musicSearchInput', 'no-results-query');
    await page.click('#musicSearchBtn');
    await page.waitForTimeout(150);
    const noResultsText = await page.evaluate(() => document.getElementById('musicResults').textContent.trim());
    assert(noResultsText === 'No results.', 'Expected a "No results." message for a zero-match search, got: ' + noResultsText);

    // A server-side error surfaces its message instead of throwing.
    await page.fill('#musicSearchInput', 'trigger-error');
    await page.click('#musicSearchBtn');
    await page.waitForTimeout(150);
    const errorText = await page.evaluate(() => document.getElementById('musicResults').textContent.trim());
    assert(errorText === 'Quota exceeded for today.', 'Expected the server error message to render, got: ' + errorText);
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
