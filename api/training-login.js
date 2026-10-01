/* Combined login + session-verification endpoint for the Training
   Department portals on index.html's login screen (Training department ->
   Training Manager / Training Team) — one file covering both actions, same
   reasoning (and pattern) as teamlead-session.js and google-login.js:
   Vercel's Hobby plan caps this project at 12 serverless functions per
   deployment, so this merges in what used to be the separate
   verify-training-session.js rather than adding yet another function.

   POST body `{ credential, role }` (the original shape, unchanged):
   verifies a fresh Google ID token — mirrors google-login.js's
   verification step for step — and mints a role-bound token so
   TrainingDept.html can re-verify it server-side too — a bare ?role=
   redirect on its own proves nothing. Access comes entirely from Internal
   Data's Security Level (the 'training' branch grants both roles at
   once) — `role` here only decides which view they land on, not whether
   they're let in.
   POST body `{ action: 'verify', token }`: re-checks a previously minted
   token (signature + still currently granted) — this is what
   TrainingDept.html calls on every load. */
const { mintTrainingToken, verifyTrainingToken, TRAINING_ROLES, emailAllowedForBranch } = require('./_session');

// Same OAuth client already used for the account-directors Google login.
const GOOGLE_CLIENT_ID = '19332665965-4la6j8r45uvdrnitglc6bodr3bo7fcnc.apps.googleusercontent.com';

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const body = req.body || {};

  if (body.action === 'verify') {
    const result = await verifyTrainingToken(body.token);
    res.status(200).json({ ok: !!result, email: result ? result.email : null, role: result ? result.role : null });
    return;
  }

  if (!process.env.SESSION_SECRET) {
    res.status(500).json({ error: 'SESSION_SECRET is not configured yet on the server.' });
    return;
  }
  const credential = body.credential;
  const role = body.role;
  if (!credential) { res.status(400).json({ ok: false, error: 'Missing Google credential.' }); return; }
  if (!TRAINING_ROLES.includes(role)) { res.status(400).json({ ok: false, error: 'Unknown training portal.' }); return; }

  try {
    const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
    if (!r.ok) { res.status(200).json({ ok: false, error: 'Could not verify this Google sign-in.' }); return; }
    const info = await r.json();

    if (info.aud !== GOOGLE_CLIENT_ID) { res.status(200).json({ ok: false, error: 'Could not verify this Google sign-in.' }); return; }
    if (info.email_verified !== 'true' && info.email_verified !== true) { res.status(200).json({ ok: false, error: 'That Google account’s email isn’t verified.' }); return; }

    const email = String(info.email || '').trim().toLowerCase();
    const allowed = await emailAllowedForBranch(email, 'training');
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
