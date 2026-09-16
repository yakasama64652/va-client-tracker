// Node-level logic check for api/_session.js — the file every portal's
// login/session verification ultimately runs through. Run directly with
// `node tests/session_logic_check.js` (not part of run-all.js's browser
// suite, since this exercises server-only code with a mocked fetch
// instead of a real Supabase project). Covers the properties that
// actually matter for security: the legacy allowlist Sets still work as
// a fallback, Internal Data's Security Level (allowed_branches) grants
// access on its own even for someone never on a legacy list, access to
// one branch never leaks into another, a tampered token signature is
// rejected even for an otherwise-allowed email, and someone with no
// access anywhere is rejected outright. Re-run this after touching
// _session.js/*-login.js/verify-*-session.js again.
process.env.SESSION_SECRET = 'test-secret-for-local-check-only';
process.env.SUPABASE_SERVICE_KEY = 'fake-service-key';

// Mock global.fetch to simulate internal_team_members responses without a real DB.
const mockRows = {
  'legacy-only@lavaautomation.com': null, // not in DB at all -> relies on legacy Set fallback
  'db-granted@lavaautomation.com': [{ allowed_branches: ['training'] }],
  'db-denied@lavaautomation.com': [{ allowed_branches: [] }],
  'db-all@lavaautomation.com': [{ allowed_branches: ['account-directors', 'training', 'team-leaders'] }],
};
global.fetch = async (url) => {
  const m = /email=ilike\.([^&]+)/.exec(url);
  const email = decodeURIComponent(m[1]);
  const rows = mockRows[email] || [];
  return { ok: true, json: async () => rows };
};

async function main() {
  delete require.cache[require.resolve('../api/_session')];
  const s = require('../api/_session');
  const assert = (cond, msg) => { if (!cond) { console.error('FAIL:', msg); process.exitCode = 1; } else { console.log('ok:', msg); } };

  // emailAllowedForBranch: direct DB checks.
  assert((await s.emailAllowedForBranch('db-granted@lavaautomation.com', 'training')) === true, 'db-granted allowed for training');
  assert((await s.emailAllowedForBranch('db-granted@lavaautomation.com', 'account-directors')) === false, 'db-granted NOT allowed for account-directors');
  assert((await s.emailAllowedForBranch('db-denied@lavaautomation.com', 'training')) === false, 'db-denied not allowed for anything');
  assert((await s.emailAllowedForBranch('db-all@lavaautomation.com', 'team-leaders')) === true, 'db-all allowed for team-leaders');
  assert((await s.emailAllowedForBranch('unknown@lavaautomation.com', 'training')) === false, 'unknown email not allowed');

  // verifyToken: legacy Set fallback still works for andy (in ALLOWED_EMAILS, not in mock DB).
  const andyToken = s.mintToken('andy@lavaautomation.com');
  assert((await s.verifyToken(andyToken)) === 'andy@lavaautomation.com', 'legacy ALLOWED_EMAILS still works via verifyToken');

  // verifyToken: DB-granted account-directors access works even if NOT in legacy Set.
  const dbAllToken = s.mintToken('db-all@lavaautomation.com');
  assert((await s.verifyToken(dbAllToken)) === 'db-all@lavaautomation.com', 'DB-granted account-directors access works via verifyToken');

  // verifyToken: someone with NEITHER legacy nor DB access is rejected.
  const strangerToken = s.mintToken('stranger@lavaautomation.com');
  assert((await s.verifyToken(strangerToken)) === null, 'stranger with no access is rejected by verifyToken');

  // verifyToken: tampered signature is rejected even for an otherwise-allowed email.
  const tampered = andyToken.split('.')[0] + '.' + '0'.repeat(64);
  assert((await s.verifyToken(tampered)) === null, 'tampered signature rejected');

  // verifyTrainingToken: legacy per-role Set still works.
  const jonasTrainingToken = s.mintTrainingToken('jonas@lavaautomation.com', 'training-manager');
  const jonasResult = await s.verifyTrainingToken(jonasTrainingToken);
  assert(jonasResult && jonasResult.email === 'jonas@lavaautomation.com' && jonasResult.role === 'training-manager', 'legacy training-manager Set still works');

  // verifyTrainingToken: DB-granted 'training' branch works for EITHER role, even without being on the legacy per-role Set.
  const dbGrantedManagerToken = s.mintTrainingToken('db-granted@lavaautomation.com', 'training-manager');
  const dbGrantedTeamToken = s.mintTrainingToken('db-granted@lavaautomation.com', 'training-team');
  assert(!!(await s.verifyTrainingToken(dbGrantedManagerToken)), 'DB-granted training access works for training-manager role');
  assert(!!(await s.verifyTrainingToken(dbGrantedTeamToken)), 'DB-granted training access works for training-team role too (one flag covers both)');

  // verifyTrainingToken: no access at all is rejected.
  const strangerTrainingToken = s.mintTrainingToken('stranger@lavaautomation.com', 'training-manager');
  assert((await s.verifyTrainingToken(strangerTrainingToken)) === null, 'stranger rejected by verifyTrainingToken');

  // verifyTeamLeadToken: brand new capability, DB-only (no legacy fallback).
  const dbAllTeamLeadToken = s.mintTeamLeadToken('db-all@lavaautomation.com');
  assert((await s.verifyTeamLeadToken(dbAllTeamLeadToken)) === 'db-all@lavaautomation.com', 'DB-granted team-leaders access works');
  const dbGrantedTeamLeadToken = s.mintTeamLeadToken('db-granted@lavaautomation.com'); // only has 'training', not 'team-leaders'
  assert((await s.verifyTeamLeadToken(dbGrantedTeamLeadToken)) === null, 'training-only access does NOT grant team-leaders');
  const andyTeamLeadToken = s.mintTeamLeadToken('andy@lavaautomation.com'); // in legacy ALLOWED_EMAILS but that's account-directors only, and not in mock DB at all
  assert((await s.verifyTeamLeadToken(andyTeamLeadToken)) === null, 'legacy account-directors Set does NOT grant team-leaders (no fallback exists for this branch)');

  console.log(process.exitCode ? '\nSOME CHECKS FAILED' : '\nALL CHECKS PASSED');
}
main();
