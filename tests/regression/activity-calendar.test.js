// Regression test for the "Activity Calendar" tab — a full month-view
// calendar (like Agency Accountability, Client Notes/Records, and
// Activity History, it's its own tab, not a small sidebar widget) showing
// the signed-in user's own Google Calendar events. Can't drive a real
// Google OAuth consent popup in a headless test, so this exercises the
// app's own glue code directly: switching to the tab, the "not connected"
// state, rendering a real fetched month of events into the grid, opening
// an event's details in-app (never a new tab — the whole point of this
// design), the "+N more" overflow list for a crowded day, month
// navigation, and the error/retry state when the Calendar API rejects
// the token.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page, pageErrors) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });
    await page.waitForTimeout(1000);

    // Opening any new tab/window at all would mean an event click escaped
    // the app instead of showing an in-app overlay — track it so every
    // later assertion can confirm none ever fired.
    let popupOpened = false;
    page.context().on('page', () => { popupOpened = true; });

    // Switching to the tab hides the normal table view and shows the
    // calendar panel, starting in the "not connected" state.
    await page.click('.tab[data-tab="activity-calendar"]');
    await page.waitForTimeout(200);
    const initial = await page.evaluate(() => ({
      panelVisible: document.getElementById('activityCalendarPanel').style.display !== 'none',
      mainPanelHidden: document.getElementById('mainPanel').style.display === 'none',
      hasConnectBtn: !!document.getElementById('acCalConnectBtn'),
      tabActive: document.querySelector('.tab[data-tab="activity-calendar"]').classList.contains('active'),
    }));
    assert(initial.tabActive, 'Expected the Activity Calendar tab to become active when clicked');
    assert(initial.panelVisible, 'Expected the Activity Calendar panel to be visible after switching tabs');
    assert(initial.mainPanelHidden, 'Expected the normal table panel to be hidden, like Activity History does');
    assert(initial.hasConnectBtn, 'Expected a "Connect Google Calendar" button before any connection');

    // Simulate a successful token exchange (the real OAuth popup can't run
    // headless) and a Calendar API response covering: a normal timed
    // event, an all-day event, 4 events crammed onto one day (to exercise
    // the "+N more" overflow row), and one event with a malicious title.
    const monthStr = new Date().toISOString().slice(0, 7); // YYYY-MM, for building in-month dates below
    const day10 = `${monthStr}-10`, day15 = `${monthStr}-15`;
    const todayStr = new Date().toISOString().slice(0, 10); // so the "Today" agenda view (below) has something real to show
    await page.route('**/www.googleapis.com/calendar/v3/calendars/**', route => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ items: [
        { summary: 'Weekly Sync', htmlLink: 'https://calendar.google.com/x', start: { dateTime: `${day10}T15:00:00Z` } },
        { summary: 'Company Holiday', htmlLink: 'https://calendar.google.com/y', start: { date: day10 }, location: 'Office', description: 'Line one\nLine two' },
        { summary: '<img src=x onerror=alert(1)>', start: { dateTime: `${day15}T09:00:00Z` } },
        { summary: 'Standup', start: { dateTime: `${day15}T10:00:00Z` } },
        { summary: 'Review', start: { dateTime: `${day15}T11:00:00Z` } },
        { summary: 'Retro', start: { dateTime: `${day15}T12:00:00Z` } },
        { summary: 'Today Meeting', start: { dateTime: `${todayStr}T14:00:00Z` } },
      ] }),
    }));
    const ready = await page.evaluate(async () => {
      calendarAccessToken = 'fake-access-token';
      calendarTokenExpiry = Date.now() + 3600000;
      await loadActivityCalendarPeriod();
      const panel = document.getElementById('activityCalendarPanel');
      return {
        hasGrid: !!panel.querySelector('.ac-cal-grid'),
        weekdayCount: panel.querySelectorAll('.ac-weekday-head').length,
        dayCellCount: panel.querySelectorAll('.ac-day-cell').length,
        hasRawImgTag: panel.innerHTML.includes('<img'),
        hasEscapedTitle: panel.innerHTML.includes('&lt;img'),
        countBadge: document.getElementById('cnt-activity-calendar').textContent,
      };
    });
    assert(ready.hasGrid, 'Expected the month grid to render once connected');
    assert(ready.weekdayCount === 7, 'Expected 7 weekday headers, got: ' + ready.weekdayCount);
    assert(ready.dayCellCount === 42, 'Expected a 6-week (42 day) grid, got: ' + ready.dayCellCount);
    assert(!ready.hasRawImgTag, 'Expected a malicious event title to be escaped, not rendered as a real <img> tag');
    assert(ready.hasEscapedTitle, 'Expected the malicious title to appear as escaped text');
    assert(ready.countBadge === '7', 'Expected the tab\'s count badge to reflect all 7 events in the visible month, got: ' + ready.countBadge);

    // The actual bug being fixed here: a long event title used to make its
    // column grow past its equal 1/7th share (grid-template-columns:
    // repeat(7,1fr) without minmax(0,...) respects a nowrap child's
    // min-content width), pushing later days off the visible panel. A
    // passing dayCellCount===42 above would NOT have caught this — the
    // cells were all still in the DOM, just laid out wider than the
    // panel. This checks actual layout: no grid row should be wider than
    // the grid itself, and Saturday's cell (the one that got pushed out)
    // must be fully within the panel's visible bounds.
    const overflowCheck = await page.evaluate(() => {
      const grid = document.querySelector('.ac-cal-grid');
      const cells = [...document.querySelectorAll('.ac-day-cell')];
      const gridRect = grid.getBoundingClientRect();
      const lastCellRect = cells[cells.length - 1].getBoundingClientRect();
      return {
        gridScrollWidth: grid.scrollWidth,
        gridClientWidth: grid.clientWidth,
        lastCellRight: lastCellRect.right,
        gridRight: gridRect.right,
      };
    });
    assert(overflowCheck.gridScrollWidth <= overflowCheck.gridClientWidth + 1, 'Expected the month grid to never overflow its own width, got scrollWidth ' + overflowCheck.gridScrollWidth + ' vs clientWidth ' + overflowCheck.gridClientWidth);
    assert(overflowCheck.lastCellRight <= overflowCheck.gridRight + 1, 'Expected the last day cell (Saturday) to stay within the grid\'s visible bounds, not be pushed off it by a long event title');

    // The 4-event day should show at most 3 chips plus a "+1 more" row —
    // clicking it opens an in-app day list, never a new tab.
    const day15Overflow = await page.evaluate((key) => {
      const cell = document.querySelector(`[data-ac-day="${key}"]`);
      return { chipCount: cell.querySelectorAll('.ac-event-chip').length, hasMore: !!cell.querySelector('[data-ac-day-more]'), moreText: cell.querySelector('[data-ac-day-more]')?.textContent };
    }, day15);
    assert(day15Overflow.chipCount === 3, 'Expected at most 3 event chips shown per day, got: ' + day15Overflow.chipCount);
    assert(day15Overflow.hasMore && /\+1 more/.test(day15Overflow.moreText||''), 'Expected a "+1 more" overflow row for the 4-event day, got: ' + day15Overflow.moreText);

    await page.click(`[data-ac-day="${day15}"] [data-ac-day-more]`);
    await page.waitForTimeout(150);
    const dayList = await page.evaluate(() => ({
      overlayOpen: document.getElementById('acEventOverlay').classList.contains('open'),
      rowCount: document.querySelectorAll('#acEventBody [data-ac-day-list-event]').length,
    }));
    assert(dayList.overlayOpen, 'Expected the day-list overlay to open after clicking "+N more"');
    assert(dayList.rowCount === 4, 'Expected all 4 events for that day listed, got: ' + dayList.rowCount);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    assert(!(await page.evaluate(() => document.getElementById('acEventOverlay').classList.contains('open'))), 'Expected Escape to close the day-list overlay');

    // Clicking a single event chip (the all-day one, which carries a
    // location and description) opens its own details in-app.
    await page.click(`[data-ac-day="${day10}"] .ac-event-chip[title="Company Holiday"]`);
    await page.waitForTimeout(150);
    const eventDetail = await page.evaluate(() => ({
      overlayOpen: document.getElementById('acEventOverlay').classList.contains('open'),
      title: document.getElementById('acEventTitle').textContent,
      sub: document.getElementById('acEventSub').textContent,
      bodyHtml: document.getElementById('acEventBody').innerHTML,
    }));
    assert(eventDetail.overlayOpen, 'Expected clicking an event chip to open its detail overlay');
    assert(eventDetail.title === 'Company Holiday', 'Expected the correct event title, got: ' + eventDetail.title);
    assert(/All day/.test(eventDetail.sub), 'Expected the all-day event to say "All day", got: ' + eventDetail.sub);
    assert(eventDetail.bodyHtml.includes('Office'), 'Expected the event location to show, got: ' + eventDetail.bodyHtml);
    assert(!popupOpened, 'Expected no new tab/window to ever open — event details must stay in-app');
    await page.click('#acEventClose');

    // Month navigation: clicking next month changes the header and
    // triggers a fresh fetch (asserted indirectly: status returns to
    // 'ready' with a different month label, no leftover stale grid).
    const beforeMonth = await page.evaluate(() => document.querySelector('.ac-cal-month').textContent);
    await page.click('#acCalNextBtn');
    await page.waitForTimeout(300);
    const afterMonth = await page.evaluate(() => document.querySelector('.ac-cal-month').textContent);
    assert(afterMonth !== beforeMonth, 'Expected the month label to change after clicking next month');
    await page.click('#acCalTodayBtn');
    await page.waitForTimeout(300);
    const backToToday = await page.evaluate(() => document.querySelector('.ac-cal-month').textContent);
    assert(backToToday === beforeMonth, 'Expected "Today" to return to the originally-shown month, got: ' + backToToday);

    // The Today/Weekly/Monthly mode toggle. "Today" always means the
    // actual current date, has no prev/next, and lists just that day's
    // events as a simple agenda instead of a tiny grid cell.
    await page.click('[data-ac-mode="day"]');
    await page.waitForTimeout(200);
    const todayMode = await page.evaluate(() => ({
      hasGrid: !!document.querySelector('.ac-cal-grid'),
      hasAgenda: !!document.querySelector('.ac-day-agenda'),
      agendaText: document.querySelector('.ac-day-agenda')?.textContent || '',
      hasPrevNext: !!document.getElementById('acCalPrevBtn'),
      activeLabel: document.querySelector('[data-ac-mode="day"]').classList.contains('on'),
    }));
    assert(!todayMode.hasGrid && todayMode.hasAgenda, 'Expected "Today" to render a plain agenda list, not a grid');
    assert(todayMode.agendaText.includes('Today Meeting'), 'Expected today\'s actual event to show in the agenda, got: ' + todayMode.agendaText);
    assert(!todayMode.hasPrevNext, 'Expected "Today" to have no prev/next — it always means the actual current date');
    assert(todayMode.activeLabel, 'Expected the "Today" toggle button to show as active');

    // "Weekly" — a 7-day row, wider cells (more chips fit before "+N
    // more"), with prev/next stepping by a full week.
    await page.click('[data-ac-mode="week"]');
    await page.waitForTimeout(200);
    const weekMode = await page.evaluate(() => ({
      hasWeekGrid: !!document.querySelector('.ac-cal-grid--week'),
      cellCount: document.querySelectorAll('.ac-day-cell').length,
      hasPrevNext: !!document.getElementById('acCalPrevBtn'),
    }));
    assert(weekMode.hasWeekGrid && weekMode.cellCount === 7, 'Expected "Weekly" to render exactly 7 day cells in a single row, got: ' + weekMode.cellCount);
    assert(weekMode.hasPrevNext, 'Expected "Weekly" to have prev/next to step by week');
    const weekLabelBefore = await page.evaluate(() => document.querySelector('.ac-cal-month').textContent);
    await page.click('#acCalNextBtn');
    await page.waitForTimeout(200);
    const weekLabelAfter = await page.evaluate(() => document.querySelector('.ac-cal-month').textContent);
    assert(weekLabelAfter !== weekLabelBefore, 'Expected next-week navigation to change the displayed week label');

    // Back to "Monthly" for the remaining checks below.
    await page.evaluate(() => { document.querySelector('[data-ac-mode="month"]').click(); });
    await page.waitForTimeout(200);

    // Error/expired-token case: Calendar API rejects with 401 -> the token
    // is cleared and the panel shows a retry affordance instead of an
    // empty-looking grid indistinguishable from "no events this month".
    await page.unroute('**/www.googleapis.com/calendar/v3/calendars/**');
    await page.route('**/www.googleapis.com/calendar/v3/calendars/**', route => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
    const errored = await page.evaluate(async () => {
      calendarAccessToken = 'fake-access-token';
      calendarTokenExpiry = Date.now() + 3600000;
      await loadActivityCalendarPeriod();
      return {
        hasRetryBtn: !!document.getElementById('acCalRetryBtn'),
        hasGrid: !!document.querySelector('.ac-cal-grid'),
        tokenCleared: calendarAccessToken === null,
      };
    });
    assert(errored.hasRetryBtn, 'Expected a retry button after a 401 from the Calendar API');
    assert(!errored.hasGrid, 'Expected the grid to be replaced by the error state, not left showing stale data');
    assert(errored.tokenCleared, 'Expected the stale access token to be cleared after a 401');
    // Chromium logs any non-2xx fetch response as its own console.error
    // regardless of the app's own handling — expected noise from this
    // deliberately triggered 401, filtered here rather than in the shared
    // helper (which should stay strict for every other test).
    for (let i = pageErrors.length - 1; i >= 0; i--) {
      if (/401 \(Unauthorized\)/.test(pageErrors[i])) pageErrors.splice(i, 1);
    }
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
