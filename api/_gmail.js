/* Gmail check-in tracking for Reports > KPI (main dashboard, index.html).
   Not a route: the leading underscore keeps Vercel from deploying it as a
   function (same convention as _session.js / _mail.js / _showrate.js), so
   it doesn't count toward the Hobby plan's 12-function cap. write.js calls
   it for the KPI ops and for the daily sync cron.

   How it works (rules confirmed by Andy, Dec 2026):
   - An Account Manager (first: Alicia) connects her Gmail once from
     Reports > KPI. That's Google's popup "code" flow with the read-only
     gmail.readonly scope; the code is exchanged here with the client
     secret (GOOGLE_CLIENT_SECRET, Vercel env), and only the refresh token
     is kept, AES-256-GCM encrypted with a key derived from SESSION_SECRET,
     in gmail_links (RLS on, no policies: service role only).
   - A sync lists the mailbox's SENT threads whose subject contains a
     check-in keyword (default "Weekly Check-in" / "Monthly Check-in", any
     capitalisation, hyphen/space/no space; editable on the KPI page).
     Only message headers are read (format=metadata), never bodies.
   - One check-in = one message the mailbox owner sent with a matching
     subject to at least one address outside the company. Re-sending in
     the same thread in the same week (weekly) or month (monthly) is the
     same check-in, so a nudge doesn't count twice; a reused thread in a
     new week/month is a new check-in. A "Re:" the owner sends right after
     a client message is a reply to the client, not a new check-in.
   - Replied = any message in that thread from an address outside the
     company, after the check-in was sent. Any number of client replies in
     one thread still count as ONE replied check-in.
   - Deadline: weekly = end of that week (Sunday), monthly = end of that
     calendar month, Philippine time, with weeks starting Monday like
     weekInfo() in index.html (a Saturday/Sunday send belongs to the week
     before it). Replies after the deadline are kept as "replied late" but
     the check-in still counts as not replied in time.
   - Company mail is filtered out: lavaautomation.com addresses (and the
     mailbox's own domain, unless that's a free-mail domain) are never a
     client and never count as a reply.
   - The client account is matched from the recipients against each
     agency's "Agency Contact e-mail" (mustContact; several addresses may
     be separated by commas/semicolons), exact address first, then the
     same company domain (never for free-mail domains like gmail.com).
     One email sent to two agencies becomes one check-in per agency, and
     then a reply only counts for the agency it came from. */
const crypto = require('crypto');

const GOOGLE_CLIENT_ID = '19332665965-4la6j8r45uvdrnitglc6bodr3bo7fcnc.apps.googleusercontent.com';
const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const COMPANY_DOMAINS = ['lavaautomation.com'];
const FREE_MAIL = new Set(['gmail.com', 'googlemail.com', 'yahoo.com', 'ymail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com',
  'icloud.com', 'me.com', 'mac.com', 'aol.com', 'comcast.net', 'att.net', 'sbcglobal.net', 'verizon.net', 'bellsouth.net', 'cox.net',
  'charter.net', 'proton.me', 'protonmail.com', 'gmx.com', 'mail.com', 'zoho.com']);
const DEFAULT_KEYWORDS = { weekly: ['weekly check-in'], monthly: ['monthly check-in'] };
const PH = 8 * 3600e3, DAY = 864e5;
const FIRST_SYNC_DAYS = 120, RESYNC_DAYS = 70;

