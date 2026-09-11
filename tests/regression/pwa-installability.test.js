// Regression test for the PWA setup (manifest.json, icons, sw.js) added
// so the app can be installed to a phone's home screen / packaged into
// an .apk via PWABuilder. The service worker is deliberately a no-op —
// it must never actually cache anything, since this app's whole value is
// live shared data and a caching service worker could serve stale
// agency/VA/scorecard records instead of the current one.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'load' });
    await page.waitForTimeout(1000);

    const manifestHref = await page.evaluate(() => document.querySelector('link[rel="manifest"]')?.getAttribute('href'));
    assert(manifestHref === '/manifest.json', `Expected a <link rel="manifest" href="/manifest.json">, got: ${manifestHref}`);

    const manifestRes = await page.request.get(`${BASE_URL}/manifest.json`);
    assert(manifestRes.ok(), `Expected /manifest.json to load, got status ${manifestRes.status()}`);
    const manifest = await manifestRes.json();
    assert(manifest.name && manifest.short_name, 'Manifest must have a name and short_name');
    assert(manifest.start_url, 'Manifest must have a start_url');
    assert(manifest.display === 'standalone', `Expected display:"standalone" for an app-like feel, got: ${manifest.display}`);
    assert(Array.isArray(manifest.icons) && manifest.icons.length >= 2, 'Manifest must list at least two icon sizes');
    const has192 = manifest.icons.some(i => i.sizes === '192x192');
    const has512 = manifest.icons.some(i => i.sizes === '512x512');
    assert(has192 && has512, `Manifest must include both a 192x192 and a 512x512 icon, got: ${JSON.stringify(manifest.icons)}`);

    for (const icon of manifest.icons) {
      const iconRes = await page.request.get(`${BASE_URL}${icon.src}`);
      assert(iconRes.ok(), `Expected manifest icon ${icon.src} to actually load, got status ${iconRes.status()}`);
    }

    const swRes = await page.request.get(`${BASE_URL}/sw.js`);
    assert(swRes.ok(), `Expected /sw.js to load, got status ${swRes.status()}`);

    const swState = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return 'unsupported';
      // Give the load-event-triggered registration a moment if it hasn't landed yet.
      for (let i = 0; i < 20; i++) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && reg.active) return 'active';
        await new Promise(r => setTimeout(r, 150));
      }
      return 'not-active';
    });
    assert(swState === 'active', `Expected the service worker to register and activate, got: ${swState}`);

    // The whole point of this service worker is to do nothing — confirm
    // it has no cache-serving logic that could return stale data.
    const swSource = await swRes.text();
    assert(!/caches\.(match|open|add)/.test(swSource), 'sw.js must not use the Cache API — this app must never serve stale data offline');
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
