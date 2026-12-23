/* Reports > Email (main dashboard, index.html): read an Account Manager's
   Gmail, filtered to one agency. Not a route: the leading underscore keeps
   Vercel from deploying it as a function (Hobby plan, 12-function cap);
   write.js calls it for the mailBoxes / mailList / mailThread ops.

   Rules (confirmed by Andy, Dec 2026):
   - Who can read whose mail: an Account Manager reads her own connected
     Gmail, and so does her Executive Assistant, and nobody else. Both come
     from Internal Data (internal_team_members): the AM is the active row
     with that email and designation "Account Manager (POC)"; the EA is the
     active row with designation "Executive Assistant" and ea_for = the
     AM's full name ("Alicia Almanza"). Checked on the server on every
     request, from the signed-in person's verified email, never from
     anything the browser says.
   - The mailbox is the one connected on Reports > KPI (gmail_links, the
     read-only gmail.readonly scope, refresh token encrypted at rest).
     Nothing is copied into the database here: every list and every email
     is fetched live from Gmail and handed straight to the browser.
   - Which mail belongs to an agency: any thread with an address from the
     agency's "Agency Contact e-mail" (mustContact) as sender or recipient,
     exact address first, else the same company domain (@sutkayinsurance.com),
     never a free-mail domain like gmail.com, same matching as the KPI sync.
     Gmail's search finds candidates; each thread is then re-checked here
     against the exact addresses/domains, so "abc.com" never pulls in
     "xabc.com" mail, and a thread id from another agency is refused.
   - All of it: newest first, 20 threads a page, "Load more" pages back
     through the whole mailbox (Gmail's own paging token). */
const gmail = require('./_gmail');

const PAGE = 20;
const MAX_BODY = 400000;          // characters of one message's body sent to the browser
const tokenCache = new Map();     // am -> { token, exp } for the life of this function instance

const lc = s => String(s || '').trim().toLowerCase();
const firstWord = s => lc(s).split(/\s+/)[0] || '';
const domainOf = a => String(a || '').split('@')[1] || '';

/* gmail_links.am is the dashboard's short AM name ("Alicia"); Internal Data
   has the full name ("Alicia Almanza"). Same rule as _gmail.mailboxBelongsTo. */
function amMatchesName(am, fullName) {
  const a = lc(am);
  return !!a && (a === lc(fullName) || a === firstWord(fullName));
}

/* Full names of the Account Managers whose mail this person may read. */
function allowedAmNames(viewerEmail, members) {
  const me = lc(viewerEmail);
  if (!me) return [];
  const rows = (members || []).filter(m => lc(m.email) === me && m.status !== 'inactive');
  const out = new Set();
  rows.forEach(m => {
    if (m.designation === 'Account Manager (POC)' && m.name) out.add(String(m.name).trim());
    if (m.designation === 'Executive Assistant' && m.ea_for) out.add(String(m.ea_for).trim());
  });
  // an EA's ea_for must name a real, active Account Manager
  return [...out].filter(n => (members || []).some(m => lc(m.name) === lc(n) && m.designation === 'Account Manager (POC)' && m.status !== 'inactive'));
}

/* The agency's searchable addresses: exact contacts + company domains. */
function agencyTargets(agency, isCompany) {
  const emails = new Set(), domains = new Set();
  gmail.addrs(agency && agency.mustContact).forEach(e => {
    if (isCompany(e)) return;
    emails.add(e);
    const d = domainOf(e);
    if (d && !gmail.FREE_MAIL.has(d)) domains.add(d);
  });
  return { emails: [...emails], domains: [...domains] };
}
function targetMatcher(t) {
  const em = new Set(t.emails), dm = new Set(t.domains);
  return addr => em.has(addr) || dm.has(domainOf(addr));
}
function agencyQuery(t) {
  const terms = [...t.domains, ...t.emails.filter(e => !t.domains.includes(domainOf(e)))];
  return '{' + terms.map(x => ['from', 'to', 'cc', 'bcc'].map(f => f + ':' + x).join(' ')).join(' ') + '}';
}

