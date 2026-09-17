// Node-level logic check for api/_session.js — the file every portal's
// login/session verification ultimately runs through. Run directly with
// `node tests/session_logic_check.js` (not part of run-all.js's browser
// suite, since this exercises server-only code with a mocked fetch
// instead of a real Supabase project). Covers the properties that
// actually matter for security: Internal Data's Security Level
// (allowed_branches) is the ONLY source of truth (no hardcoded allowlist
// can override a lowered/removed Security Level — the real bug this
// caught: a demoted account-director could still log in because the old
// hardcoded Set never got un-set), access to one branch never leaks into
// another, a tampered token signature is rejected even for an
// otherwise-allowed email, and someone with no access anywhere is
// rejected outright. Re-run this after touching
// _session.js/*-login.js/verify-*-session.js again.
process.env.SESSION_SECRET = 'test-secret-for-local-check-only';
process.env.SUPABASE_SERVICE_KEY = 'fake-service-key';

// Mock global.fetch to simulate internal_team_members responses without a real DB.
const mockRows = {
  'db-granted@lavaautomation.com': [{ allowed_branches: ['training'] }],
  'db-denied@lavaautomation.com': [{ allowed_branches: [] }],
  'db-all@lavaautomation.com': [{ allowed_branches: ['account-directors', 'training', 'team-leaders'] }],
  'demoted@lavaautomation.com': [{ allowed_branches: ['training'] }], // was account-directors, since lowered to training-only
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

  // verifyToken: DB-granted account-directors access works.
  const dbAllToken = s.mintToken('db-all@lavaautomation.com');
  assert((await s.verifyToken(dbAllToken)) === 'db-all@lavaautomation.com', 'DB-granted account-directors access works via verifyToken');

  // verifyToken: someone with no DB access at all is rejected.
  const strangerToken = s.mintToken('stranger@lavaautomation.com');
  assert((await s.verifyToken(strangerToken)) === null, 'stranger with no access is rejected by verifyToken');

  // verifyToken: lowering someone's Security Level away from account-directors
  // actually revokes account-directors access — no hardcoded Set can override
  // this. This is the exact real-world bug: a Level-1 member moved to
  // training-only could still log in to account-directors.
  const demotedToken = s.mintToken('demoted@lavaautomation.com');
  assert((await s.verifyToken(demotedToken)) === null, 'losing account-directors in Internal Data actually revokes account-directors access');

  // verifyToken: tampered signature is rejected even for an otherwise-allowed email.
  const tampered = dbAllToken.split('.')[0] + '.' + '0'.repeat(64);
  assert((await s.verifyToken(tampered)) === null, 'tampered signature rejected');

  // verifyTrainingToken: DB-granted 'training' branch works for EITHER role.
  const dbGrantedManagerToken = s.mintTrainingToken('db-granted@lavaautomation.com', 'training-manager');
  const dbGrantedTeamToken = s.mintTrainingToken('db-granted@lavaautomation.com', 'training-team');
  assert(!!(await s.verifyTrainingToken(dbGrantedManagerToken)), 'DB-granted training access works for training-manager role');
  assert(!!(await s.verifyTrainingToken(dbGrantedTeamToken)), 'DB-granted training access works for training-team role too (one flag covers both)');

  // verifyTrainingToken: no access at all is rejected.
  const strangerTrainingToken = s.mintTrainingToken('stranger@lavaautomation.com', 'training-manager');
  assert((await s.verifyTrainingToken(strangerTrainingToken)) === null, 'stranger rejected by verifyTrainingToken');

  // verifyTrainingToken: an unknown role is rejected outright, before ever
  // checking Security Level.
  const badRoleToken = s.mintTrainingToken('db-all@lavaautomation.com', 'training-superadmin');
  assert((await s.verifyTrainingToken(badRoleToken)) === null, 'unknown training role is rejected');

  // verifyTeamLeadToken: DB-only, no fallback exists for this branch at all.
  const dbAllTeamLeadToken = s.mintTeamLeadToken('db-all@lavaautomation.com');
  assert((await s.verifyTeamLeadToken(dbAllTeamLeadToken)) === 'db-all@lavaautomation.com', 'DB-granted team-leaders access works');
  const dbGrantedTeamLeadToken = s.mintTeamLeadToken('db-granted@lavaautomation.com'); // only has 'training', not 'team-leaders'
  assert((await s.verifyTeamLeadToken(dbGrantedTeamLeadToken)) === null, 'training-only access does NOT grant team-leaders');

  console.log(process.exitCode ? '\nSOME CHECKS FAILED' : '\nALL CHECKS PASSED');
}
main();
