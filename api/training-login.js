/* Verifies a Google "Sign In With Google" ID token for the Training
   Department portals on index.html's login screen (Training department ->
   Training Manager / Training Team). Mirrors google-login.js's
   verification step for step, but checks the verified email against
   whichever role-specific allowlist was requested (see
   TRAINING_ROLE_EMAILS in _session.js) instead of the account-directors
   list, and mints a role-bound token so TrainingDept.html can re-verify
   it server-side too — a bare ?role= redirect on its own proves nothing.
   Access itself now comes from Internal Data's Security Level (the
   'training' branch grants both roles at once), falling back to the
   legacy per-role Sets — `role` here only decides which view they land
   on, not whether they're let in. */
const { mintTrainingToken, TRAINING_ROLE_EMAILS, emailAllowedForBranch } = require('./_session');

// Same OAuth client already used for the account-directors Google login.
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
  const role = req.body && req.body.role;
  if (!credential) { res.status(400).json({ ok: false, error: 'Missing Google credential.' }); return; }
  const allowedSet = TRAINING_ROLE_EMAILS[role];
  if (!allowedSet) { res.status(400).json({ ok: false, error: 'Unknown training portal.' }); return; }

  try {
    const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
    if (!r.ok) { res.status(200).json({ ok: false, error: 'Could not verify this Google sign-in.' }); return; }
    const info = await r.json();

    if (info.aud !== GOOGLE_CLIENT_ID) { res.status(200).json({ ok: false, error: 'Could not verify this Google sign-in.' }); return; }
    if (info.email_verified !== 'true' && info.email_verified !== true) { res.status(200).json({ ok: false, error: 'That Google account’s email isn’t verified.' }); return; }

    const email = String(info.email || '').trim().toLowerCase();
    const allowed = allowedSet.has(email) || await emailAllowedForBranch(email, 'training');
    if (!allowed) {
      res.status(200).json({ ok: false, error: 'This Google account isn’t authorized for this portal.' });
      return;
    }
    res.status(200).json({ ok: true, email, token: mintTrainingToken(email, role) });
  } catch (e) {
    console.error('training google login verification failed', e);
    res.status(500).json({ ok: false, error: 'Could not verify sign-in right now.' });
  }
};
