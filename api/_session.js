/* Shared by google-login.js, write.js, and every other
   api/*.js file that gates on a session token. Not a route itself —
   Vercel excludes anything under api/ that starts with "_" from routing,
   so this file is only ever require()'d, never requested directly.

   Session tokens are a single fixed-length HMAC over a real Google email
   (training/team-lead tokens also embed a role), signed with
   SESSION_SECRET (private, server-only). Anyone holding a valid token has
   already proven, via a real Google sign-in, that they control that
   email — the token just lets the browser skip re-doing that on every
   reload, and lets write.js/etc. re-check "is this still allowed" on
   every write without a full re-login.

   Who's allowed into which portal comes entirely from Internal Data
   (index.html's "Security Level" field on each team member, stored on
   internal_team_members.allowed_branches) — see emailAllowedForBranch()
   below — checked fresh on every login AND every later verification, not
   just once at login time, so revoking someone's access in Internal Data
   takes effect immediately with no code deploy. There used to also be a
   hardcoded legacy allowlist here (kept temporarily as a migration
   safety net); it was removed once Internal Data was confirmed to cover
   everyone, since it was capable of overriding Internal Data — someone
   demoted to a lower Security Level would still get in if their email was
   on the old hardcoded list. */
const crypto = require('crypto');

const SUPABASE_URL = 'https://esjxzcmfxtestkettdyp.supabase.co';

const TRAINING_ROLES = ['training-manager', 'training-team'];

// The login screen's branches (index.html's SECURITY_BRANCHES) — what a
// Level 3 ("all branches") member can reach. Deliberately excludes
// 'team-leaders' (retired from the login screen) and 'va-dashboard' (a
// separate admin grant, never implied by a Level).
const LEVEL3_BRANCHES = ['account-directors', 'training', 'fst', 'accounting', 'rd', 'sales', 'it', 'phd', 'ft', 'hr', 'marketing', 'aatd', 'dd'];

function sign(text) {
  return crypto.createHmac('sha256', process.env.SESSION_SECRET).update(text).digest('hex');
}

