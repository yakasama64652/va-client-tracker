// Regression test for the new SOP > "SOP Portal" sub-nav item, which
// embeds a colleague's separate app (own repo/Supabase/Vercel deployment,
// lava-insurance-sop-portal.vercel.app) inside an iframe. Verifies: the
// sub-nav only shows while appView==='sop', switching to Portal hides the
// SOP Tracker and shows the iframe pointed at the right URL, the iframe
// src is set lazily (not fetched until the tab is actually opened),
// switching back to Tracker hides the portal again, and — mirroring the
// bug fixed earlier for Reports sub-views — a live data refresh while on
// the Portal tab doesn't silently swap the view back to the Tracker.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    // The real colleague site is never actually requested in this test —
    // routed to a harmless stub so the test has no live network dependency
    // and can't be affected by that other app being down, slow, or changed.
    await page.route('**/lava-insurance-sop-portal.vercel.app/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>stub</body></html>' }));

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

    // Click "SOP Portal": Tracker hides, portal shows, iframe now points at the colleague's app.
    await page.click('#sopSubnav [data-sopsub="portal"]');
    await page.waitForTimeout(200);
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
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
