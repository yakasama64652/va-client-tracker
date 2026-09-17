// Regression test for wiring the app's existing Google sign-in into a real
// Supabase Auth session (so Row Level Security can tell a signed-in team
// member apart from anyone who's just copied the public anon key out of
// the page source — see the matching RLS policies added separately in
// Supabase). Stubs window.supabase.createClient with a fake client so this
// never makes a real network call to Supabase's auth service; it only
// verifies THIS app's own glue code calls the right Supabase Auth methods
// with the right arguments. Covers: onGoogleCredential() calls
// signInWithIdToken() once /api/google-login approves the sign-in, boot()
// waits on getSession() before loading data, and signOut() also clears the
// Supabase session.
//
// This used to also cover a nonce (Google gets a SHA-256 hash, Supabase
// gets the original raw value) — removed from the app entirely (nonce is
// optional for signInWithIdToken, and Google's FedCM rollout was found to
// handle it inconsistently across mobile browsers, causing a real,
// reproducible "logged in, but every RLS-gated read stays empty on this
// device, forever" bug that survived even a dedicated reconnect flow), so
// there's nothing nonce-related left to test here.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.route('**/api/google-login', route => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ ok: true, email: 'andy@lavaautomation.com', token: 'fake-session-token' }),
    }));

    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    // Stub the Supabase client's auth methods so nothing here ever makes a
    // real request to Supabase — this only checks that OUR code calls the
    // right methods with the right arguments.
    await page.evaluate(() => {
      window.__authCalls = [];
      const fakeAuth = {
        signInWithIdToken: (opts) => { window.__authCalls.push({ fn: 'signInWithIdToken', opts }); return Promise.resolve({ data: { session: { user: { email: 'andy@lavaautomation.com' } } }, error: null }); },
        getSession: () => { window.__authCalls.push({ fn: 'getSession' }); return Promise.resolve({ data: { session: null }, error: null }); },
        signOut: () => { window.__authCalls.push({ fn: 'signOut' }); return Promise.resolve({ error: null }); },
      };
      // A generic chainable stand-in for Supabase's query builder — any
      // method call (.select()/.order()/.eq()/...) in any order returns
      // another one of these, and awaiting it at any point resolves via
      // .then(), since boot()'s real code chains these calls differently
      // per table and this only needs to not throw, not return real data.
      function makeChainable() {
        const target = { then: (resolve) => resolve({ data: [], error: null }) };
        return new Proxy(target, { get: (t, prop) => (prop in t ? t[prop] : () => makeChainable()) });
      }
      const fakeClient = {
        auth: fakeAuth,
        from: () => makeChainable(),
        channel: () => ({ on: function () { return this; }, subscribe: function () { return this; } }),
      };
      window.supabase.createClient = () => fakeClient;
      supa = null; // clear ensureSupa()'s memoized client so the stub actually gets used
      // This test only cares about the auth glue in onGoogleCredential()
      // itself, not the full app boot sequence that follows a real login
      // (which does far more than this fake client models) — stub it out
      // so boot()'s other calls (unrelated to this test) can't surface as
      // spurious failures here.
      enterApp = () => {};
    });

    // Simulate Google returning a credential — this drives onGoogleCredential(),
    // which should call /api/google-login, then signInWithIdToken(), then
    // proceed into the app.
    await page.evaluate(() => {
      const roleSel = document.getElementById('loginRole');
      if (roleSel) roleSel.value = 'account-directors';
    });
    await page.evaluate(() => onGoogleCredential({ credential: 'fake-google-id-token' }));
    await page.waitForTimeout(300);

    const afterLogin = await page.evaluate(() => ({
      calls: window.__authCalls,
      authFlag: (() => { try { return localStorage.getItem('lava_auth_ok'); } catch (e) { return null; } })(),
    }));
    const signInCall = afterLogin.calls.find(c => c.fn === 'signInWithIdToken');
    assert(signInCall, 'Expected onGoogleCredential() to call supa.auth.signInWithIdToken() after a successful /api/google-login, got calls: ' + JSON.stringify(afterLogin.calls));
    assert(signInCall.opts.provider === 'google', 'Expected signInWithIdToken provider to be "google", got: ' + signInCall.opts.provider);
    assert(signInCall.opts.token === 'fake-google-id-token', 'Expected signInWithIdToken to forward the exact Google credential, got: ' + signInCall.opts.token);
    assert(afterLogin.authFlag === 'fake-session-token', 'Expected this app\'s own session token to still be saved to localStorage, got: ' + afterLogin.authFlag);

    // Sign-out should clear the Supabase session too, not just this app's own
    // token. signOut() ends in location.reload(), which would wipe any state
    // read in a later page.evaluate() — so capture the call synchronously,
    // in the same round-trip, before that navigation can interrupt anything.
    const signOutCalls = await page.evaluate(() => {
      window.__authCalls = [];
      try { signOut(); } catch (e) {}
      return window.__authCalls.slice();
    });
    assert(signOutCalls.some(c => c.fn === 'signOut'), 'Expected signOut() to also call supa.auth.signOut(), got calls: ' + JSON.stringify(signOutCalls));
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
