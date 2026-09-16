/* Shared by google-login.js, verify-session.js, write.js, and every other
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

   Who's actually allowed into which portal now comes from Internal Data
   (index.html's "Security Level" field on each team member, stored on
   internal_team_members.allowed_branches) — see emailAllowedForBranch()
   below — checked fresh on every login AND every later verification, not
   just once at login time, so revoking someone's access in Internal Data
   takes effect immediately with no code deploy. The ALLOWED_EMAILS /
   TRAINING_MANAGER_EMAILS / TRAINING_TEAM_EMAILS Sets below are what this
   used to run on entirely; they're kept now purely as a fallback (OR'd
   with the Internal Data check) so this migration can't accidentally
   lock out anyone who was already on them — ask to have them removed
   once Internal Data alone is confirmed to cover everyone who needs
   access. */
const crypto = require('crypto');

const SUPABASE_URL = 'https://esjxzcmfxtestkettdyp.supabase.co';

// Legacy fallback for the account-directors portal — see file header.
const ALLOWED_EMAILS = new Set([
  'andy@lavaautomation.com',
  'alicia@lavaautomation.com',
  'karla@lavaautomation.com',
  'gell@lavaautomation.com',
  'niccole@lavaautomation.com',
  'allyza@lavaautomation.com',
  'jonas@lavaautomation.com',
  'martin@lavaautomation.com'
]);

// Legacy fallback for the Training Department portals — see file header.
// index.html's "Training Department" branch grants both sub-roles at
// once (see emailAllowedForBranch/'training' below), so these two Sets
// are only consulted together now, never per-role.
const TRAINING_MANAGER_EMAILS = new Set([
  'jonas@lavaautomation.com',
  'alicia@lavaautomation.com',
  'karla@lavaautomation.com',
  'niccole@lavaautomation.com',
  'andy@lavaautomation.com',
  'austin@lavaautomation.com',
  'gell@lavaautomation.com',
  'allyza@lavaautomation.com'
]);
const TRAINING_TEAM_EMAILS = new Set([
  'jonas@lavaautomation.com',
  'alicia@lavaautomation.com',
  'karla@lavaautomation.com',
  'niccole@lavaautomation.com',
  'andy@lavaautomation.com',
  'shandyl.s@lavaautomation.com',
  'leo@lavaautomation.com',
  'au@lavaautomation.com',
  'austin@lavaautomation.com'
]);
const TRAINING_ROLE_EMAILS = {
  'training-manager': TRAINING_MANAGER_EMAILS,
  'training-team': TRAINING_TEAM_EMAILS
};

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
    const r = await fetch(`${SUPABASE_URL}/rest/v1/internal_team_members?email=ilike.${encodeURIComponent(e)}&select=allowed_branches`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
    });
    if (!r.ok) return false;
    const rows = await r.json();
    return (rows || []).some(row => Array.isArray(row.allowed_branches) && row.allowed_branches.includes(branch));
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
// someone currently allowed into the account-directors portal (Internal
// Data's Security Level, or the legacy ALLOWED_EMAILS fallback); null
// otherwise. Never throws on malformed input.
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
  const allowed = ALLOWED_EMAILS.has(email) || await emailAllowedForBranch(email, 'account-directors');
  if (!allowed) return null;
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
// email is still allowed into the Training Department (Internal Data's
// Security Level, or the legacy per-role Sets as a fallback); null
// otherwise.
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
  const expected = sign(payload);
  const a = Buffer.from(sig, 'utf8'), b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return null;
  if (!crypto.timingSafeEqual(a, b)) return null;
  const legacySet = TRAINING_ROLE_EMAILS[role];
  const allowed = (legacySet && legacySet.has(email)) || await emailAllowedForBranch(email, 'training');
  if (!allowed) return null;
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

module.exports = {
  ALLOWED_EMAILS, mintToken, verifyToken,
  TRAINING_ROLE_EMAILS, mintTrainingToken, verifyTrainingToken,
  mintTeamLeadToken, verifyTeamLeadToken,
  emailAllowedForBranch
};
