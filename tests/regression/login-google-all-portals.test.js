// Regression test: every portal on the login screen's #loginRole list
// signs in with Google. Picking any of them must show the "Sign in with
// your LAVA Automation Google account" block and hide the old Login
// button — including portals that went from a "coming soon" placeholder
// to a real portal (Fulfillment Team lost its Google button that way once).
// Training only shows it after a sub-role is chosen, since that decides
// which role signs in. Who actually gets in is still decided server-side
// by Internal Data's Security Level (api/google-login.js).
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    // Google's sign-in script refuses a localhost test origin (403); stub
    // it out so the test stays offline and only checks this app's own UI.
    await page.route('**/accounts.google.com/**', route => route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);
    const roles = await page.evaluate(() => [...document.querySelectorAll('#loginRole option')].map(o => o.value).filter(Boolean));
    assert(roles.length >= 13, 'Expected the full portal list, got: ' + roles.join(','));
    assert(roles.includes('ft'), 'Expected Fulfillment Team on the portal list');
    const visible = id => page.evaluate(i => getComputedStyle(document.getElementById(i)).display !== 'none', id);
    for (const r of roles) {
      await page.selectOption('#loginRole', r);
      await page.waitForTimeout(60);
      if (r === 'training') {
        assert(!(await visible('googleLoginWrap')), 'Training should wait for its sub-role before showing Google sign-in');
        await page.selectOption('#loginTrainingRole', 'training-team');
        await page.waitForTimeout(60);
      }
      assert(await visible('googleLoginWrap'), 'Expected Google sign-in for portal "' + r + '"');
      assert(!(await visible('unlockBtn')), 'Expected the old Login button to be hidden for portal "' + r + '"');
    }
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
