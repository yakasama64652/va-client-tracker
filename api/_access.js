/* Account edit rights for the main dashboard (index.html, role
   'account-directors'). Underscore-prefixed so Vercel doesn't deploy it as
   its own function (Hobby plan, 12-function cap); api/write.js uses it.

   Everyone signed in can READ every account. Only these people can CHANGE
   an account (an agency, its VAs, client notes, scorecards, SOPs and
   carriers):
     - the account's Account Manager: the agency's POC names her, matched
       against Internal Data the same way Reports > Email does (Internal
       Data row with designation "Account Manager (POC)"; the POC holds her
       first name or full name);
     - the Executive Assistant whose "Supports" (ea_for) names that AM;
     - an admin: any address listed in the ACCOUNT_ADMIN_EMAILS environment
       variable (comma-separated) in Vercel.

   ACCOUNT_ADMIN_EMAILS doubles as the on switch: while it's empty or unset
   nothing is enforced and every signed-in user can edit everything (how it
   worked before), so setting up the rule can never lock the owner out.

   An account with no AM yet (POC empty, "Unassigned" or "Cancelled") can
   only be changed by an admin. Shared data that isn't one account's
   (Useful links, the daily health snapshot, the activity log) stays open
   to everyone signed in. Bulk wipes (Restore original data / Import) are
   admin-only. */
const gmail = require('./_gmail');
const { allowedAmNames, amMatchesName } = require('./_mailview');

const lc = s => String(s || '').trim().toLowerCase();

function adminEmails() {
  return new Set(String(process.env.ACCOUNT_ADMIN_EMAILS || '').split(/[,;\s]+/).map(lc).filter(Boolean));
}

// Internal Data changes rarely; a short cache spares a read on every save.
let memberCache = { at: 0, rows: null };
async function members(db) {
  if (memberCache.rows && Date.now() - memberCache.at < 30000) return memberCache.rows;
  const rows = await db.select('internal_team_members?select=name,email,designation,ea_for,status');
  memberCache = { at: Date.now(), rows };
  return rows;
}

/* What the signed-in person may do. amNames are the full Internal Data
   names of the Account Managers whose accounts they can edit (their own,
   or the one they support as EA). */
async function accessFor(url, key, email) {
  const admins = adminEmails();
  const enforced = admins.size > 0;
  const db = gmail.sb(url, key);
  let amNames = [];
  try { amNames = allowedAmNames(email, await members(db)); } catch (e) { console.error('access: members read failed', e); }
  return { db, email, enforced, admin: admins.has(lc(email)), amNames };
}

function ownsPoc(acc, poc) {
  return !acc.enforced || acc.admin || acc.amNames.some(n => amMatchesName(poc, n));
}

const NOT_YOURS = 'You can view this account, but only its Account Manager and their Executive Assistant can change it.';
const ADMIN_ONLY = 'Only an admin can do this.';
const LAST_VIEWED_KEYS = new Set(['lastViewedBy', 'lastViewedAt']);
const SHARED_TABLES = new Set(['useful_links', 'agency_health_snapshots']);
const ACCOUNT_TABLES = new Set(['agency_accountability', 'agency_vas', 'client_notes', 'scorecards', 'agency_carriers', 'sops']);