// Checks Internal Data (internal_team_members.allowed_branches, set via
// index.html's "Security Level" field) for whether `email` is currently
// granted `branch` ('account-directors' | 'training' | 'team-leaders').
// Uses the service-role key — same as write.js — since this table's own
// RLS is scoped to signed-in team members, not this server process.
// Fails closed (returns false) on any error: a database hiccup should
// never silently grant access, only the legacy Sets can still let
// someone in while this table is unreachable.
async function emailAllowedForBranch(email, branch) {
  const serviceKey = process.env.SUPABASE_SERVICE_KEY;
  const e = String(email || '').trim().toLowerCase();
  if (!serviceKey || !e) return false;
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/internal_team_members?email=ilike.${encodeURIComponent(e)}&select=allowed_branches,security_level`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
    });
    if (!r.ok) return false;
    const rows = await r.json();
    // Level 3 means "all branches" by definition. A Level 3 member saved
    // before a branch existed (e.g. 'ft', added later) would otherwise be
    // locked out of it until someone re-saved their record, so Level 3
    // also grants every branch on the login screen's list.
    return (rows || []).some(row =>
      (Array.isArray(row.allowed_branches) && row.allowed_branches.includes(branch)) ||
      (Number(row.security_level) === 3 && LEVEL3_BRANCHES.includes(branch)));
  } catch (e) {
    console.error('Security Level lookup failed', e);
    return false;
  }
}

function mintToken(email) {
  const e = String(email).trim().toLowerCase();
  const encoded = Buffer.from(e, 'utf8').toString('base64url');
  return `${encoded}.${sign(e)}`;
}

// Returns the email if the token is a genuine, unaltered session for
// someone currently granted the account-directors branch in Internal
// Data's Security Level; null otherwise. Never throws on malformed input.
async function verifyToken(token) {
  if (!process.env.SESSION_SECRET || !token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  let email;
  try { email = Buffer.from(encoded, 'base64url').toString('utf8'); } catch (e) { return null; }
  const expected = sign(email);
  const a = Buffer.from(sig, 'utf8'), b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return null;
  if (!crypto.timingSafeEqual(a, b)) return null;
  if (!(await emailAllowedForBranch(email, 'account-directors'))) return null;
  return email;
}

// Training tokens additionally embed which portal (role) they were minted
// for, purely so TrainingDept.html knows which view to land on — access
// itself is gated on the 'training' branch as a whole now (both roles
// granted together), not per-role. Kept entirely separate from
// mintToken/verifyToken above so the account-directors portal's session
// handling (also used by write.js on every write) is never touched by
// this.
function mintTrainingToken(email, role) {
  const e = String(email).trim().toLowerCase();
  const payload = `${role}|${e}`;
  const encoded = Buffer.from(payload, 'utf8').toString('base64url');
  return `${encoded}.${sign(payload)}`;
}

// Returns {email, role} if the token is genuine, unaltered, and the
// email is still granted the 'training' branch in Internal Data's
// Security Level; null otherwise.
async function verifyTrainingToken(token) {
  if (!process.env.SESSION_SECRET || !token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  let payload;
  try { payload = Buffer.from(encoded, 'base64url').toString('utf8'); } catch (e) { return null; }
  const sepIdx = payload.indexOf('|');
  if (sepIdx === -1) return null;
  const role = payload.slice(0, sepIdx);
  const email = payload.slice(sepIdx + 1);
  if (!TRAINING_ROLES.includes(role)) return null;
  const expected = sign(payload);
  const a = Buffer.from(sig, 'utf8'), b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return null;
  if (!crypto.timingSafeEqual(a, b)) return null;
  if (!(await emailAllowedForBranch(email, 'training'))) return null;
  return { email, role };
}

// Team Lead has no legacy per-person allowlist at all (it used to be one
// shared passcode with no identity — see TeamLead.html) — access here is
// entirely Internal Data's Security Level, nothing to fall back to.
function mintTeamLeadToken(email) {
  const e = String(email).trim().toLowerCase();
  const payload = `team-leaders|${e}`;
  const encoded = Buffer.from(payload, 'utf8').toString('base64url');
  return `${encoded}.${sign(payload)}`;
}

// Returns the email if the token is genuine, unaltered, and still
// currently granted the 'team-leaders' branch; null otherwise.
async function verifyTeamLeadToken(token) {
  if (!process.env.SESSION_SECRET || !token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  let payload;
  try { payload = Buffer.from(encoded, 'base64url').toString('utf8'); } catch (e) { return null; }
  if (!payload.startsWith('team-leaders|')) return null;
  const email = payload.slice('team-leaders|'.length);
  const expected = sign(payload);
  const a = Buffer.from(sig, 'utf8'), b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return null;
  if (!crypto.timingSafeEqual(a, b)) return null;
  if (!(await emailAllowedForBranch(email, 'team-leaders'))) return null;
  return email;
}

// PH Director — same shape as team-leaders above, minted for the 'phd'
// branch. Protects Victory Volcano (the recognition-feed app embedded at
// phd.html): every vv*-prefixed action in va-session.js checks this before
// touching vv_employees/vv_kv, same fail-closed posture as every other
// verify function here.
function mintPhdToken(email) {
  const e = String(email).trim().toLowerCase();
  const payload = `phd|${e}`;
  const encoded = Buffer.from(payload, 'utf8').toString('base64url');
  return `${encoded}.${sign(payload)}`;
}

// Returns the email if the token is genuine, unaltered, and still
// currently granted the 'phd' branch; null otherwise.
async function verifyPhdToken(token) {
  if (!process.env.SESSION_SECRET || !token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  let payload;
  try { payload = Buffer.from(encoded, 'base64url').toString('utf8'); } catch (e) { return null; }
  if (!payload.startsWith('phd|')) return null;
  const email = payload.slice('phd|'.length);
  const expected = sign(payload);
  const a = Buffer.from(sig, 'utf8'), b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return null;
  if (!crypto.timingSafeEqual(a, b)) return null;
  if (!(await emailAllowedForBranch(email, 'phd'))) return null;
  return email;
}

// Fulfillment Team — same shape as phd above, minted for the 'ft' branch.
// Protects ft.html, which now owns Internal Data (the staff directory,
// Security Levels, Access Requests and VA Dashboard sign-up approvals):
// write.js's role:'ft' branch checks this before touching
// internal_team_members / access_requests / va_accounts.
function mintFtToken(email) {
  const e = String(email).trim().toLowerCase();
  const payload = `ft|${e}`;
  const encoded = Buffer.from(payload, 'utf8').toString('base64url');
  return `${encoded}.${sign(payload)}`;
}

// Returns the email if the token is genuine, unaltered, and still
// currently granted the 'ft' branch; null otherwise.
async function verifyFtToken(token) {
  if (!process.env.SESSION_SECRET || !token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  let payload;
  try { payload = Buffer.from(encoded, 'base64url').toString('utf8'); } catch (e) { return null; }
  if (!payload.startsWith('ft|')) return null;
  const email = payload.slice('ft|'.length);
  const expected = sign(payload);
  const a = Buffer.from(sig, 'utf8'), b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return null;
  if (!crypto.timingSafeEqual(a, b)) return null;
  if (!(await emailAllowedForBranch(email, 'ft'))) return null;
  return email;
}

// VA Dashboard accounts are their own separate system — not Internal Data's
// Security Level at all, since a VA isn't LAVA Automation staff. Signing up
// (see va-session.js) writes a 'pending' row to va_accounts; this only lets
// someone in once an admin has flipped that row to 'approved' from the
// Access Requests-style review panel. Same fail-closed reasoning as
// emailAllowedForBranch() — any lookup error returns false, never true.
async function vaAccountApproved(email) {
  const serviceKey = process.env.SUPABASE_SERVICE_KEY;
  const e = String(email || '').trim().toLowerCase();
  if (!serviceKey || !e) return false;
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/va_accounts?email=ilike.${encodeURIComponent(e)}&select=status`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
    });
    if (!r.ok) return false;
    const rows = await r.json();
    return (rows || []).some(row => row.status === 'approved');
  } catch (e) {
    console.error('VA account lookup failed', e);
    return false;
  }
}

