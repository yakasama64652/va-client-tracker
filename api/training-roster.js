/* Read-only proxy for the small set of index.html-owned tables
   TrainingDept.html cross-references: agency_accountability/agency_vas
   (the Agency/VA-on-record pickers, the "Terminated" badge, Team Leader
   auto-fill), sops (the shared SOP tracker, keyed by va_id), and
   internal_team_members (just enough columns to derive the Team Leader
   filter options directly from Internal Data — see idxTeamLeaderNames()
   in TrainingDept.html — instead of only from names already assigned to
   an agency). These all now require an RLS-authenticated read (see the
   account-director portal's Supabase lockdown) — the plain anon key
   TrainingDept.html otherwise reads its OWN tables with can no longer see
   them, since it never establishes a real Supabase Auth session (its
   Google sign-in only mints this app's own HMAC session token, handled
   entirely server-side — see training-login.js/_session.js).

   Gated the same way training-write.js already gates every WRITE from
   this app: a Google-verified Training Manager/Team session token,
   re-checked here against that role's allowlist, before reaching the
   data with the private service-role key. Unlike training-write.js this
   never touches the database beyond a SELECT — nothing here can write. */
const { verifyTrainingToken } = require('./_session');

const SUPABASE_URL = 'https://esjxzcmfxtestkettdyp.supabase.co';

// Exactly the tables/columns this endpoint may read — a fixed allowlist,
// not a passthrough, so a valid training session still can't be used to
// pull some unrelated table. internal_team_members is deliberately
// limited to name/team/designation — no email/security-level/etc. leaks
// through this read-only roster proxy.
const TABLE_SELECT = {
  agency_accountability: 'id,agency,teamLeader,poc',
  agency_vas: 'id,name,agency_id,email,startDate,checkinStatus,typeOfVa,retention,photoUrl',
  sops: '*',
  internal_team_members: 'name,team,designation'
};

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

  const { credentialHash, tables } = req.body || {};
  const identity = await verifyTrainingToken(credentialHash);
  if (!identity) { res.status(403).json({ error: 'Invalid or expired training session — please sign in again from the main portal.' }); return; }

  const requested = Array.isArray(tables) ? tables.filter(t => Object.prototype.hasOwnProperty.call(TABLE_SELECT, t)) : [];
  if (!requested.length) { res.status(400).json({ error: 'No known table requested.' }); return; }

  try {
    const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
    const entries = await Promise.all(requested.map(async (table) => {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/${table}?select=${encodeURIComponent(TABLE_SELECT[table])}`, { headers });
      const data = await r.json().catch(() => null);
      if (!r.ok) throw new Error((data && data.message) || `HTTP ${r.status} reading ${table}`);
      return [table, data || []];
    }));
    res.status(200).json({ ok: true, data: Object.fromEntries(entries) });
  } catch (e) {
    console.error('training roster read proxy failed', e);
    res.status(500).json({ ok: false, error: 'Could not reach the database right now.' });
  }
};
