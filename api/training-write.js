/* Server-side gate for every INSERT/UPDATE/DELETE/UPSERT TrainingDept.html
   makes. Reads never touch this file — the app still reads straight from
   Supabase with the public anon key, same as index.html, because that's
   what live cross-device sync needs. This endpoint only covers WRITES: it
   requires a Google-verified Training Manager/Team session token (minted
   by training-login.js, same one already used to gate opening the page in
   the first place) re-checked here — signature + still on that role's
   allowlist — before touching the database with the private service-role
   key. Only this endpoint (and the Supabase SQL editor) can write to these
   tables — the public anon key cannot.

   Unlike write.js (account-directors only), BOTH training-manager and
   training-team may write here — team members already add/edit their own
   trainees and VAs today, so restricting writes to managers only would be
   a real behavior change, not just a security tightening. Any request
   whose token verifies at all (regardless of which of the two roles) is
   accepted; verifyTrainingToken() already re-checks the email against the
   correct role-specific allowlist as part of verifying the token, so
   there's nothing else to additionally check here. */
const { verifyTrainingToken } = require('./_session');

const SUPABASE_URL = 'https://esjxzcmfxtestkettdyp.supabase.co';

// Every table this endpoint is allowed to touch — an allowlist, not a
// passthrough, so a valid credential still can't be used to write to some
// unrelated table.
const ALLOWED_TABLES = new Set([
  'training_trainees', 'training_vas', 'training_trainers', 'training_calendars',
  'training_tasks', 'training_activity', 'training_notes', 'training_events',
  'training_wfh', 'sops'
]);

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
  const { credentialHash, table, op, payload, match, matchNot, onConflict } = body;

  if (!ALLOWED_TABLES.has(table)) { res.status(400).json({ error: 'Unknown table.' }); return; }
  if (!['insert', 'update', 'delete', 'upsert'].includes(op)) { res.status(400).json({ error: 'Unknown operation.' }); return; }

  const identity = await verifyTrainingToken(credentialHash);
  if (!identity) { res.status(403).json({ error: 'Invalid or expired training session — please sign in again from the main portal.' }); return; }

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
    console.error('training write proxy failed', e);
    res.status(500).json({ data: null, error: 'Could not reach the database right now.' });
  }
};
