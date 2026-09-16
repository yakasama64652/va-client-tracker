/* Combined login + session-verification endpoint for the Team Lead
   portal — kept as ONE file covering both actions (rather than a
   separate teamlead-login.js + verify-teamlead-session.js, mirroring
   the other two portals' pairing) because Vercel's plan caps how many
   serverless functions this project can deploy at once, and this app
   was already sitting right at that limit.

   POST body `{ action: 'login', credential }`: verifies a fresh Google
   ID token and, if the email is currently granted the 'team-leaders'
   branch in Internal Data (Security Level — see _session.js), mints a
   session token.
   POST body `{ action: 'verify', token }`: re-checks a previously
   minted token (signature + still currently granted) — this is what
   TeamLead.html calls on every load, so revoking access in Internal
   Data takes effect immediately rather than only at next sign-in.

   Team Lead previously had no per-person identity at all — a single
   shared passcode everyone used identically — so unlike the other two
   portals there's no legacy allowlist to fall back to here. */
const { mintTeamLeadToken, verifyTeamLeadToken, emailAllowedForBranch } = require('./_session');

// Same OAuth client already used for the other two Google-gated portals.
const GOOGLE_CLIENT_ID = '19332665965-4la6j8r45uvdrnitglc6bodr3bo7fcnc.apps.googleusercontent.com';

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const body = req.body || {};

  if (body.action === 'verify') {
    const email = await verifyTeamLeadToken(body.token);
    res.status(200).json({ ok: !!email, email: email || null });
    return;
  }

  if (!process.env.SESSION_SECRET) {
    res.status(500).json({ error: 'SESSION_SECRET is not configured yet on the server.' });
    return;
  }
  const credential = body.credential;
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
