// Regression test for the sidebar "Activity Calendar" widget — a
// read-only agenda of the signed-in user's own upcoming Google Calendar
// events, added below Activity History. Can't drive a real Google OAuth
// consent popup in a headless test, so this exercises the app's own glue
// code directly: the initial "not connected" state, rendering a real
// fetched event list once a (fake) access token is in hand, safely
// escaping event data pulled from an external API, and the error/retry
// state when the Calendar API rejects the token (e.g. expired).
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page, pageErrors) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    // Initial state: not connected yet, offers a Connect button, no
    // access token has been requested from Google.
    const initial = await page.evaluate(() => ({
      html: document.getElementById('activityCalendarBody').innerHTML,
      hasConnectBtn: !!document.getElementById('calendarConnectBtn'),
      tokenValid: calendarTokenValid(),
    }));
    assert(initial.hasConnectBtn, 'Expected a "Connect Google Calendar" button before any connection, got: ' + initial.html);
    assert(initial.tokenValid === false, 'Expected no valid calendar token before connecting');

    // Simulate a successful token exchange (the real OAuth popup can't run
    // headless) and a Calendar API response with one normal event and one
    // event carrying a malicious title, to confirm it's escaped rather than
    // injected as HTML.
    await page.route('**/www.googleapis.com/calendar/v3/calendars/**', route => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ items: [
        { summary: 'Weekly Sync', htmlLink: 'https://calendar.google.com/event?eid=abc', start: { dateTime: '2026-01-05T15:00:00Z' } },
        { summary: '<img src=x onerror=alert(1)>', htmlLink: 'https://calendar.google.com/event?eid=xss', start: { date: '2026-01-06' } },
      ] }),
    }));
    const ready = await page.evaluate(async () => {
      calendarAccessToken = 'fake-access-token';
      calendarTokenExpiry = Date.now() + 3600000;
      await loadActivityCalendarEvents();
      const body = document.getElementById('activityCalendarBody');
      return { html: body.innerHTML, eventCount: body.querySelectorAll('.ac-event').length, hasRawImgTag: body.innerHTML.includes('<img') };
    });
    assert(ready.eventCount === 2, 'Expected 2 rendered events, got: ' + ready.eventCount + ' — html: ' + ready.html);
    assert(ready.html.includes('Weekly Sync'), 'Expected the normal event title to render, got: ' + ready.html);
    assert(!ready.hasRawImgTag, 'Expected a malicious event title to be escaped, not rendered as a real <img> tag: ' + ready.html);
    assert(ready.html.includes('&lt;img'), 'Expected the malicious title to appear as escaped text, got: ' + ready.html);

    // Error/expired-token case: Calendar API rejects with 401 -> the token
    // is cleared and the widget shows a retry affordance, not a silent
    // empty list (which would look identical to "no events today").
    await page.unroute('**/www.googleapis.com/calendar/v3/calendars/**');
    await page.route('**/www.googleapis.com/calendar/v3/calendars/**', route => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
    const errored = await page.evaluate(async () => {
      calendarAccessToken = 'fake-access-token';
      calendarTokenExpiry = Date.now() + 3600000;
      await loadActivityCalendarEvents();
      return {
        html: document.getElementById('activityCalendarBody').innerHTML,
        hasRetryBtn: !!document.getElementById('calendarRetryBtn'),
        tokenCleared: calendarAccessToken === null,
      };
    });
    assert(errored.hasRetryBtn, 'Expected a retry button after a 401 from the Calendar API, got: ' + errored.html);
    assert(errored.tokenCleared, 'Expected the stale access token to be cleared after a 401');
    // Chromium itself logs any non-2xx fetch response as a console.error
    // ("Failed to load resource") regardless of whether the app's own code
    // handled it cleanly — that's expected noise from this deliberately
    // triggered 401, not a real page bug, so it's filtered out here rather
    // than in the shared helper (which should stay strict for every other
    // test that never expects a failed request at all).
    for (let i = pageErrors.length - 1; i >= 0; i--) {
      if (/401 \(Unauthorized\)/.test(pageErrors[i])) pageErrors.splice(i, 1);
    }

    // No empty-events case is mistaken for either of the above: an empty
    // but successful response shows its own distinct message.
    await page.unroute('**/www.googleapis.com/calendar/v3/calendars/**');
    await page.route('**/www.googleapis.com/calendar/v3/calendars/**', route => route.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify({ items: [] }),
    }));
    const empty = await page.evaluate(async () => {
      calendarAccessToken = 'fake-access-token';
      calendarTokenExpiry = Date.now() + 3600000;
      await loadActivityCalendarEvents();
      return document.getElementById('activityCalendarBody').innerHTML;
    });
    assert(/no upcoming events/i.test(empty), 'Expected a distinct "no upcoming events" message for a genuinely empty calendar, got: ' + empty);
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