// Employment-status gate for VA Dashboard access — a separate concept
// from vaAccountApproved() above (that's "has an admin approved this
// dashboard signup"; this is "is this VA still actually working here").
// Keyed off agency_vas.retention (Main Dashboard's Retention field, set
// in the VA drawer) rather than any va_accounts column, since that's
// where Terminated/Resigned/AWOL is actually recorded. Only applies to
// external VAs: internal (@lavaautomation.com) staff signing in through
// this same VA Dashboard have no agency_vas row at all, so a missing row
// means "not applicable," not "blocked." Fails OPEN (true) on a missing
// row or lookup error — the opposite posture from vaAccountApproved(),
// deliberately: that gate gets stricter by default since its whole job is
// keeping unapproved people out, while this one's risk runs the other
// way (wrongly locking out someone this check was never meant to cover).
// Buyout: the agency bought the VA out of LAVA, so they no longer work here either.
const INACTIVE_RETENTION = new Set(['Terminated', 'Resigned', 'Buyout', 'AWOL']);
async function vaStillActive(email) {
  const serviceKey = process.env.SUPABASE_SERVICE_KEY;
  const e = String(email || '').trim().toLowerCase();
  if (!serviceKey || !e) return true;
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/agency_vas?email=ilike.${encodeURIComponent(e)}&select=retention&limit=1`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
    });
    if (!r.ok) return true;
    const rows = await r.json();
    if (!rows.length) return true;
    return !INACTIVE_RETENTION.has(rows[0].retention);
  } catch (e) {
    console.error('VA retention lookup failed', e);
    return true;
  }
}

// Same idea as vaStillActive() above, but for internal
// (@lavaautomation.com) staff — keyed off internal_team_members.status
// (Internal Data's own "Status" dropdown on the Edit Team Member drawer,
// not any agency_vas field), since internal staff aren't in agency_vas at
// all. Same fail-open posture: a missing row or lookup error means "not
// applicable/can't tell," not "blocked."
async function internalStillActive(email) {
  const serviceKey = process.env.SUPABASE_SERVICE_KEY;
  const e = String(email || '').trim().toLowerCase();
  if (!serviceKey || !e) return true;
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/internal_team_members?email=ilike.${encodeURIComponent(e)}&select=status&limit=1`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
    });
    if (!r.ok) return true;
    const rows = await r.json();
    if (!rows.length) return true;
    return rows[0].status !== 'inactive';
  } catch (e) {
    console.error('Internal team member status lookup failed', e);
    return true;
  }
}

// Combines both of the above for call sites that don't already know
// whether an email belongs to an external VA or internal staff (e.g.
// verifyVaToken() below, and the login branch of verifyCode in
// va-session.js) — whichever table actually has a matching row decides
// it, since an email is never in both.
async function accountStillActive(email) {
  const [vaOk, internalOk] = await Promise.all([vaStillActive(email), internalStillActive(email)]);
  return vaOk && internalOk;
}

function mintVaToken(email) {
  const e = String(email).trim().toLowerCase();
  const payload = `va|${e}`;
  const encoded = Buffer.from(payload, 'utf8').toString('base64url');
  return `${encoded}.${sign(payload)}`;
}

// Just the signature/shape check, with no approval-status opinion — the
// email inside a token that's merely pending (not yet approved) is just
// as genuine as an approved one, and va-session.js's 'verify' action
// needs to tell those two apart (keep the token and show a "still
// waiting" screen vs. clear it and go back to login) rather than
// treating them identically the way verifyVaToken() below does.
function verifyVaTokenSignature(token) {
  if (!process.env.SESSION_SECRET || !token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  let payload;
  try { payload = Buffer.from(encoded, 'base64url').toString('utf8'); } catch (e) { return null; }
  if (!payload.startsWith('va|')) return null;
  const email = payload.slice('va|'.length);
  const expected = sign(payload);
  const a = Buffer.from(sig, 'utf8'), b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return null;
  if (!crypto.timingSafeEqual(a, b)) return null;
  return email;
}

// Returns the email if the token is genuine, unaltered, and the account is
// still currently 'approved' in va_accounts; null otherwise. This is what
// actually gates every real VA Dashboard feature (profile, homeFeed,
// games, etc.) — a pending or denied account never gets past this,
// regardless of what 'verify' itself tells the frontend to display.
async function verifyVaToken(token) {
  const email = verifyVaTokenSignature(token);
  if (!email) return null;
  if (!(await vaAccountApproved(email))) return null;
  if (!(await accountStillActive(email))) return null;
  return email;
}

module.exports = {
  mintToken, verifyToken,
  TRAINING_ROLES, mintTrainingToken, verifyTrainingToken,
  mintTeamLeadToken, verifyTeamLeadToken,
  mintPhdToken, verifyPhdToken,
  mintFtToken, verifyFtToken,
  mintVaToken, verifyVaToken, verifyVaTokenSignature, vaAccountApproved,
  vaStillActive, internalStillActive, accountStillActive,
  emailAllowedForBranch, INACTIVE_RETENTION
};