/* ---------- pure helpers (exported for tests) ---------- */
const z = n => ('0' + n).slice(-2);
const isoDay = t => { const d = new Date(t); return d.getUTCFullYear() + '-' + z(d.getUTCMonth() + 1) + '-' + z(d.getUTCDate()); };
// Lower-case, every dash/underscore -> space, and "checkin" -> "check in",
// so "Weekly Check-in", "weekly check in" and "WEEKLY CHECKIN" all match.
function normSubject(s) {
  return String(s || '').toLowerCase().replace(/[‐-―_\-]+/g, ' ').replace(/check\s*in/g, 'check in').replace(/\s+/g, ' ').trim();
}
function cleanKeywords(kw) {
  const pick = (list, dflt) => {
    const out = (Array.isArray(list) ? list : []).map(s => String(s || '').trim().slice(0, 60)).filter(Boolean).slice(0, 10);
    return out.length ? out : dflt.slice();
  };
  kw = kw || {};
  return { weekly: pick(kw.weekly, DEFAULT_KEYWORDS.weekly), monthly: pick(kw.monthly, DEFAULT_KEYWORDS.monthly) };
}
function classify(subject, kw) {
  const s = normSubject(subject);
  if (!s) return null;
  for (const kind of ['weekly', 'monthly']) if (kw[kind].some(k => { const n = normSubject(k); return n && s.includes(n); })) return kind;
  return null;
}
// Week (Monday key) or month key of a moment, in Philippine time, plus the
// deadline: midnight PH that ends the week (next Monday) or the month.
function periodOf(kind, ms) {
  const d = new Date(ms + PH);
  const y = d.getUTCFullYear(), m = d.getUTCMonth(), day = d.getUTCDate(), dow = d.getUTCDay();
  if (kind === 'weekly') {
    const mon = Date.UTC(y, m, day) + (dow === 0 ? -6 : 1 - dow) * DAY;
    return { key: isoDay(mon), deadline: mon + 7 * DAY - PH };
  }
  return { key: y + '-' + z(m + 1), deadline: Date.UTC(y, m + 1, 1) - PH };
}
function addrs(header) {
  const out = [];
  String(header || '').replace(/[^<>\s,;:"'()\[\]]+@[^<>\s,;:"'()\[\]]+/g, a => { out.push(a.toLowerCase().replace(/\.+$/, '')); return a; });
  return [...new Set(out)];
}
const domainOf = a => String(a || '').split('@')[1] || '';
function companyTest(owner) {
  const own = domainOf(owner);
  const set = new Set(COMPANY_DOMAINS);
  if (own && !FREE_MAIL.has(own)) set.add(own);
  return a => a === owner || set.has(domainOf(a));
}
function agencyIndex(agencies, isCompany) {
  const byEmail = new Map(), byDomain = new Map();
  (agencies || []).forEach(a => {
    addrs(a.mustContact).forEach(e => {
      if (isCompany(e)) return;
      if (!byEmail.has(e)) byEmail.set(e, a);
      const d = domainOf(e);
      if (d && !FREE_MAIL.has(d)) { if (!byDomain.has(d)) byDomain.set(d, []); if (!byDomain.get(d).includes(a)) byDomain.get(d).push(a); }
    });
  });
  return addr => byEmail.get(addr) || (byDomain.get(domainOf(addr)) || [])[0] || null;
}
function header(m, name) {
  const h = ((m.payload && m.payload.headers) || []).find(x => String(x.name).toLowerCase() === name);
  return h ? String(h.value || '') : '';
}

/* One Gmail thread (format=metadata) -> gmail_checkins rows. */
function processThread(thread, ctx) {
  const { owner, am, kw, isCompany, matchAgency } = ctx;
  const msgs = (thread.messages || []).map(m => {
    const from = addrs(header(m, 'from'))[0] || '';
    const fromOwner = (m.labelIds || []).includes('SENT') || from === owner;
    return { t: +m.internalDate || 0, from, fromOwner, external: !fromOwner && !!from && !isCompany(from),
      subject: header(m, 'subject'), to: addrs(header(m, 'to')).concat(addrs(header(m, 'cc'))) };
  }).sort((a, b) => a.t - b.t);
  const checkins = [], seen = new Set();
  msgs.forEach((msg, i) => {
    if (!msg.fromOwner) return;
    const kind = classify(msg.subject, kw); if (!kind) return;
    if (/^\s*(re|fw|fwd)\s*:/i.test(msg.subject) && i > 0 && msgs[i - 1].external) return; // answering the client, not a new check-in
    const ext = msg.to.filter(a => !isCompany(a)); if (!ext.length) return;
    const per = periodOf(kind, msg.t);
    const matched = [];
    ext.forEach(a => { const ag = matchAgency(a); if (ag && !matched.includes(ag)) matched.push(ag); });
    const targets = matched.length ? matched : [null];
    targets.forEach(ag => {
      const id = thread.id + ':' + kind + ':' + per.key + (matched.length > 1 ? ':' + ag.id : '');
      if (seen.has(id)) return; seen.add(id);
      checkins.push({ id, kind, per, msg, ext, ag, multi: matched.length > 1 });
    });
  });
  return checkins.map(c => {
    const replies = msgs.filter(m => m.external && m.t > c.msg.t && (!c.multi || matchAgency(m.from) === c.ag));
    return {
      id: c.id, am, mailbox: owner, thread_id: thread.id, history_id: String(thread.historyId || ''),
      kind: c.kind, period_key: c.per.key, subject: c.msg.subject.slice(0, 300),
      sent_at: new Date(c.msg.t).toISOString(), deadline: new Date(c.per.deadline).toISOString(),
      recipients: c.ext.join(', ').slice(0, 500),
      agency_id: c.ag ? String(c.ag.id) : null, agency_name: c.ag ? String(c.ag.agency || '') : (c.ext[0] || ''),
      first_reply_at: replies.length ? new Date(replies[0].t).toISOString() : null,
      reply_count: replies.length, updated_at: new Date().toISOString()
    };
  });
}

/* ---------- token encryption ---------- */
function tokenKey() { return crypto.createHash('sha256').update('gmail-refresh-token:' + String(process.env.SESSION_SECRET || '')).digest(); }
function encrypt(text) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', tokenKey(), iv);
  const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map(b => b.toString('base64')).join('.');
}
function decrypt(blob) {
  const [iv, tag, enc] = String(blob || '').split('.').map(s => Buffer.from(s, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', tokenKey(), iv); d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}

/* ---------- Supabase (service role) ---------- */
function sb(url, key) {
  const h = extra => Object.assign({ apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, extra || {});
  return {
    async select(path) {
      const out = [];
      for (let from = 0; ; from += 1000) {
        const r = await fetch(`${url}/rest/v1/${path}`, { headers: h({ Range: `${from}-${from + 999}`, 'Range-Unit': 'items' }) });
        if (!r.ok) throw new Error(path.split('?')[0] + ' read failed: HTTP ' + r.status);
        const rows = await r.json(); out.push(...rows);
        if (rows.length < 1000) return out;
      }
    },
    async upsert(table, rows, onConflict) {
      for (let i = 0; i < rows.length; i += 200) {
        const r = await fetch(`${url}/rest/v1/${table}?on_conflict=${onConflict}`, { method: 'POST', headers: h({ Prefer: 'return=minimal,resolution=merge-duplicates' }), body: JSON.stringify(rows.slice(i, i + 200)) });
        if (!r.ok) throw new Error(table + ' write failed: HTTP ' + r.status + ' ' + (await r.text()).slice(0, 200));
      }
    },
    async patch(table, filter, body) {
      const r = await fetch(`${url}/rest/v1/${table}?${filter}`, { method: 'PATCH', headers: h({ Prefer: 'return=minimal' }), body: JSON.stringify(body) });
      if (!r.ok) throw new Error(table + ' update failed: HTTP ' + r.status);
    },
    async del(table, filter) {
      const r = await fetch(`${url}/rest/v1/${table}?${filter}`, { method: 'DELETE', headers: h() });
      if (!r.ok) throw new Error(table + ' delete failed: HTTP ' + r.status);
    }
  };
}

/* ---------- Google ---------- */
async function tokenRequest(params) {
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString() });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error_description || j.error || ('HTTP ' + r.status)); e.code = j.error; throw e; }
  return j;
}
async function gmailGet(token, path) {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/' + path, { headers: { Authorization: 'Bearer ' + token } });
    if ((r.status === 429 || r.status >= 500) && attempt < 3) { await new Promise(res => setTimeout(res, 600 * (attempt + 1))); continue; }
    if (!r.ok) { const e = new Error('Gmail ' + path.split('?')[0] + ': HTTP ' + r.status); e.status = r.status; throw e; }
    return r.json();
  }
}
// Gmail search is word-based: "check-in" and "check in" match each other,
// but "checkin" is one word, so each keyword is searched both ways. The
// subject is then re-checked locally with classify().
function gmailQuery(kw, sinceMs) {
  const d = new Date(sinceMs), phrases = new Set();
  [...kw.weekly, ...kw.monthly].forEach(k => { const n = normSubject(k).replace(/"/g, ''); if (!n) return; phrases.add(n); phrases.add(n.replace(/check in/g, 'checkin')); });
  return 'in:sent after:' + d.getUTCFullYear() + '/' + (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + ' {' + [...phrases].map(p => 'subject:"' + p + '"').join(' ') + '}';
}
const kwSig = kw => crypto.createHash('sha1').update(JSON.stringify(kw)).digest('hex').slice(0, 12);

async function loadSettings(db) {
  const rows = await db.select('kpi_settings?select=data&id=eq.kpi');
  return (rows[0] && rows[0].data) || {};
}

/* Sync one connected mailbox. budgetMs caps the run so the function never
   hits its time limit: threads not reached keep their old history id and
   are simply picked up by the next sync. */
async function syncLink(db, link, agencies, kw, budgetMs) {
  const stopAt = Date.now() + (budgetMs || 40000);
  const access = (await tokenRequest({ client_id: GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, refresh_token: decrypt(link.refresh_token_enc), grant_type: 'refresh_token' })).access_token;
  const owner = String(link.email || '').toLowerCase();
  const isCompany = companyTest(owner);
  const ctx = { owner, am: link.am, kw, isCompany, matchAgency: agencyIndex(agencies, isCompany) };
  const sig = kwSig(kw);
  const since = Date.now() - (link.last_sync_at && link.kw_sig === sig ? RESYNC_DAYS : FIRST_SYNC_DAYS) * DAY;
  const known = new Map();
  if (link.kw_sig === sig) {
    (await db.select(`gmail_checkins?select=thread_id,history_id&mailbox=eq.${encodeURIComponent(owner)}&sent_at=gte.${new Date(since - 40 * DAY).toISOString()}`))
      .forEach(r => known.set(r.thread_id, r.history_id));
  }
  const threads = [];
  let pageToken = '';
  do {
    const j = await gmailGet(access, 'threads?maxResults=100&q=' + encodeURIComponent(gmailQuery(kw, since)) + (pageToken ? '&pageToken=' + pageToken : ''));
    (j.threads || []).forEach(t => threads.push(t));
    pageToken = j.nextPageToken || '';
  } while (pageToken && threads.length < 3000 && Date.now() < stopAt);
  const todo = threads.filter(t => known.get(t.id) !== String(t.historyId));
  const rows = [];
  let done = 0, i = 0;
  const worker = async () => {
    while (i < todo.length && Date.now() < stopAt) {
      const t = todo[i++];
      const full = await gmailGet(access, 'threads/' + t.id + '?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject');
      rows.push(...processThread(full, ctx)); done++;
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  if (rows.length) await db.upsert('gmail_checkins', rows, 'id');
  const complete = done === todo.length;
  await db.patch('gmail_links', 'am=eq.' + encodeURIComponent(link.am), { last_sync_at: new Date().toISOString(), last_error: complete ? null : 'Partly synced; the rest syncs next time.', kw_sig: sig });
  return { am: link.am, ok: true, threads: threads.length, checked: done, remaining: todo.length - done, saved: rows.length };
}

function friendlyError(e) {
  if (e && e.code === 'invalid_grant') return 'Gmail access was removed or has expired. Connect Gmail again.';
  if (e && e.status === 403) return 'Gmail refused access. Check that the Gmail API is enabled for this Google project.';
  return 'Could not sync Gmail right now.';
}

async function syncAll(url, key, onlyAm) {
  const db = sb(url, key);
  const [links, agencies, settings] = await Promise.all([
    db.select('gmail_links?select=*'),
    db.select('agency_accountability?select=id,agency,poc,mustContact,status'),
    loadSettings(db)
  ]);
  const kw = cleanKeywords(settings.keywords);
  const list = links.filter(l => !onlyAm || l.am === onlyAm);
  const results = [];
  for (const link of list) {
    if (!process.env.GOOGLE_CLIENT_SECRET) { results.push({ am: link.am, ok: false, error: 'GOOGLE_CLIENT_SECRET is not set on the server.' }); continue; }
    try { results.push(await syncLink(db, link, agencies, kw, Math.max(8000, 45000 / list.length))); }
    catch (e) {
      console.error('gmail sync failed for', link.am, e && e.message);
      const msg = friendlyError(e);
      try { await db.patch('gmail_links', 'am=eq.' + encodeURIComponent(link.am), { last_error: msg }); } catch (e2) {}
      results.push({ am: link.am, ok: false, error: msg });
    }
  }
  return results;
}

/* Does this Gmail address belong to this Account Manager? AM names are the
   short names in the dashboard's Account Manager list ("Alicia"); Internal
   Data (internal_team_members) has each person's full name and email.
   - Address found in Internal Data: that person's full name or first name
     must be the AM name. A different person's inbox is refused even if
     the address happens to start with the name.
   - Not in Internal Data: the address itself must be the name, or start
     with it followed by "." or "_" (alicia@…, alicia.reyes@…). */
const firstWord = s => String(s || '').trim().toLowerCase().split(/\s+/)[0] || '';
function mailboxBelongsTo(am, email, members) {
  const n = String(am || '').trim().toLowerCase(), e = String(email || '').trim().toLowerCase();
  if (!n || !e) return false;
  const mem = (members || []).find(m => String(m.email || '').trim().toLowerCase() === e);
  if (mem) return String(mem.name || '').trim().toLowerCase() === n || firstWord(mem.name) === n;
  const local = e.split('@')[0];
  return local === n || local.startsWith(n + '.') || local.startsWith(n + '_');
}

/* Popup code flow: the browser got `code` from Google; swap it for tokens,
   check it's really read-only Gmail access and really that Account
   Manager's own inbox, store the refresh token. */
async function connect(url, key, code, am, connectedBy) {
  if (!process.env.GOOGLE_CLIENT_SECRET) return { error: 'not_configured' };
  if (!process.env.SESSION_SECRET) return { error: 'SESSION_SECRET is not set on the server.' };
  const db = sb(url, key);
  let tok;
  try { tok = await tokenRequest({ code, client_id: GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, redirect_uri: 'postmessage', grant_type: 'authorization_code' }); }
  catch (e) { console.error('gmail code exchange failed', e && e.message); return { error: 'Google did not accept the sign-in. Try Connect Gmail again.' }; }
  if (!String(tok.scope || '').split(' ').includes(GMAIL_SCOPE)) return { error: 'Read access to Gmail was not granted. Tick the Gmail box in the Google popup and try again.' };
  const profile = await gmailGet(tok.access_token, 'profile');
  const email = String(profile.emailAddress || '').toLowerCase();
  const members = await db.select('internal_team_members?select=name,email');
  if (!mailboxBelongsTo(am, email, members)) {
    try { await fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(tok.refresh_token || tok.access_token), { method: 'POST' }); } catch (e) {}
    return { error: 'That Google account (' + email + ') isn\'t ' + am + '\'s. ' + am + ' needs to sign in with their own Gmail. If it is theirs, set this address as their email in Internal Data.' };
  }
  const existing = (await db.select('gmail_links?select=am,email,refresh_token_enc&am=eq.' + encodeURIComponent(am)))[0];
  let refreshEnc = tok.refresh_token ? encrypt(tok.refresh_token) : null;
  if (!refreshEnc && existing && existing.email === email) refreshEnc = existing.refresh_token_enc;
  if (!refreshEnc) return { error: 'Google did not send a long-term key. Remove this app at myaccount.google.com/permissions, then Connect Gmail again.' };
  await db.upsert('gmail_links', [{ am, email, refresh_token_enc: refreshEnc, connected_by: connectedBy, connected_at: new Date().toISOString(), last_sync_at: null, last_error: null, kw_sig: null }], 'am');
  return { email };
}

async function disconnect(url, key, am) {
  const db = sb(url, key);
  const link = (await db.select('gmail_links?select=refresh_token_enc&am=eq.' + encodeURIComponent(am)))[0];
  if (link) {
    try { await fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(decrypt(link.refresh_token_enc)), { method: 'POST' }); } catch (e) {}
    await db.del('gmail_links', 'am=eq.' + encodeURIComponent(am));
  }
  return { ok: true };
}

/* Everything Reports > KPI needs from the server, tokens left out. */
async function load(url, key, sinceIso) {
  const db = sb(url, key);
  const [links, settings, checkins] = await Promise.all([
    db.select('gmail_links?select=am,email,connected_at,last_sync_at,last_error&order=am.asc'),
    loadSettings(db),
    db.select('gmail_checkins?select=id,am,kind,period_key,subject,sent_at,deadline,recipients,agency_id,agency_name,first_reply_at,reply_count&sent_at=gte.' + encodeURIComponent(sinceIso) + '&order=sent_at.desc')
  ]);
  return { links, settings: cleanSettings(settings), checkins, configured: !!process.env.GOOGLE_CLIENT_SECRET };
}

const KPI_IDS = ['weeklyShowRate', 'weeklyBelow80', 'monthlyShowRate', 'monthlyBelow80', 'weeklyNoShow', 'monthlyNoShow',
  'quarterlyEngagement', 'noEngagement', 'unresponsive', 'newConcerns', 'weeklyReply', 'monthlyReply'];
// goals: only KPIs whose target was edited are stored; the page falls back
// to its built-in defaults (the 2027 sheet) for the rest.
function cleanSettings(s) {
  s = s || {};
  const goals = {};
  KPI_IDS.forEach(id => {
    const g = (s.goals || {})[id]; if (!g) return;
    const op = ['>=', '<=', '='].includes(g.op) ? g.op : '>=';
    const v = g.goal === '' || g.goal == null ? null : Number(g.goal);
    goals[id] = { op, goal: v == null || !isFinite(v) ? null : Math.max(0, Math.min(100000, v)) };
  });
  return { goals, keywords: cleanKeywords(s.keywords) };
}
async function saveSettings(url, key, settings, by) {
  const data = cleanSettings(settings);
  await sb(url, key).upsert('kpi_settings', [{ id: 'kpi', data, updated_at: new Date().toISOString(), updated_by: by }], 'id');
  return data;
}

module.exports = { GMAIL_SCOPE, mailboxBelongsTo, normSubject, classify, cleanKeywords, periodOf, addrs, companyTest, agencyIndex, processThread, gmailQuery,
  encrypt, decrypt, syncAll, connect, disconnect, load, saveSettings, cleanSettings,
  // shared with _mailview.js (Reports > Email)
  GOOGLE_CLIENT_ID, FREE_MAIL, sb, tokenRequest, gmailGet };
