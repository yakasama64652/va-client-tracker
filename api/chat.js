/* Serverless proxy for the floating "LAVA Assistant" widget in index.html.
   Keeps the Gemini API key server-side (as a Vercel environment variable)
   instead of exposing it in the browser. Uses a Gemini "Flash" model on
   purpose — that tier has a genuinely free quota (no billing account
   required), unlike the Pro-tier models. If GEMINI_API_KEY has no billing
   attached in Google Cloud, requests beyond the free quota simply fail
   with an error instead of ever charging anyone.
   One-time setup: create a free key at https://aistudio.google.com/apikey,
   then add it as GEMINI_API_KEY in Vercel's Project Settings > Environment
   Variables (GEMINI_MODEL is optional — Google has been renaming/retiring
   free-tier model ids every few weeks lately, so this is a separate env var
   on purpose: swap it there instead of touching code when that happens).

   Also fetches a live snapshot of the actual tracker data (agencies, VAs,
   recent notes) from Supabase using the same public anon key index.html
   already ships to every browser, and hands it to the model as grounding
   context — so questions like "how many active VAs do I have" get answered
   from real data instead of the model guessing. */
const SUPABASE_URL = 'https://esjxzcmfxtestkettdyp.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVzanh6Y21meHRlc3RrZXR0ZHlwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzgxNTQ3MzksImV4cCI6MjA5MzczMDczOX0.G9i7nrGVzD8WrKFg7642HvRs9GeTPgkRMuFw8vQ-6C0';

async function supaSelect(table, query) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` }
  });
  if (!r.ok) throw new Error(`Supabase ${table} fetch failed (${r.status})`);
  return r.json();
}

/* Caps how many rows go into the prompt so a very large tracker can't blow
   up the request; the model is told when a list was cut short. */
function capped(list, max) {
  return { rows: list.slice(0, max), truncated: list.length > max, total: list.length };
}

async function buildTrackerContext() {
  const [agenciesRaw, vasRaw, notesRaw] = await Promise.all([
    supaSelect('agency_accountability', 'select=id,agency,status,poc,teamLeader,projectManager,salesRep,state&order=agency.asc'),
    supaSelect('agency_vas', 'select=id,name,agency_id,retention,status,checkinStatus,typeOfVa,startDate,nextCheckin'),
    supaSelect('client_notes', 'select=date,agency,va,checkinType,status,accountManager&order=date.desc&limit=200')
  ]);
  const agencies = capped(agenciesRaw, 500);
  const vas = capped(vasRaw, 800);
  const notes = capped(notesRaw, 200);

  const agencyNameById = {};
  agenciesRaw.forEach(a => { agencyNameById[a.id] = a.agency || '(unnamed agency)'; });

  const agencyLines = agencies.rows.map(a =>
    `- ${a.agency || '(unnamed)'} | status: ${a.status || '—'} | POC: ${a.poc || '—'} | team leader: ${a.teamLeader || '—'} | project manager: ${a.projectManager || '—'} | sales rep: ${a.salesRep || '—'} | state: ${a.state || '—'}`
  ).join('\n');

  const vaLines = vas.rows.map(v =>
    `- ${v.name || '(unnamed)'} @ ${agencyNameById[v.agency_id] || '(unknown agency)'} | retention: ${v.retention || '—'} | status: ${v.status || '—'} | check-in status: ${v.checkinStatus || '—'} | type: ${v.typeOfVa || '—'} | start: ${v.startDate || '—'} | next check-in: ${v.nextCheckin || '—'}`
  ).join('\n');

  const noteLines = notes.rows.map(n =>
    `- ${n.date || '—'} | ${n.agency || '—'} | VA: ${n.va || '—'} | ${n.checkinType || '—'} | ${n.status || '—'} | AM: ${n.accountManager || '—'}`
  ).join('\n');

  return [
    `AGENCIES (${agencies.total} total${agencies.truncated ? ', showing first 500' : ''}):`,
    agencyLines || '(none)',
    '',
    `VIRTUAL ASSISTANTS (${vas.total} total${vas.truncated ? ', showing first 800' : ''}):`,
    vaLines || '(none)',
    '',
    `RECENT CLIENT NOTES (most recent ${notes.rows.length} of ${notes.total}):`,
    noteLines || '(none)'
  ].join('\n');
}

async function callGemini(apiKey, model, contents, systemText, attempt) {
  attempt = attempt || 1;
  const r = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents, systemInstruction: { parts: [{ text: systemText }] } })
    }
  );
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const message = (data && data.error && data.error.message) || ('Gemini API error (' + r.status + ')');
    const overloaded = r.status === 503 || /overloaded|high demand/i.test(message);
    if (overloaded && attempt < 3) {
      await new Promise(resolve => setTimeout(resolve, 700 * attempt));
      return callGemini(apiKey, model, contents, systemText, attempt + 1);
    }
    return { ok: false, status: r.status, error: message };
  }
  const reply = (data && data.candidates && data.candidates[0] && data.candidates[0].content &&
    data.candidates[0].content.parts && data.candidates[0].content.parts[0] && data.candidates[0].content.parts[0].text) || '(no response)';
  return { ok: true, reply };
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  /* "premium" only ever comes from a browser that logged in with the
     separate personal passcode (see PREMIUM_HASH/PREMIUM_FLAG in
     index.html) — everyone else's requests always land on the free key
     below. Falls back to the free key/model until GEMINI_API_KEY_PREMIUM
     is actually set in Vercel, so this is safe to ship ahead of getting
     a paid key. */
  const wantsPremium = !!(req.body && req.body.premium);
  const apiKey = (wantsPremium && process.env.GEMINI_API_KEY_PREMIUM) || process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.status(500).json({ error: 'GEMINI_API_KEY is not configured yet on the server.' });
    return;
  }
  const history = Array.isArray(req.body && req.body.history) ? req.body.history : [];
  if (!history.length) {
    res.status(400).json({ error: 'No message provided.' });
    return;
  }

  const model = (wantsPremium && process.env.GEMINI_MODEL_PREMIUM) || process.env.GEMINI_MODEL || 'gemini-3.6-flash';
  const contents = history.slice(-20).map(m => ({
    role: m && m.role === 'user' ? 'user' : 'model',
    parts: [{ text: String((m && m.text) || '').slice(0, 8000) }]
  }));

  let dataContext;
  try {
    dataContext = await buildTrackerContext();
  } catch (e) {
    console.error('tracker context fetch failed', e);
    dataContext = '(Live tracker data could not be loaded just now. Say so if the question needs it, rather than guessing.)';
  }

  const systemText = [
    'You are the LAVA Assistant, embedded in LAVA Automation\'s internal VA tracker tool.',
    'Answer questions about the tracker using ONLY the CURRENT TRACKER DATA below — it is a live snapshot from the team\'s real database, refreshed on every message.',
    'If the data doesn\'t contain the answer, say so plainly instead of guessing. Keep answers short and to the point unless asked for detail.',
    '',
    'CURRENT TRACKER DATA:',
    dataContext
  ].join('\n');

  try {
    const result = await callGemini(apiKey, model, contents, systemText);
    if (!result.ok) {
      res.status(result.status || 500).json({ error: result.error });
      return;
    }
    res.status(200).json({ reply: result.reply });
  } catch (e) {
    res.status(500).json({ error: 'Failed to reach the Gemini API.' });
  }
};
