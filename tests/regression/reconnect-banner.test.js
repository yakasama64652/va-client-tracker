// Regression test for the "Reconnect" banner — a real bug: the app's own
// login (AUTH_FLAG, a custom HMAC token) and the separate Supabase Auth
// session (signInWithIdToken, required for RLS to let reads through) can
// get out of sync — e.g. signInWithIdToken failed once on a flaky mobile
// connection. Once AUTH_FLAG exists, authInit() never re-shows the Google
// sign-in screen on that device, so there was previously no way to ever
// retry — the person stayed "logged in" with every read silently coming
// back empty, forever, with no visible explanation. Verifies:
// ensureSupabaseAuthSession() detects a missing/mismatched Supabase
// session and shows a persistent banner (not a toast — too easy to
// miss), the banner stays fully hidden (not just visually blank — the
// [hidden] CSS bug this test would have caught) when the session is
// healthy, and a successful reconnect hides it again and re-triggers a
// data reload.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });

    // Healthy case: getSession() resolves to a session whose email matches
    // myEmail — banner must be hidden, and NOT intercepting clicks (the
    // actual bug: a plain `display:flex` rule beat the [hidden] attribute).
    const healthyResult = await page.evaluate(async () => {
      myEmail = 'andy@lavaautomation.com';
      const fakeSupa = { auth: { getSession: async () => ({ data: { session: { user: { email: 'andy@lavaautomation.com' } } } }) } };
      const ok = await ensureSupabaseAuthSession(fakeSupa);
      const banner = document.getElementById('reconnectBanner');
      return { ok, hidden: banner.hidden, display: getComputedStyle(banner).display };
    });
    assert(healthyResult.ok === true, 'Expected a matching session to be reported healthy');
    assert(healthyResult.hidden === true, 'Expected the banner to be hidden when the session is healthy');
    assert(healthyResult.display === 'none', 'Expected the banner to actually be display:none when hidden (the real bug: a CSS rule overrode [hidden])');

    // Broken case: getSession() resolves to NO session at all (the actual
    // failure mode — signInWithIdToken never succeeded on this device).
    const brokenResult = await page.evaluate(async () => {
      myEmail = 'andy@lavaautomation.com';
      const fakeSupa = { auth: { getSession: async () => ({ data: { session: null } }) } };
      const ok = await ensureSupabaseAuthSession(fakeSupa);
      const banner = document.getElementById('reconnectBanner');
      return { ok, hidden: banner.hidden, display: getComputedStyle(banner).display };
    });
    assert(brokenResult.ok === false, 'Expected a missing session to be reported unhealthy');
    assert(brokenResult.hidden === false, 'Expected the banner to be shown when there is no session');
    assert(brokenResult.display !== 'none', 'Expected the banner to actually be visible (display !== none) once shown');

    // Mismatched case: a session exists, but for a DIFFERENT email than
    // who's supposedly signed in — also unhealthy.
    const mismatchResult = await page.evaluate(async () => {
      myEmail = 'andy@lavaautomation.com';
      const fakeSupa = { auth: { getSession: async () => ({ data: { session: { user: { email: 'someone-else@lavaautomation.com' } } } }) } };
      return await ensureSupabaseAuthSession(fakeSupa);
    });
    assert(mismatchResult === false, 'Expected a session for a different email to be reported unhealthy');

    // A successful reconnect (onReconnectCredential) hides the banner
    // again and re-triggers a data reload — simulate the Google credential
    // callback directly (can't drive real Google Sign-In in a test).
    await page.evaluate(() => { showReconnectBanner(); });
    await page.waitForTimeout(50);
    let stillShown = await page.evaluate(() => !document.getElementById('reconnectBanner').hidden);
    assert(stillShown, 'Setup: expected the banner to be showing before simulating a successful reconnect');
    let reloadCalled = false;
    await page.evaluate(() => { window.__reloadAllOrig = reloadAll; reloadAll = async (...args) => { window.__reloadCalled = true; }; });
    await page.evaluate(() => {
      // onReconnectCredential now re-verifies via ensureSupabaseAuthSession()
      // after signInWithIdToken succeeds, rather than trusting "didn't throw"
      // alone (see the actual bug this caught: a successful-looking sign-in
      // that still left the session not matching) — so the fake client needs
      // a getSession() that reports the now-matching session too.
      ensureSupa = () => ({ auth: {
        signInWithIdToken: async () => ({ error: null }),
        getSession: async () => ({ data: { session: { user: { email: myEmail } } } })
      } });
    });
    await page.evaluate(() => onReconnectCredential({ credential: 'fake' }));
    await page.waitForTimeout(100);
    const afterReconnect = await page.evaluate(() => ({ hidden: document.getElementById('reconnectBanner').hidden, reloadCalled: !!window.__reloadCalled }));
    assert(afterReconnect.hidden === true, 'Expected a successful reconnect to hide the banner again');
    assert(afterReconnect.reloadCalled === true, 'Expected a successful reconnect to re-trigger a data reload');

    // The actual bug this test would have caught: signInWithIdToken not
    // throwing is NOT proof the session actually matches afterward — if
    // it still doesn't, the banner must stay up (with a diagnostic),
    // never optimistically hide just because the call didn't error.
    await page.evaluate(() => { window.__reloadCalled = false; showReconnectBanner(); });
    await page.evaluate(() => {
      ensureSupa = () => ({ auth: {
        signInWithIdToken: async () => ({ error: null }), // "succeeds"...
        getSession: async () => ({ data: { session: { user: { email: 'still-wrong@lavaautomation.com' } } } }) // ...but this is what's actually there
      } });
    });
    await page.evaluate(() => onReconnectCredential({ credential: 'fake' }));
    await page.waitForTimeout(100);
    const afterFalseSuccess = await page.evaluate(() => ({
      hidden: document.getElementById('reconnectBanner').hidden,
      reloadCalled: !!window.__reloadCalled,
      diagnostic: document.getElementById('reconnectDiagnostic').textContent,
    }));
    assert(afterFalseSuccess.hidden === false, 'Expected the banner to STAY UP when signInWithIdToken "succeeds" but the session still does not match — this is the exact bug being fixed here');
    assert(!afterFalseSuccess.reloadCalled, 'Expected no data reload to fire when the reconnect did not actually fix anything');
    assert(afterFalseSuccess.diagnostic.length > 0, 'Expected a diagnostic message explaining what is still wrong, got: ' + JSON.stringify(afterFalseSuccess.diagnostic));
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