function header(m, name) {
  const h = ((m.payload && m.payload.headers) || []).find(x => lc(x.name) === name);
  return h ? String(h.value || '') : '';
}
function participants(m) {
  return gmail.addrs([header(m, 'from'), header(m, 'to'), header(m, 'cc'), header(m, 'bcc')].join(', '));
}
// "Paul Sutkay <paul@x.com>" -> "Paul Sutkay"; bare address stays the address
function displayName(fromHeader) {
  const s = String(fromHeader || '').trim();
  const m = /^"?([^"<]*?)"?\s*<[^>]+>$/.exec(s);
  return (m && m[1].trim()) || s.replace(/[<>]/g, '');
}

function b64url(data) { return Buffer.from(String(data || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64'); }
function decodeText(buf, contentType) {
  const cs = (/charset="?([^";\s]+)"?/i.exec(contentType || '') || [])[1] || 'utf-8';
  try { return new TextDecoder(cs.toLowerCase(), { fatal: false }).decode(buf); }
  catch (e) { return buf.toString('utf8'); }
}
/* Walk the MIME tree: the HTML body if there is one, else the plain text,
   plus the attachment list (names and sizes only; never their contents). */
function extractBody(payload) {
  let html = null, text = null;
  const attachments = [];
  (function walk(p) {
    if (!p) return;
    const mime = lc(p.mimeType);
    const ct = ((p.headers || []).find(h => lc(h.name) === 'content-type') || {}).value || '';
    const disp = lc(((p.headers || []).find(h => lc(h.name) === 'content-disposition') || {}).value || '');
    if (p.filename && (p.body && (p.body.attachmentId || p.body.size)) && (disp.startsWith('attachment') || !mime.startsWith('text/'))) {
      if (!disp.startsWith('inline') || !mime.startsWith('image/')) attachments.push({ name: p.filename, size: (p.body && p.body.size) || 0, type: p.mimeType || '' });
      return;
    }
    if (mime === 'text/html' && html == null && p.body && p.body.data) html = decodeText(b64url(p.body.data), ct);
    else if (mime === 'text/plain' && text == null && p.body && p.body.data) text = decodeText(b64url(p.body.data), ct);
    (p.parts || []).forEach(walk);
  })(payload);
  const cut = s => (s != null && s.length > MAX_BODY ? s.slice(0, MAX_BODY) : s);
  return { html: cut(html), text: cut(text), truncated: (html || text || '').length > MAX_BODY, attachments };
}

/* ---------- access ---------- */
async function context(url, key, viewerEmail) {
  const db = gmail.sb(url, key);
  const [members, links] = await Promise.all([
    db.select('internal_team_members?select=name,email,designation,ea_for,status'),
    db.select('gmail_links?select=am,email,refresh_token_enc,last_error')
  ]);
  const names = allowedAmNames(viewerEmail, members);
  const boxes = names.map(full => {
    const link = links.find(l => amMatchesName(l.am, full));
    return { amName: full, am: link ? link.am : null, email: link ? link.email : null, connected: !!link, link };
  });
  return { db, boxes };
}
async function accessToken(link) {
  const c = tokenCache.get(link.am);
  if (c && c.exp > Date.now() + 60000 && c.email === link.email) return c.token;
  const j = await gmail.tokenRequest({ client_id: gmail.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, refresh_token: gmail.decrypt(link.refresh_token_enc), grant_type: 'refresh_token' });
  tokenCache.set(link.am, { token: j.access_token, exp: Date.now() + (j.expires_in || 3000) * 1000, email: link.email });
  return j.access_token;
}
function pickBox(boxes, am) {
  const b = boxes.find(x => x.connected && x.am === am);
  if (b) return b;
  const err = new Error(boxes.length ? 'That mailbox isn\'t one you can open.' : 'no_access'); err.denied = true; throw err;
}
async function loadAgency(db, agencyId) {
  const rows = await db.select('agency_accountability?select=id,agency,poc,mustContact&id=eq.' + encodeURIComponent(String(agencyId || '')));
  return rows[0] || null;
}

/* ---------- ops ---------- */
async function mailboxes(url, key, viewerEmail) {
  const { boxes } = await context(url, key, viewerEmail);
  return { boxes: boxes.map(b => ({ amName: b.amName, am: b.am, email: b.email, connected: b.connected, error: b.link && b.link.last_error || null })), configured: !!process.env.GOOGLE_CLIENT_SECRET };
}

async function list(url, key, viewerEmail, am, agencyId, pageToken) {
  const { db, boxes } = await context(url, key, viewerEmail);
  const box = pickBox(boxes, am);
  const agency = await loadAgency(db, agencyId);
  if (!agency) return { error: 'That agency wasn\'t found.' };
  const owner = lc(box.email);
  const t = agencyTargets(agency, gmail.companyTest(owner));
  if (!t.emails.length && !t.domains.length) return { threads: [], nextPageToken: null, noContact: true };
  const match = targetMatcher(t);
  const token = await accessToken(box.link);
  const q = agencyQuery(t);
  const page = await gmail.gmailGet(token, 'threads?maxResults=' + PAGE + '&q=' + encodeURIComponent(q) + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''));
  const meta = ['From', 'To', 'Cc', 'Bcc', 'Subject', 'Date'].map(h => 'metadataHeaders=' + h).join('&');
  const threads = await Promise.all((page.threads || []).map(async th => {
    const full = await gmail.gmailGet(token, 'threads/' + encodeURIComponent(th.id) + '?format=metadata&' + meta);
    const msgs = full.messages || [];
    if (!msgs.some(m => participants(m).some(match))) return null;
    const last = msgs[msgs.length - 1] || {};
    const names = [];
    msgs.forEach(m => { const n = lc(gmail.addrs(header(m, 'from'))[0]) === owner ? 'me' : displayName(header(m, 'from')); if (n && !names.includes(n)) names.push(n); });
    return {
      id: th.id,
      subject: header(msgs[0] || {}, 'subject') || '(no subject)',
      snippet: last.snippet || th.snippet || '',
      from: names.slice(0, 3),
      count: msgs.length,
      date: Number(last.internalDate) || null,
      unread: msgs.some(m => (m.labelIds || []).includes('UNREAD')),
      sent: (last.labelIds || []).includes('SENT')
    };
  }));
  return { threads: threads.filter(Boolean), nextPageToken: page.nextPageToken || null, estimate: page.resultSizeEstimate || 0 };
}

async function thread(url, key, viewerEmail, am, agencyId, threadId) {
  if (!/^[A-Za-z0-9]{6,40}$/.test(String(threadId || ''))) return { error: 'That email wasn\'t found.' };
  const { db, boxes } = await context(url, key, viewerEmail);
  const box = pickBox(boxes, am);
  const agency = await loadAgency(db, agencyId);
  if (!agency) return { error: 'That agency wasn\'t found.' };
  const owner = lc(box.email);
  const match = targetMatcher(agencyTargets(agency, gmail.companyTest(owner)));
  const token = await accessToken(box.link);
  const full = await gmail.gmailGet(token, 'threads/' + encodeURIComponent(threadId) + '?format=full');
  const msgs = full.messages || [];
  // only threads that really involve this agency, so a guessed thread id
  // can't open some other conversation in the mailbox
  if (!msgs.some(m => participants(m).some(match))) return { error: 'That email isn\'t part of this agency\'s mail.' };
  return {
    id: full.id,
    subject: header(msgs[0] || {}, 'subject') || '(no subject)',
    mailbox: box.email,
    messages: msgs.map(m => Object.assign({
      id: m.id,
      from: header(m, 'from'),
      to: header(m, 'to'),
      cc: header(m, 'cc'),
      date: Number(m.internalDate) || null,
      snippet: m.snippet || ''
    }, extractBody(m.payload)))
  };
}

function friendly(e) {
  if (e && e.denied) return e.message;
  if (e && e.code === 'invalid_grant') return 'Gmail access for this mailbox was removed or has expired. The Account Manager needs to connect Gmail again on Reports > KPI.';
  if (e && e.status === 404) return 'That email wasn\'t found. It may have been deleted.';
  if (e && e.status === 403) return 'Gmail refused access. Check that the Gmail API is enabled for this Google project.';
  if (/HTTP 404/.test(String(e && e.message))) return 'tables_missing';
  return 'Could not reach Gmail right now.';
}

module.exports = { allowedAmNames, amMatchesName, agencyTargets, targetMatcher, agencyQuery, extractBody, displayName, mailboxes, list, thread, friendly };
