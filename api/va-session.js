/* Combined signup + login + session-verification endpoint for the VA
   Dashboard portal (VADashboard.html) — one file covering all three
   actions, same function-conservation pattern as teamlead-session.js /
   google-login.js / training-login.js: Vercel's Hobby plan caps this
   project at 12 serverless functions per deployment, so a VA's whole
   auth lifecycle lives in one file instead of three.

   POST body `{ action: 'signup', credential }`: verifies a fresh Google
   ID token, then checks the e-mail against agency_vas (the main
   dashboard's own Virtual Assistants records) before doing anything
   else — only an e-mail that's actually on file as a tracked VA can
   request access; anyone else gets told to contact the LAVA team instead
   (see isKnownVaEmail()). Once that passes, inserts a 'pending' row into
   va_accounts for that email if one doesn't already exist, and emails
   andy@lavaautomation.com so the signup doesn't go unnoticed — mirrors
   request-access.js's "pending, needs a human to approve" flow, but for
   VAs rather than LAVA Automation staff, and reviewed from its own panel
   rather than Internal Data.
   POST body `{ action: 'login', credential }` (also the default when no
   action is given): verifies a fresh Google ID token, then checks
   va_accounts for that email's current status before minting a session
   token — same shape as google-login.js, just checking va_accounts
   instead of Internal Data's Security Level.
   POST body `{ action: 'verify', token }`: re-checks a previously minted
   token (signature + still currently 'approved') — called on every
   VADashboard.html load, so a later Deny takes effect immediately rather
   than only at next sign-in. */
const { mintVaToken, verifyVaToken } = require('./_session');
const { sendMail } = require('./_mail');

const SUPABASE_URL = 'https://esjxzcmfxtestkettdyp.supabase.co';
const ANDY_EMAIL = 'andy@lavaautomation.com';
// Same OAuth client already used for every other Google-gated portal here.
const GOOGLE_CLIENT_ID = '19332665965-4la6j8r45uvdrnitglc6bodr3bo7fcnc.apps.googleusercontent.com';

function escHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function verifyGoogleCredential(credential) {
  const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
  if (!r.ok) return null;
  const info = await r.json();
  if (info.aud !== GOOGLE_CLIENT_ID) return null;
  if (info.email_verified !== 'true' && info.email_verified !== true) return null;
  return { email: String(info.email || '').trim().toLowerCase(), name: String(info.name || '').trim() };
}

async function findVaAccount(serviceKey, email) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_accounts?email=ilike.${encodeURIComponent(email)}&select=*`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return [];
  return r.json();
}

// Signup is only open to VAs the main dashboard already tracks (the
// agency_vas table, one row per VA under an agency in Agency
// Accountability) — otherwise anyone with a Google account could request
// access. Checked by e-mail only, same ilike match style as findVaAccount.
async function isKnownVaEmail(serviceKey, email) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/agency_vas?email=ilike.${encodeURIComponent(email)}&select=id&limit=1`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return false;
  const rows = await r.json();
  return Array.isArray(rows) && rows.length > 0;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const body = req.body || {};

  if (body.action === 'verify') {
    const email = await verifyVaToken(body.token);
    res.status(200).json({ ok: !!email, email: email || null });
    return;
  }

  const serviceKey = process.env.SUPABASE_SERVICE_KEY;
  if (!serviceKey) { res.status(500).json({ error: 'Server is not configured yet.' }); return; }
  if (!process.env.SESSION_SECRET) { res.status(500).json({ error: 'SESSION_SECRET is not configured yet on the server.' }); return; }

  const credential = body.credential;
  if (!credential) { res.status(400).json({ ok: false, error: 'Missing Google credential.' }); return; }

  let identity;
  try {
    identity = await verifyGoogleCredential(credential);
  } catch (e) {
    console.error('VA google credential verification failed', e);
    res.status(500).json({ ok: false, error: 'Could not verify sign-in right now.' });
    return;
  }
  if (!identity) { res.status(200).json({ ok: false, error: 'Could not verify this Google sign-in.' }); return; }
  const { email, name } = identity;

  if (body.action === 'signup') {
    try {
      const knownVa = await isKnownVaEmail(serviceKey, email);
      if (!knownVa) {
        res.status(200).json({ ok: false, notFound: true, error: 'This e-mail isn’t on file as one of LAVA Automation’s Virtual Assistants. Please reach out to the LAVA team for assistance.' });
        return;
      }
      const existing = await findVaAccount(serviceKey, email);
      if (existing.length) {
        const status = existing[0].status;
        if (status === 'approved') { res.status(200).json({ ok: false, alreadyApproved: true, error: 'You already have an approved account — just sign in instead.' }); return; }
        if (status === 'denied') { res.status(200).json({ ok: false, error: 'Your previous request was denied. Contact your admin if you believe this is a mistake.' }); return; }
        res.status(200).json({ ok: false, pending: true, error: 'You already have a pending request — an admin will review it soon.' });
        return;
      }
      const id = require('crypto').randomUUID();
      const r = await fetch(`${SUPABASE_URL}/rest/v1/va_accounts`, {
        method: 'POST',
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation'
        },
        body: JSON.stringify([{ id, name, email, status: 'pending' }])
      });
      const text = await r.text();
      const data = text ? JSON.parse(text) : null;
      if (!r.ok) {
        res.status(500).json({ ok: false, error: (data && (data.message || JSON.stringify(data))) || 'Could not submit your signup.' });
        return;
      }

      const emailBody = '<div style="font-family:Arial,sans-serif;font-size:14px;color:#222">'
        + '<p>A VA signed up for VA Dashboard access.</p>'
        + '<p style="margin:6px 0"><b>Name:</b> ' + escHtml(name) + '<br>'
        + '<b>Email:</b> ' + escHtml(email) + '</p>'
        + '<p>Review and accept or deny this request from Internal Data &gt; VA Accounts in the app.</p>'
        + '<p style="color:#888;font-size:12px">Sent automatically from the LAVA Automation Tracker Console.</p></div>';
      await sendMail(ANDY_EMAIL, 'New VA Dashboard signup: ' + name, emailBody);

      res.status(200).json({ ok: true, pending: true });
    } catch (e) {
      console.error('VA signup failed', e);
      res.status(500).json({ ok: false, error: 'Could not submit your signup right now.' });
    }
    return;
  }

  // Default / explicit action: 'login'.
  try {
    const existing = await findVaAccount(serviceKey, email);
    if (!existing.length) { res.status(200).json({ ok: false, notSignedUp: true, error: 'No account found for this Google account — please sign up first.' }); return; }
    const status = existing[0].status;
    if (status === 'pending') { res.status(200).json({ ok: false, pending: true, error: 'Your account is still pending admin approval.' }); return; }
    if (status === 'denied') { res.status(200).json({ ok: false, error: 'Your signup request was denied. Contact your admin if you believe this is a mistake.' }); return; }
    res.status(200).json({ ok: true, email, name: existing[0].name || name, token: mintVaToken(email) });
  } catch (e) {
    console.error('VA login failed', e);
    res.status(500).json({ ok: false, error: 'Could not sign you in right now.' });
  }
};
