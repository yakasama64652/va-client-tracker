/* Server-side gate for every INSERT/UPDATE/DELETE/UPSERT the main
   dashboard (index.html) makes. Reads never touch this file — the app
   still reads straight from Supabase with the public anon key, because
   that's what the live cross-device sync (Realtime subscriptions) needs
   and closing it would break that feature. This endpoint only covers
   WRITES: it requires the same passcode credential /api/login already
   verifies, checked again here with the private service-role key, before
   touching the database with that same private key. Once this is live,
   the public anon key can be denied INSERT/UPDATE/DELETE on these tables
   entirely in Supabase's RLS settings — only this endpoint (and the
   Supabase SQL editor) can still write to them. */
const crypto = require('crypto');

const SUPABASE_URL = 'https://esjxzcmfxtestkettdyp.supabase.co';

// Only the account-directors role ever writes to these tables —
// team-leaders/training-* immediately redirect to their own separate pages
// and never call this endpoint, so their credential is deliberately not
// accepted here even if someone tried to replay it. account-directors
// currently has two valid passcodes (two app_access rows) — either one's
// hash is accepted.
const WRITER_ROLE = { role: 'account-directors', dbIds: ['tracker', 'tracker-2'] };

// Every table this endpoint is allowed to touch — an allowlist, not a
// passthrough, so a valid credential still can't be used to write to some
// unrelated table.
const ALLOWED_TABLES = new Set([
  'client_check_ins', 'agency_accountability', 'agency_vas', 'client_notes',
  'scorecards', 'activity_log', 'sops', 'agency_carriers'
]);

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

async function verifyWriterCredential(serviceKey, credentialHash) {
  if (!credentialHash) return false;
  const idsParam = WRITER_ROLE.dbIds.map(encodeURIComponent).join(',');
  const r = await fetch(
    `${SUPABASE_URL}/rest/v1/app_access?select=passcode_hash&id=in.(${idsParam})`,
    { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
  );
  if (!r.ok) throw new Error(`Supabase app_access fetch failed (${r.status})`);
  const rows = await r.json();
  const expectedHashes = (rows || []).map(row => String(row.passcode_hash || '').trim().toLowerCase()).filter(Boolean);
  if (!expectedHashes.length) return false;
  return expectedHashes.includes(String(credentialHash).trim().toLowerCase());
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

  const body = req.body || {};
  const { role, credentialHash, table, op, payload, match, matchNot, onConflict } = body;

  if (role !== WRITER_ROLE.role) { res.status(403).json({ error: 'This role cannot write.' }); return; }
  if (!ALLOWED_TABLES.has(table)) { res.status(400).json({ error: 'Unknown table.' }); return; }
  if (!['insert', 'update', 'delete', 'upsert'].includes(op)) { res.status(400).json({ error: 'Unknown operation.' }); return; }

  try {
    const authorized = await verifyWriterCredential(serviceKey, credentialHash);
    if (!authorized) { res.status(403).json({ error: 'Invalid credential.' }); return; }

    const headers = {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation'
    };
    let url = `${SUPABASE_URL}/rest/v1/${table}`;
    let method = 'POST';
    let body2 = payload;

    if (op === 'insert') {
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
