/* Server-side gate for every INSERT/UPDATE/DELETE/UPSERT the main
   dashboard (index.html) makes. Reads never touch this file — the app
   still reads straight from Supabase with the public anon key, because
   that's what the live cross-device sync (Realtime subscriptions) needs
   and closing it would break that feature. This endpoint only covers
   WRITES: it requires the same Google-sign-in session token
   google-login.js already issues, re-checked here (signature + still on
   the allowlist) before touching the database with the private
   service-role key. Only this endpoint (and the Supabase SQL editor) can
   write to these tables — the public anon key cannot. */
const { verifyToken } = require('./_session');

const SUPABASE_URL = 'https://esjxzcmfxtestkettdyp.supabase.co';

// Only the account-directors role ever writes to these tables —
// team-leaders/training-* immediately redirect to their own separate pages
// and never call this endpoint, so their credential is deliberately not
// accepted here even if someone tried to replay it.
const WRITER_ROLE = 'account-directors';

// Every table this endpoint is allowed to touch — an allowlist, not a
// passthrough, so a valid credential still can't be used to write to some
// unrelated table.
const ALLOWED_TABLES = new Set([
  'client_check_ins', 'agency_accountability', 'agency_vas', 'client_notes',
  'scorecards', 'activity_log', 'sops', 'agency_carriers', 'agency_health_snapshots',
  'useful_links', 'internal_team_members', 'access_requests', 'va_accounts'
]);

// Postgres functions this endpoint may invoke via PostgREST's /rpc/ route —
// an allowlist, same reasoning as ALLOWED_TABLES: a valid credential still
// can't be used to call some arbitrary function. Add to this only for a
// function that's been reviewed and created in Supabase's SQL editor.
const ALLOWED_RPC = new Set(['merge_agencies']);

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

  const body = req.body || {};
  const { role, credentialHash, table, op, payload, match, matchNot, onConflict, fn, args } = body;

  if (role !== WRITER_ROLE) { res.status(403).json({ error: 'This role cannot write.' }); return; }
  if (op === 'rpc') {
    if (!ALLOWED_RPC.has(fn)) { res.status(400).json({ error: 'Unknown function.' }); return; }
  } else {
    if (!ALLOWED_TABLES.has(table)) { res.status(400).json({ error: 'Unknown table.' }); return; }
    if (!['insert', 'update', 'delete', 'upsert'].includes(op)) { res.status(400).json({ error: 'Unknown operation.' }); return; }
  }

  // A VA tagged Terminated/Resigned/AWOL always loses their profile photo
  // too — enforced here, not in index.html's own retention-dropdown
  // handler, so the invariant holds no matter which UI code path sets
  // retention (the photo column is shared as-is with VADashboard.html's
  // own profile display, per findVaProfile() in api/va-session.js, so
  // clearing it here clears it everywhere at once — there's only the one
  // column, not a separate copy per app).
  const INACTIVE_RETENTION = new Set(['Terminated', 'Resigned', 'AWOL']);
  if (table === 'agency_vas' && (op === 'update' || op === 'upsert') && payload && !Array.isArray(payload) && INACTIVE_RETENTION.has(payload.retention)) {
    payload.photoUrl = '';
  }
  // Same invariant for Internal Data's own Status field — note the
  // different (snake_case) column name, since internal_team_members is a
  // separate table from agency_vas with its own naming convention.
  // internalMemberCloudSync() in index.html only ever upserts this table
  // (never a plain 'update'), so that's the only op checked here.
  if (table === 'internal_team_members' && op === 'upsert' && payload && !Array.isArray(payload) && payload.status === 'inactive') {
    payload.photo_url = '';
  }

  const email = await verifyToken(credentialHash);
  if (!email) { res.status(403).json({ error: 'Invalid credential.' }); return; }

  try {
    const headers = {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation'
    };
    let url = `${SUPABASE_URL}/rest/v1/${table}`;
    let method = 'POST';
    let body2 = payload;

    if (op === 'rpc') {
      url = `${SUPABASE_URL}/rest/v1/rpc/${fn}`;
      method = 'POST';
      body2 = args || {};
    } else if (op === 'insert') {
      method = 'POST';
    } else if (op === 'upsert') {
      method = 'POST';
      headers.Prefer = 'return=representation,resolution=merge-duplicates';
      if (onConflict) url += `?on_conflict=${encodeURIComponent(onConflict)}`;
    } else if (op === 'update') {
      if (!match || !match.col) { res.status(400).json({ error: 'update requires a match condition.' }); return; }
      method = 'PATCH';
      url += `?${encodeURIComponent(match.col)}=eq.${encodeURIComponent(match.val)}`;
    } else if (op === 'delete') {
      method = 'DELETE';
      body2 = undefined;
      if (match && match.col) {
        url += `?${encodeURIComponent(match.col)}=eq.${encodeURIComponent(match.val)}`;
      } else if (matchNot && matchNot.col) {
        url += `?${encodeURIComponent(matchNot.col)}=not.${matchNot.op}.${encodeURIComponent(matchNot.val)}`;
      } else {
        res.status(400).json({ error: 'delete requires a match condition.' });
        return;
      }
    }

    const r = await fetch(url, { method, headers, body: body2 !== undefined ? JSON.stringify(body2) : undefined });
    const text = await r.text();
    const data = text ? JSON.parse(text) : null;
    if (!r.ok) { res.status(200).json({ data: null, error: data || `HTTP ${r.status}` }); return; }
    res.status(200).json({ data, error: null });
  } catch (e) {
    console.error('write proxy failed', e);
    res.status(500).json({ data: null, error: 'Could not reach the database right now.' });
  }
};
