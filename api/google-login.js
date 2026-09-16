/* Verifies a Google "Sign In With Google" ID token for the
   account-directors portal (index.html's login screen). The browser gets
   this token straight from Google — this endpoint checks with Google that
   it's genuine and actually issued for THIS app (not some token from a
   different site the same person happens to be signed into), then checks
   the verified email against Internal Data's Security Level (falling
   back to the legacy ALLOWED_EMAILS Set — see _session.js) before
   minting a session token. */
const { mintToken, ALLOWED_EMAILS, emailAllowedForBranch } = require('./_session');

// Same OAuth client already used for Gmail compose in index.html — a
// Google client ID can back both an access-token flow (send email) and an
// ID-token flow (prove identity) at once, no separate setup needed.
const GOOGLE_CLIENT_ID = '19332665965-4la6j8r45uvdrnitglc6bodr3bo7fcnc.apps.googleusercontent.com';

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  if (!process.env.SESSION_SECRET) {
    res.status(500).json({ error: 'SESSION_SECRET is not configured yet on the server.' });
    return;
  }
  const credential = req.body && req.body.credential;
  if (!credential) { res.status(400).json({ ok: false, error: 'Missing Google credential.' }); return; }

  try {
    const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
    if (!r.ok) { res.status(200).json({ ok: false, error: 'Could not verify this Google sign-in.' }); return; }
    const info = await r.json();

    if (info.aud !== GOOGLE_CLIENT_ID) { res.status(200).json({ ok: false, error: 'Could not verify this Google sign-in.' }); return; }
    if (info.email_verified !== 'true' && info.email_verified !== true) { res.status(200).json({ ok: false, error: 'That Google account’s email isn’t verified.' }); return; }

    const email = String(info.email || '').trim().toLowerCase();
    const allowed = ALLOWED_EMAILS.has(email) || await emailAllowedForBranch(email, 'account-directors');
    if (!allowed) {
      res.status(200).json({ ok: false, error: 'This Google account isn’t authorized for this portal.' });
      return;
    }
    res.status(200).json({ ok: true, email, token: mintToken(email) });
  } catch (e) {
    console.error('google login verification failed', e);
    res.status(500).json({ ok: false, error: 'Could not verify sign-in right now.' });
  }
};
