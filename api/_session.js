/* Shared by google-login.js, verify-session.js, and write.js. Not a route
   itself — Vercel excludes anything under api/ that starts with "_" from
   routing, so this file is only ever require()'d, never requested
   directly.

   Session tokens are a single fixed-length HMAC over a real Google email,
   signed with SESSION_SECRET (private, server-only). Anyone holding a
   valid token has already proven, via a real Google sign-in verified in
   google-login.js, that they control one of the emails in ALLOWED_EMAILS
   — the token just lets the browser skip re-doing that on every reload
   and lets write.js re-check "is this still an allowed email" on every
   write without a database round trip. */
const crypto = require('crypto');

// The only Google accounts allowed into the account-directors portal.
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

// Training Department portals (index.html's "Training department" ->
// Training Manager / Training Team select) — each has its own allowlist,
// checked in training-login.js and re-checked in verify-training-session.js.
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

function mintToken(email) {
  const e = String(email).trim().toLowerCase();
  const encoded = Buffer.from(e, 'utf8').toString('base64url');
  return `${encoded}.${sign(e)}`;
}

// Returns the email if the token is a genuine, unaltered, currently-allowed
// session; null otherwise. Never throws on malformed input.
function verifyToken(token) {
  if (!process.env.SESSION_SECRET || !token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  let email;
  try { email = Buffer.from(encoded, 'base64url').toString('utf8'); } catch (e) { return null; }
  if (!ALLOWED_EMAILS.has(email)) return null;
  const expected = sign(email);
  const a = Buffer.from(sig, 'utf8'), b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return null;
  if (!crypto.timingSafeEqual(a, b)) return null;
  return email;
}

// Training tokens additionally embed which portal (role) they were minted
// for, since the same email can be on one allowlist and not the other —
// e.g. Austin is Training Manager + Training Team, but Gell is Manager
// only. Kept entirely separate from mintToken/verifyToken above so the
// account-directors portal's session handling (also used by write.js on
// every write) is never touched by this.
function mintTrainingToken(email, role) {
  const e = String(email).trim().toLowerCase();
  const payload = `${role}|${e}`;
  const encoded = Buffer.from(payload, 'utf8').toString('base64url');
  return `${encoded}.${sign(payload)}`;
}

// Returns {email, role} if the token is genuine, unaltered, and the email
// is still on that role's allowlist; null otherwise.
function verifyTrainingToken(token) {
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
  const allowedSet = TRAINING_ROLE_EMAILS[role];
  if (!allowedSet || !allowedSet.has(email)) return null;
  const expected = sign(payload);
  const a = Buffer.from(sig, 'utf8'), b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return null;
  if (!crypto.timingSafeEqual(a, b)) return null;
  return { email, role };
}

module.exports = {
  ALLOWED_EMAILS, mintToken, verifyToken,
  TRAINING_ROLE_EMAILS, mintTrainingToken, verifyTrainingToken
};
