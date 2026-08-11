/* Server-side passcode check for the shared team login (index.html's login
   overlay). Previously the browser fetched every role's passcode_hash
   straight from Supabase using the public anon key and compared client-side
   — meaning anyone who copied that key out of the page source could read
   every team's hash in one request and try to crack it offline, with no
   rate limit at all since they never had to touch the real login form.

   Now the browser only ever sends the passcode it wants to try; this
   function does the hashing and the comparison here, using the Supabase
   *service role* key (SUPABASE_SERVICE_KEY, a Vercel env var — never sent
   to any browser) which is the only credential allowed to read app_access
   once its RLS policy denies the anon key entirely. A wrong guess gets a
   generic failure with no hint of why, and no hash is ever handed back
   unless the guess was already correct. */
const crypto = require('crypto');

const SUPABASE_URL = 'https://esjxzcmfxtestkettdyp.supabase.co';

// A role can have more than one valid passcode (each its own app_access
// row/id) — account-directors currently has two: 'tracker' and 'tracker-2'.
// A submitted passcode is accepted if it matches ANY row listed here.
const ROLE_TO_DB_IDS = {
  'account-directors': ['tracker', 'tracker-2'],
  'training-manager': ['training-manager'],
  'training-team': ['training-team'],
  'team-leaders': ['team-leaders']
};

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const serviceKey = process.env.SUPABASE_SERVICE_KEY;
  if (!serviceKey) {
    res.status(500).json({ error: 'SUPABASE_SERVICE_KEY is not configured yet on the server.' });
    return;
  }
  const role = req.body && req.body.role;
  const passcode = req.body && req.body.passcode;
  const dbIds = ROLE_TO_DB_IDS[role];
  if (!dbIds || !passcode) {
    res.status(400).json({ ok: false, error: 'Missing role or passcode.' });
    return;
  }

  try {
    const idsParam = dbIds.map(encodeURIComponent).join(',');
    const r = await fetch(
      `${SUPABASE_URL}/rest/v1/app_access?select=passcode_hash&id=in.(${idsParam})`,
      { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
    );
    if (!r.ok) throw new Error(`Supabase app_access fetch failed (${r.status})`);
    const rows = await r.json();
    const expectedHashes = (rows || []).map(row => String(row.passcode_hash || '').trim().toLowerCase()).filter(Boolean);
    if (!expectedHashes.length) { res.status(200).json({ ok: false }); return; }

    const submittedHash = sha256(passcode);
    if (!expectedHashes.includes(submittedHash.trim().toLowerCase())) {
      res.status(200).json({ ok: false });
      return;
    }
    // Correct guess: hand back the same hash the app already stores in
    // localStorage as its "signed in" flag, so index.html/TeamLead.html/
    // TrainingDept.html need no changes to how they remember a session.
    res.status(200).json({ ok: true, hash: submittedHash });
  } catch (e) {
    console.error('login check failed', e);
    res.status(500).json({ ok: false, error: 'Could not verify the passcode right now.' });
  }
};
