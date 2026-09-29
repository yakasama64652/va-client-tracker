// Regression test for the shared "point and show" floating tooltip
// (#repChartTip, used by the VA name's Tasks hover, Last Contact Date, the
// Reports chart, and SOP) being effectively unscrollable when its content
// overflowed its 220px max-height: it had pointer-events:none (so no
// wheel/hover event could ever reach it) and repositioned itself on every
// mousemove while the trigger was still hovered, so moving the cursor
// toward the tip to scroll it just made it slide away. Fixed by positioning
// once instead of chasing the cursor, dropping pointer-events:none, and
// giving mouseleave-from-trigger a short grace period that's cancelled if
// the mouse actually lands on the tip — long enough to cross the gap
// between the trigger and the tip without it vanishing first.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });

    await page.evaluate(() => {
      store.agency = [{ id: 'ag1', agency: 'Test Insurance Co', status: 'Active' }];
      store.vas = [{ id: 'va1', agency_id: 'ag1', name: 'Long Note VA', startDate: '2026-01-05', nextCheckin: '2026-09-20' }];
      store.notes = [{
        id: 'n1', agency: 'Test Insurance Co', va: 'Long Note VA', date: '2026-09-10',
        checkinType: 'Week 3 check-in', channel: 'Zoom', status: 'Show', accountManager: 'Alicia',
        notes: 'A very long note. '.repeat(40), // long enough to force the tip past its 220px max-height
      }];
      setTab('agency'); // "All Details" — nothing is auto-selected, so click the one agency below
    });
    await page.waitForTimeout(300);
    await page.click('.amd-list-item');
    // Selecting a row now runs through the scoped Ember Beam transition
    // (runAmdDetailTransition()) — a ~170ms delay before the detail panel
    // actually updates.
    await page.waitForTimeout(220);

    const cell = page.locator('.va-card .va-name-hover[data-tip-title*="Last Contact"]');
    await cell.hover();
    await page.waitForTimeout(100);

    const shownAndScrollable = await page.evaluate(() => {
      const tip = document.getElementById('repChartTip');
      const cs = getComputedStyle(tip);
      return {
        showing: tip.classList.contains('show'),
        pointerEvents: cs.pointerEvents,
        overflowsHeight: tip.scrollHeight > tip.clientHeight,
      };
    });
    assert(shownAndScrollable.showing, 'Expected the tooltip to be showing after hovering the cell');
    assert(shownAndScrollable.pointerEvents !== 'none', 'Expected the tooltip to accept pointer events (so wheel/scroll can reach it), got pointer-events: ' + shownAndScrollable.pointerEvents);
    assert(shownAndScrollable.overflowsHeight, 'Expected this long note to overflow the tooltip\'s max-height (the actual scrolling scenario being tested)');

    // Moving the mouse off the trigger and onto the tip itself (crossing the
    // gap between them, same as a real user reaching for the scrollbar)
    // must NOT hide it.
    await page.evaluate(() => {
      const cellEl = document.querySelector('.va-card .va-name-hover[data-tip-title*="Last Contact"]');
      const tip = document.getElementById('repChartTip');
      cellEl.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: tip }));
      tip.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
    });
    await page.waitForTimeout(250); // past the hide grace period
    let stillShowing = await page.evaluate(() => document.getElementById('repChartTip').classList.contains('show'));
    assert(stillShowing, 'Expected the tooltip to stay open when the mouse moves onto it instead of vanishing before it can be scrolled');

    // Scrolling inside it should actually move its content.
    await page.evaluate(() => { document.getElementById('repChartTip').scrollTop = 40; });
    const scrolled = await page.evaluate(() => document.getElementById('repChartTip').scrollTop);
    assert(scrolled > 0, 'Expected the tooltip to actually scroll, got scrollTop: ' + scrolled);

    // Leaving the tip (without going back to the trigger) hides it again.
    await page.evaluate(() => { document.getElementById('repChartTip').dispatchEvent(new MouseEvent('mouseleave', { bubbles: false })); });
    await page.waitForTimeout(300);
    stillShowing = await page.evaluate(() => document.getElementById('repChartTip').classList.contains('show'));
    assert(!stillShowing, 'Expected the tooltip to hide once the mouse leaves it entirely');
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
