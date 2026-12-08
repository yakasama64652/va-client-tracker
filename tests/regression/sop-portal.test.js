// Regression test for the SOP > "SOP Portal" sub-nav item, which embeds a
// colleague's separate app (own repo/Supabase/Vercel deployment,
// lava-insurance-sop-portal.vercel.app) inside an iframe. Verifies: the
// sub-nav only shows while appView==='sop', switching to Portal hides the
// SOP Tracker and shows the iframe pointed at the right URL, the iframe
// src is set lazily (not fetched until the tab is actually opened),
// switching back to Tracker hides the portal again, a live data refresh
// while on the Portal tab doesn't silently swap the view back to the
// Tracker, and — the colleague's app can turn on iframe-embedding
// protection on its own end at any time, which is exactly what happened
// once already — that api/check-embed.js (?target=sop) is consulted first
// and, when it reports the target isn't embeddable, the iframe is skipped
// in favor of a fallback message instead of silently showing a blank/
// broken frame.
// Also: leaving the SOP view entirely (Reports, Internal Data, Main
// Dashboard) while the Portal sub-tab was open must hide it too —
// setView() used to only toggle #sopView, so #sopPortalView stayed
// visible and overlapped whatever view came next.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    // The real colleague site is never actually requested in this test —
    // routed to a harmless stub so the test has no live network dependency
    // and can't be affected by that other app being down, slow, or changed.
    await page.route('**/lava-insurance-sop-portal.vercel.app/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>stub</body></html>' }));
    // Deterministic "yes, embeddable" for the main flow below — this test
    // harness has no real /api/* functions running, so without this route
    // the embeddability check would 404 and only pass via its fail-open
    // fallback, which isn't what this test is meant to be checking.
    await page.route('**/api/check-embed*', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ embeddable: true }) }));

    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });

    // Sub-nav is hidden outside the SOP view.
    const hiddenOnDashboard = await page.evaluate(() => document.getElementById('sopSubnav').style.display);
    assert(hiddenOnDashboard === 'none', 'Expected #sopSubnav to stay hidden while not in the SOP view, got display: ' + hiddenOnDashboard);

    // Enter SOP — defaults to Tracker, iframe not yet loaded.
    await page.evaluate(() => { const vs = document.getElementById('viewSelect'); vs.value = 'sop'; setView('sop'); });
    await page.waitForTimeout(200);
    let state = await page.evaluate(() => ({
      subnavVisible: document.getElementById('sopSubnav').style.display !== 'none',
      trackerVisible: document.getElementById('sopView').style.display !== 'none',
      portalVisible: document.getElementById('sopPortalView').style.display !== 'none',
      frameSrc: document.getElementById('sopPortalFrame').getAttribute('src'),
      activeSub: sopSubView,
    }));
    assert(state.subnavVisible, 'Expected #sopSubnav to be visible once in the SOP view');
    assert(state.trackerVisible && !state.portalVisible, 'Expected the SOP Tracker to be showing by default, not the Portal');
    assert(state.activeSub === 'tracker', 'Expected sopSubView to default to "tracker", got: ' + state.activeSub);
    assert(!state.frameSrc, 'Expected the portal iframe to have no src yet — it should only load once the Portal tab is actually opened, got: ' + state.frameSrc);

    // Click "SOP Portal": Tracker hides, portal shows, iframe now points at
    // the colleague's app. Setting the iframe src now waits on the
    // embeddability check (an async fetch), so poll for it instead of a
    // fixed sleep.
    await page.click('#sopSubnav [data-sopsub="portal"]');
    await page.waitForFunction(() => !!document.getElementById('sopPortalFrame').getAttribute('src'), { timeout: 5000 });
    state = await page.evaluate(() => ({
      trackerVisible: document.getElementById('sopView').style.display !== 'none',
      portalVisible: document.getElementById('sopPortalView').style.display !== 'none',
      frameSrc: document.getElementById('sopPortalFrame').getAttribute('src'),
      openTabHref: document.getElementById('sopPortalOpenTab').getAttribute('href'),
      activeButtonText: document.querySelector('#sopSubnav button.active span').textContent,
    }));
    assert(!state.trackerVisible && state.portalVisible, 'Expected clicking "SOP Portal" to hide the Tracker and show the Portal');
    assert(state.frameSrc === 'https://lava-insurance-sop-portal.vercel.app/', 'Expected the iframe src to point at the colleague\'s portal, got: ' + state.frameSrc);
    assert(state.openTabHref === 'https://lava-insurance-sop-portal.vercel.app/', 'Expected the "Open in a new tab" link to point at the same portal URL, got: ' + state.openTabHref);
    assert(state.activeButtonText === 'SOP Portal', 'Expected the "SOP Portal" sub-nav button to carry the active state, got: ' + state.activeButtonText);

    // Switch back to Tracker: portal hides again, no reload of the iframe.
    await page.click('#sopSubnav [data-sopsub="tracker"]');
    await page.waitForTimeout(200);
    state = await page.evaluate(() => ({
      trackerVisible: document.getElementById('sopView').style.display !== 'none',
      portalVisible: document.getElementById('sopPortalView').style.display !== 'none',
    }));
    assert(state.trackerVisible && !state.portalVisible, 'Expected switching back to "SOP Tracker" to hide the Portal and show the Tracker again');

    // A live refresh while on the Portal tab must not silently switch back
    // to the Tracker (the exact bug this session already fixed for Reports).
    await page.click('#sopSubnav [data-sopsub="portal"]');
    await page.waitForTimeout(200);
    await page.evaluate(() => { refreshUI(); });
    await page.waitForTimeout(200);
    const afterRefresh = await page.evaluate(() => ({
      trackerVisible: document.getElementById('sopView').style.display !== 'none',
      portalVisible: document.getElementById('sopPortalView').style.display !== 'none',
    }));
    assert(!afterRefresh.trackerVisible && afterRefresh.portalVisible, 'Expected refreshUI() to leave the Portal tab showing instead of silently switching back to the Tracker');

    // Leaving the SOP view entirely while the Portal sub-tab is open must
    // hide the iframe view, not leave it stuck on screen (the actual bug
    // reported: it stayed visible on top of other views/Reports/Dashboard).
    // (Internal Data used to be the "other view" here; it moved to the
    // Fulfillment Team portal, so Team Lead Performance stands in.)
    await page.evaluate(() => { const vs = document.getElementById('viewSelect'); vs.value = 'team-lead'; setView('team-lead'); });
    await page.waitForTimeout(200);
    let awayState = await page.evaluate(() => ({
      portalVisible: document.getElementById('sopPortalView').style.display !== 'none',
      otherVisible: document.getElementById('teamLeadView').style.display !== 'none',
    }));
    assert(!awayState.portalVisible, 'Expected #sopPortalView to be hidden after switching to Team Lead Performance, got display visible: ' + awayState.portalVisible);
    assert(awayState.otherVisible, 'Expected Team Lead Performance to actually be showing');

    // Same check switching straight to the Main Dashboard.
    await page.evaluate(() => { const vs = document.getElementById('viewSelect'); vs.value = 'sop'; setView('sop'); });
    await page.waitForTimeout(150);
    await page.click('#sopSubnav [data-sopsub="portal"]');
    await page.waitForFunction(() => !!document.getElementById('sopPortalFrame').getAttribute('src'), { timeout: 5000 });
    await page.evaluate(() => { const vs = document.getElementById('viewSelect'); vs.value = 'dashboard'; setView('dashboard'); });
    await page.waitForTimeout(200);
    awayState = await page.evaluate(() => document.getElementById('sopPortalView').style.display !== 'none');
    assert(!awayState, 'Expected #sopPortalView to be hidden after switching to the Main Dashboard, got display visible: ' + awayState);

    // If the colleague's app is blocking embedding (X-Frame-Options/CSP —
    // exactly what happened once already), the fallback message shows
    // instead of a blank/broken iframe, and the iframe is never even given
    // a src. _sopPortalChecked only checks once per page load, so this
    // needs a fresh navigation to re-trigger it.
    await page.unroute('**/api/check-embed*');
    await page.route('**/api/check-embed*', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ embeddable: false }) }));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });
    await page.evaluate(() => { const vs = document.getElementById('viewSelect'); vs.value = 'sop'; setView('sop'); });
    await page.waitForTimeout(200);
    await page.click('#sopSubnav [data-sopsub="portal"]');
    await page.waitForFunction(() => document.getElementById('sopPortalBlocked').style.display !== 'none', { timeout: 5000 });
    const blockedState = await page.evaluate(() => ({
      frameVisible: document.getElementById('sopPortalFrame').style.display !== 'none',
      frameSrc: document.getElementById('sopPortalFrame').getAttribute('src'),
      blockedVisible: document.getElementById('sopPortalBlocked').style.display !== 'none',
    }));
    assert(!blockedState.frameVisible, 'Expected the iframe to stay hidden when the target reports it is not embeddable, got display visible: ' + blockedState.frameVisible);
    assert(!blockedState.frameSrc, 'Expected the iframe to never be given a src when not embeddable, got: ' + blockedState.frameSrc);
    assert(blockedState.blockedVisible, 'Expected the "can\'t be embedded" fallback message to show instead');
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
