// Keyboard fixes from the R2 accessibility review:
// 1. Escape closes only the top-most layer. In the Log check-in pair it
//    closes the note drawer first (focus goes back into the scorecard), then
//    the scorecard. If the layer was typed into, it asks before discarding,
//    and "Keep editing" / Escape again leaves both panels open.
// 2. Enter on Today's "Log check-in" button logs a check-in (it used to be
//    swallowed by the row, which opened the agency instead).
// 3. Closed panels are inert (out of the Tab order); the page has a main
//    landmark, a level-1 heading and a skip link.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.route('**/api/write', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: null, error: null }) }));
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => {
      const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none';
      const iso = d => { const x = new Date(TODAY + d * 864e5); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
      store.agency = [{ id: 'ag1', agency: 'Sample Insurance Co', status: 'Active', poc: 'Alicia', teamLeader: 'Tess' }];
      store.vas = [{ id: 'w1', agency_id: 'ag1', name: 'Nina New', retention: 'Active', startDate: iso(-20), nextCheckin: iso(0) }];
      store.notes = []; store.scorecards = []; store.activity = [];
      myAccess = { loaded: true, enforced: true, admin: true, amNames: [] };
      refreshUI(); goToday();
    });
    const st = () => page.evaluate(() => ({
      sc: document.getElementById('scOverlay').classList.contains('open'),
      dr: document.getElementById('drawer').classList.contains('open'),
      confirm: !!document.querySelector('.confirm'),
      focusInSc: document.getElementById('scOverlay').contains(document.activeElement),
      drawerInert: document.getElementById('drawer').inert,
      sidebarInert: document.getElementById('sidebar').inert,
    }));

    // Static structure
    const s0 = await page.evaluate(() => ({
      main: !!document.querySelector('.lb-main[role="main"]'),
      h1: !!document.querySelector('#lbPageTitle [role="heading"][aria-level="1"]'),
      skip: !!document.getElementById('skipLink'),
    }));
    assert(s0.main && s0.h1 && s0.skip, 'Page needs a main landmark, a level-1 heading and a skip link, got: ' + JSON.stringify(s0));
    const c0 = await st();
    assert(c0.drawerInert && c0.sidebarInert, 'Closed drawer and alerts sidebar must be inert, got: ' + JSON.stringify(c0));

    // 2. Enter on the Log check-in button opens the pair (not the agency)
    await page.focus('#todayView [data-log-checkin="w1"]');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    const c1 = await st();
    assert(c1.sc && c1.dr && !c1.drawerInert, 'Enter on Log check-in should open scorecard + note, got: ' + JSON.stringify(c1));

    // 1a. Typed note: Escape asks first; Escape again keeps both open
    await page.locator('#drawerBody [data-k="notes"]').fill('Talked with the agency.');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    const c2 = await st();
    assert(c2.confirm && c2.sc && c2.dr, 'Escape on a typed note must ask before discarding, got: ' + JSON.stringify(c2));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    const c3 = await st();
    assert(!c3.confirm && c3.sc && c3.dr, 'Escape on the question should keep editing, got: ' + JSON.stringify(c3));
    const kept = await page.locator('#drawerBody [data-k="notes"]').inputValue();
    assert(kept === 'Talked with the agency.', 'Typed note must survive, got: ' + kept);

    // 1b. Discard closes only the drawer; focus returns into the scorecard
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    await page.click('.confirm [data-yes]');
    await page.waitForTimeout(250);
    const c4 = await st();
    assert(!c4.dr && c4.sc && c4.focusInSc, 'Discard should close only the note and focus the scorecard, got: ' + JSON.stringify(c4));

    // 1c. Untouched scorecard: Escape closes it straight away
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    const c5 = await st();
    assert(!c5.sc && !c5.dr && !c5.confirm && c5.drawerInert, 'Second Escape should close the untouched scorecard, got: ' + JSON.stringify(c5));
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