/* Returns null when the write is allowed, otherwise the message to show. */
async function checkWrite(acc, { table, op, payload, match, matchNot, onConflict, fn, args }) {
  if (!acc.enforced || acc.admin) return null;
  if (SHARED_TABLES.has(table)) return null;
  const rows = Array.isArray(payload) ? payload : (payload && typeof payload === 'object' ? [payload] : []);

  if (table === 'activity_log') {
    if (op === 'insert') return null;
    // pruneOldActivity(): delete everything older than the cutoff
    if (op === 'delete' && matchNot && matchNot.col === 'ts' && matchNot.op === 'gte') return null;
    return ADMIN_ONLY;
  }

  // "Last viewed by" is stamped by whoever opens a record, editor or not;
  // the name is always the verified sign-in, never what the page sent.
  if (op === 'update' && rows.length === 1 && ['agency_accountability', 'agency_vas', 'client_notes'].includes(table)) {
    const keys = Object.keys(rows[0]);
    if (keys.length && keys.every(k => LAST_VIEWED_KEYS.has(k))) { if ('lastViewedBy' in rows[0]) rows[0].lastViewedBy = acc.email; return null; }
  }

  const db = acc.db;
  let agencies = null;
  const loadAgencies = async () => agencies || (agencies = await db.select('agency_accountability?select=id,agency,poc'));
  const owned = list => (list || []).some(a => a && ownsPoc(acc, a.poc));

  if (op === 'rpc') {
    if (fn !== 'merge_agencies' || !args) return ADMIN_ONLY;
    await loadAgencies();
    const ids = [args.p_keep_id].concat(Array.isArray(args.p_other_ids) ? args.p_other_ids : []).map(String);
    const all = ids.every(id => owned(agencies.filter(a => String(a.id) === id)));
    return all ? null : 'You can only merge accounts that are all yours.';
  }
  if (!ACCOUNT_TABLES.has(table)) return ADMIN_ONLY; // e.g. the retired client_check_ins table
  if (op === 'delete' && !(match && match.col)) return ADMIN_ONLY; // bulk wipe

  let vaAgency = null; // sops: va_id -> agency_id
  const loadVas = async () => vaAgency || (vaAgency = new Map((await db.select('agency_vas?select=id,agency_id')).map(v => [String(v.id), v.agency_id])));
  await loadAgencies();
  if (table === 'sops') await loadVas();
  const byId = id => agencies.filter(a => String(a.id) === String(id));
  const byName = name => agencies.filter(a => lc(a.agency) === lc(name));

  // the account(s) a row belongs to, or null when the row doesn't say
  const accountsOf = row => {
    if (!row || typeof row !== 'object') return null;
    switch (table) {
      case 'agency_accountability': return 'poc' in row ? [{ poc: row.poc }] : null;
      case 'agency_vas': return 'agency_id' in row ? byId(row.agency_id) : null;
      case 'client_notes': return 'agency' in row ? byName(row.agency) : null;
      case 'scorecards': return 'agencyId' in row ? byId(row.agencyId) : null;
      case 'agency_carriers': return 'agency_id' in row ? byId(row.agency_id) : null;
      case 'sops': return 'va_id' in row ? byId(vaAgency.get(String(row.va_id))) : null;
    }
    return null;
  };

  // rows already in the table that this write touches
  const keyCol = onConflict || 'id';
  let existing = [];
  if ((op === 'update' || op === 'delete') && match && match.col) {
    existing = await db.select(`${table}?select=*&${encodeURIComponent(match.col)}=eq.${encodeURIComponent(match.val)}`);
  } else if (op === 'upsert') {
    const keys = rows.map(r => r && r[keyCol]).filter(v => v != null && v !== '');
    if (keys.length) {
      const list = keys.map(v => `"${String(v).replace(/"/g, '')}"`).join(',');
      existing = await db.select(`${table}?select=*&${encodeURIComponent(keyCol)}=in.(${encodeURIComponent(list)})`);
    }
  }
  // reprofileFloatingFor(): when an AM adds an Active VA who was Floating
  // on another account, the old record is marked Reprofiled. That record is
  // usually someone else's, and the change is bookkeeping, so it's allowed
  // for exactly that one field and transition.
  if (table === 'agency_vas' && op === 'update' && rows.length === 1 && existing.length === 1) {
    const keys = Object.keys(rows[0]);
    if (keys.length === 1 && keys[0] === 'retention' && rows[0].retention === 'Reprofiled' && existing[0].retention === 'Floating') return null;
  }
  for (const r of existing) if (!owned(accountsOf(r))) return NOT_YOURS;

  for (const r of rows) {
    const acct = accountsOf(r);
    const hasExisting = op === 'update' || existing.some(e => r && String(e[keyCol]) === String(r[keyCol]));
    if (op === 'insert' || (op === 'upsert' && !hasExisting)) {
      // a new row must belong to one of your accounts
      if (!owned(acct)) return table === 'agency_accountability'
        ? 'Set yourself as the POC to add this account. Only an admin can add accounts for someone else.'
        : NOT_YOURS;
    } else if (acct && table !== 'agency_accountability' && !owned(acct)) {
      // moving a VA/note/etc. onto someone else's account. (Changing an
      // agency's own POC is allowed: its current AM may hand it over.)
      return NOT_YOURS;
    }
  }
  return null;
}

module.exports = { accessFor, checkWrite, ownsPoc };
