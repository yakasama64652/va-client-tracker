// Regression test for the sidebar's music search + the topbar's transport
// controls/visualizer. The real YouTube Data API call and the real YouTube
// IFrame Player are both out of scope for an automated test
// (network-dependent, quota-consuming, and the IFrame Player API script is
// mocked away here rather than loaded for real) — this instead verifies
// the parts entirely under this app's control: /api/youtube-search is
// called with the search text and the signed-in session token, results
// render as clickable rows, clicking one shows the topbar widget
// (title/visualizer/controls) and highlights that row, Next/Prev step
// through the queue built from the results list (disabled at the ends),
// Stop clears everything back out, an empty query clears results instead
// of searching, and a failed search shows the server's error message
// instead of throwing.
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
            { videoId: 'ghi789', title: 'Deep Focus Music', channel: 'Study Vibes', thumbnail: 'https://example.com/thumb3.jpg' },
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
    assert(rowTexts.length === 3, 'Expected 3 result rows to render, got ' + rowTexts.length);
    assert(rowTexts.includes('Lofi Beats to Focus To'), 'Expected a result row titled "Lofi Beats to Focus To", got: ' + rowTexts.join(', '));

    const readTopbar = () => page.evaluate(() => ({
      widgetVisible: document.getElementById('topbarMusicWidget').style.display !== 'none',
      title: document.getElementById('topbarMusicTitle').textContent,
      vizPlaying: document.getElementById('topbarMusicViz').classList.contains('playing'),
      prevDisabled: document.getElementById('topbarMusicPrevBtn').disabled,
      nextDisabled: document.getElementById('topbarMusicNextBtn').disabled,
      currentTrackVideoId: musicCurrentTrack ? musicCurrentTrack.videoId : null,
      playingRowIdx: (() => {
        const el = document.querySelector('#musicResults .music-result-row.playing');
        return el ? +el.dataset.musicIdx : null;
      })(),
    }));

    // Click the FIRST result: topbar widget should appear, Prev disabled
    // (nothing before it), Next enabled (two more tracks queued after it).
    await page.click('#musicResults .music-result-row:nth-child(1)');
    await page.waitForTimeout(150);
    let s = await readTopbar();
    assert(s.widgetVisible, 'Expected the topbar music widget to become visible after clicking a result');
    assert(s.title === 'Lofi Beats to Focus To', 'Expected the topbar widget to show the clicked track\'s title, got: ' + s.title);
    assert(s.vizPlaying, 'Expected the visualizer to be in its "playing" state right after starting a track');
    assert(s.currentTrackVideoId === 'abc123', 'Expected musicCurrentTrack to be set to the clicked video, got: ' + s.currentTrackVideoId);
    assert(s.prevDisabled === true, 'Expected Previous to be disabled on the first track of the queue');
    assert(s.nextDisabled === false, 'Expected Next to be enabled with two more tracks queued after the first');
    assert(s.playingRowIdx === 0, 'Expected the first result row to carry the "playing" highlight, got row index: ' + s.playingRowIdx);

    // Next: moves to track 2 of 3 — both Prev and Next enabled.
    await page.click('#topbarMusicNextBtn');
    await page.waitForTimeout(150);
    s = await readTopbar();
    assert(s.title === 'Synthwave Radio', 'Expected Next to advance to "Synthwave Radio", got: ' + s.title);
    assert(s.prevDisabled === false && s.nextDisabled === false, 'Expected both Previous and Next enabled on the middle track');
    assert(s.playingRowIdx === 1, 'Expected the second result row to carry the "playing" highlight after Next, got row index: ' + s.playingRowIdx);

    // Next again: last track (3 of 3) — Next now disabled.
    await page.click('#topbarMusicNextBtn');
    await page.waitForTimeout(150);
    s = await readTopbar();
    assert(s.title === 'Deep Focus Music', 'Expected Next to advance to "Deep Focus Music", got: ' + s.title);
    assert(s.nextDisabled === true, 'Expected Next to be disabled on the last track of the queue');
    assert(s.prevDisabled === false, 'Expected Previous to still be enabled on the last track');

    // Prev: back to track 2 of 3.
    await page.click('#topbarMusicPrevBtn');
    await page.waitForTimeout(150);
    s = await readTopbar();
    assert(s.title === 'Synthwave Radio', 'Expected Previous to go back to "Synthwave Radio", got: ' + s.title);

    // Stop clears the topbar widget, the current track, and the queue.
    await page.click('#topbarMusicStopBtn');
    await page.waitForTimeout(150);
    const afterStop = await page.evaluate(() => ({
      widgetVisible: document.getElementById('topbarMusicWidget').style.display !== 'none',
      currentTrack: musicCurrentTrack,
      playingRow: document.querySelector('#musicResults .music-result-row.playing'),
    }));
    assert(!afterStop.widgetVisible, 'Expected the topbar widget to hide again after Stop');
    assert(afterStop.currentTrack === null, 'Expected musicCurrentTrack to be cleared after Stop');
    assert(afterStop.playingRow === null, 'Expected no result row to carry the "playing" highlight after Stop');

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
