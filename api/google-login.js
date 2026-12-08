/* Combined login + session-verification endpoint for the
   account-directors portal (index.html's login screen) — one file
   covering both actions, same reasoning (and the same pattern) as
   teamlead-session.js: Vercel's Hobby plan caps this project at 12
   serverless functions per deployment, and adding request-access.js
   pushed it to 13. Rather than add yet another function, this merges
   in what used to be the separate verify-session.js.

   Also doubles as the one-shot gate for index.html's PLACEHOLDER_BRANCHES
   (department branches with no real portal built yet, e.g. 'it', 'hr') —
   same reasoning, not a new function: every branch's login should check
   Internal Data's Security Level consistently, not just the three that
   happen to have a real destination.

   POST body `{ credential }` (no `action`/`branch` key — the original
   shape, unchanged so nothing else calling this needs to change):
   verifies a fresh Google ID token straight from Google — checks it's
   genuine and actually issued for THIS app (not some token from a
   different site the same person happens to be signed into), then
   checks the verified email against Internal Data's Security Level for
   the 'account-directors' branch before minting a session token.
   POST body `{ credential, branch }` where branch is 'phd': same Google
   token verification, checked against the 'phd' branch, and mints a
   dedicated phd token (see _session.js's mintPhdToken) — phd.html runs a
   real app (Victory Volcano) with its own data worth protecting, unlike
   the still-placeholder branches below.
   POST body `{ credential, branch }` where branch is one of
   PLACEHOLDER_BRANCHES's remaining keys (e.g. 'it', 'hr'): same Google
   token verification, checked against that branch instead — but no token
   is minted, since there's nothing further to protect beyond that
   branch's single static "coming soon" page.
   POST body `{ action: 'verify', token }`: re-checks a previously
   minted account-directors token (signature + still currently granted)
   — this is what index.html calls on every reload, so revoking access
   in Internal Data takes effect immediately rather than only at next
   sign-in. */
const { mintToken, verifyToken, mintPhdToken, mintFtToken, emailAllowedForBranch } = require('./_session');

// Same OAuth client already used for Gmail compose in index.html — a
// Google client ID can back both an access-token flow (send email) and an
// ID-token flow (prove identity) at once, no separate setup needed.
const GOOGLE_CLIENT_ID = '19332665965-4la6j8r45uvdrnitglc6bodr3bo7fcnc.apps.googleusercontent.com';

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const body = req.body || {};

  if (body.action === 'verify') {
    const email = await verifyToken(body.token);
    res.status(200).json({ ok: !!email, email: email || null });
    return;
  }

  if (!process.env.SESSION_SECRET) {
    res.status(500).json({ error: 'SESSION_SECRET is not configured yet on the server.' });
    return;
  }
  const credential = body.credential;
  if (!credential) { res.status(400).json({ ok: false, error: 'Missing Google credential.' }); return; }
  // Defaults to account-directors so the original `{ credential }` shape
  // (no branch key) keeps behaving exactly as before.
  const branch = typeof body.branch === 'string' && body.branch ? body.branch : 'account-directors';

  try {
    const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
    if (!r.ok) { res.status(200).json({ ok: false, error: 'Could not verify this Google sign-in.' }); return; }
    const info = await r.json();

    if (info.aud !== GOOGLE_CLIENT_ID) { res.status(200).json({ ok: false, error: 'Could not verify this Google sign-in.' }); return; }
    if (info.email_verified !== 'true' && info.email_verified !== true) { res.status(200).json({ ok: false, error: 'That Google account’s email isn’t verified.' }); return; }

    const email = String(info.email || '').trim().toLowerCase();
    const allowed = await emailAllowedForBranch(email, branch);
    if (!allowed) {
      res.status(200).json({ ok: false, error: 'This Google account isn’t authorized for this portal.' });
      return;
    }
    if (branch === 'account-directors') { res.status(200).json({ ok: true, email, token: mintToken(email) }); return; }
    if (branch === 'phd') { res.status(200).json({ ok: true, email, token: mintPhdToken(email) }); return; }
    // Fulfillment Team: a real portal (ft.html owns Internal Data), so it
    // gets its own session token like phd — see write.js's role:'ft'.
    if (branch === 'ft') { res.status(200).json({ ok: true, email, token: mintFtToken(email) }); return; }
    // Remaining placeholder branches land on a static "coming soon" page
    // with nothing further to protect, so no session token is minted for
    // them.
    res.status(200).json({ ok: true, email });
  } catch (e) {
    console.error('google login verification failed', e);
    res.status(500).json({ ok: false, error: 'Could not verify sign-in right now.' });
  }
};
