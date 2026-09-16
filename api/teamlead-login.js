/* Verifies a Google "Sign In With Google" ID token for the Team Lead
   portal (TeamLead.html), replacing the single shared passcode it used
   to run on entirely (see login.js/app_access — that path had no
   per-person identity at all: every Team Lead was indistinguishable).
   Mirrors google-login.js/training-login.js step for step, but checks
   the verified email against Internal Data's Security Level for the
   'team-leaders' branch — there's no legacy allowlist to fall back to
   here, since none ever existed for this portal. */
const { mintTeamLeadToken, emailAllowedForBranch } = require('./_session');

// Same OAuth client already used for the other two Google-gated portals.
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
    if (!(await emailAllowedForBranch(email, 'team-leaders'))) {
      res.status(200).json({ ok: false, error: 'This Google account isn’t authorized for the Team Lead portal.' });
      return;
    }
    res.status(200).json({ ok: true, email, token: mintTeamLeadToken(email) });
  } catch (e) {
    console.error('team lead login verification failed', e);
    res.status(500).json({ ok: false, error: 'Could not verify sign-in right now.' });
  }
};
