/* Combined signup + login + session-verification endpoint for the VA
   Dashboard portal (VADashboard.html) — one file covering all actions,
   same function-conservation pattern as teamlead-session.js /
   google-login.js / training-login.js: Vercel's Hobby plan caps this
   project at 12 serverless functions per deployment, so a VA's whole
   auth lifecycle lives in one file instead of several.

   Unlike every other portal in this app, VAs do NOT sign in with Google —
   many VAs' work e-mail isn't a Google account at all (e.g. a Microsoft
   365 mailbox), so Google Sign-In would lock them out entirely. Instead
   this is a stateless 6-digit e-mail code: the VA types their work
   e-mail, gets a code, and types it back. The code itself is never
   stored anywhere — it's an HMAC of (e-mail + current 10-minute time
   window) keyed by SESSION_SECRET, recomputed and compared on verify
   (see codeForWindow()/isValidCode()). That avoids needing any new
   database table just to hold short-lived codes, at the cost of no
   server-side attempt-rate-limiting beyond the 10-minute (plus one
   window of grace) expiry — acceptable for this internal tool, but
   worth knowing if this ever needs to be hardened further.

   POST body `{ action: 'submitSignup', email }`: sign-up with no code.
   Runs the same eligibility check as requestCode (below), rejects if a
   va_accounts row already exists (pending/approved/denied messaging),
   otherwise inserts a 'pending' row and emails the admin (ANDY_EMAIL)
   so the signup doesn't go unnoticed — mirrors request-access.js's
   "pending, needs a human to approve" flow, but for VAs, reviewed from
   the Fulfillment Team portal. Deliberately returns NO token: nothing
   proved this person owns the address, so minting one here would let
   anyone who typed a co-worker's e-mail inherit that account the moment
   it's approved. Admin review is what vets the request instead, and the
   VA signs in with a normal login code once approved.

   POST body `{ action: 'requestCode', email }` (login only): checks the
   e-mail's eligibility first (see checkVaEligibility()) — an
   @lavaautomation.com address (LAVA Automation's own staff) is checked
   against Internal Data's team directory, every other address against
   agency_vas (the main dashboard's own Virtual Assistants records); only
   a match can request a code, anyone else gets a rejection message
   tailored to which directory they should have been in. Also requires an
   existing, approved va_accounts row. Once those checks pass, e-mails
   the current code to that address.

   POST body `{ action: 'verifyCode', email, code }` (login only):
   recomputes the expected code and compares it (timingSafeEqual) against
   what was submitted, then checks va_accounts for that email's current
   status before minting a session token.

   POST body `{ action: 'profile', token }`: returns the signed-in
   account's own record for the post-login homepage — an
   @lavaautomation.com sign-in gets their Internal Data record (name,
   photo, designation) via findInternalProfile(), everyone else gets
   their Agency Accountability record (name, photo, check-in status,
   etc.) via findVaProfile(). Either way the photo shown is the exact
   same one an admin uploads for them elsewhere in the app, not a
   separate upload of its own. Also returns `isAdmin` and this account's
   own `followers`/`following` counts (va_follows).

   POST body `{ action: 'updateNickname', token, nickname }`: any
   signed-in account can set/clear their own nickname (saved to
   internal_team_members or agency_vas, whichever this account's profile
   actually comes from — see saveNickname()). createHomePost() prefers it
   over the account's real name when it's set, for anyone's posts now
   that posting is open to every VA.

   POST body `{ action: 'homeFeed', token }`: returns this viewer's Home
   feed (va_home_posts, newest first, capped at 50) — NOT every post in
   the table. Posting is open to any signed-in VA (see createPost below),
   so what a viewer actually sees is: every admin's posts (company
   announcements — author_is_admin was true when they posted, see
   createHomePost()), every current internal team member's posts (any
   @lavaautomation.com row in internal_team_members, not just the ones
   flagged as VA Dashboard admins — see isInternalTeamMember()), the
   viewer's own posts, and posts from anyone the viewer follows (va_follows
   — see fetchFollowing()/toggleFollow()). A viewer who is themselves a
   current internal team member skips all of that filtering and sees the
   entire feed, admin or VA, including posts made before they ever joined —
   both checks are evaluated live against the current roster, not a
   snapshot taken at post time. Everyone else's posts are simply filtered
   out before the 50-cap is applied (see fetchRawHomePosts()/filterHomePosts()). Each post carries the author's e-mail
   (so a viewer's own posts can be picked out for the edit/delete icons),
   `authorIsAdmin` (for the "Company Update" badge), a snapshot of their
   photo at post time, `updatedAt` (set once edited), this viewer's own
   reactionCount/reacted for the heart button, and — for a poll post —
   a `poll` object (`options`, `counts` keyed by option index, `total`,
   and this viewer's own `myVote`, or null if they haven't voted).

   POST body `{ action: 'createPost', token, body, pollOptions?, feeling?, photo? }`:
   publishes a new post to the feed — any signed-in VA, not just admins
   (isVaDashboardAdmin() is still checked, just to stamp author_is_admin
   on the row rather than to gate posting at all). Optional `pollOptions`
   (an array of 2-6 strings) turns it into a poll; anything else is
   silently dropped as a plain text post. `feeling` is an optional
   Facebook-style mood tag (a single display-ready string like "😊 happy",
   purely decorative — never affects visibility); `photo` is an optional
   `data:image/...` URI, compressed client-side the same way every other
   photo in this app is, with no Supabase Storage bucket. At least one of
   body/feeling/photo must be present — same as Facebook, a post can be
   just a photo or just a feeling with no text, but not completely empty.
   The post stores a snapshot of the poster's current name/nickname and
   photo rather than looking them
   up live on every read.

   POST body `{ action: 'votePoll', token, postId, optionIndex }`: casts
   (or changes) the signed-in account's vote on a poll post — one vote
   per (post, voter), upserted via castPollVote(). Returns the refreshed
   tally.

   POST body `{ action: 'updatePost', token, postId, body }` /
   `{ action: 'deletePost', token, postId }`: edits or deletes a post —
   only the account whose e-mail matches that post's author_email
   (enforced in the query itself, not just checked beforehand — see
   updateHomePost()/deleteHomePost()).

   POST body `{ action: 'searchUsers', token, query }`: finds approved
   VA Dashboard accounts (va_accounts, status='approved') whose name or
   e-mail matches `query`, excluding the searcher — see searchUsers().
   Each result carries its current name/photo (resolved live, not from
   the va_accounts snapshot), `isAdmin`, and whether the searcher already
   follows them.

   POST body `{ action: 'followUser', token, targetEmail }`: toggles
   whether the signed-in account follows `targetEmail` (va_follows — see
   toggleFollow()). Determines whose posts show up in the follower's Home
   feed, same as Instagram's follow model. A new follow (never an
   unfollow) drops a `type:'follow'` notification for the target.

   POST body `{ action: 'listFollows', token, targetEmail?, kind }`: the
   names and photos behind a Followers/Following count (Facebook-style),
   `kind` one of 'followers'/'following'. `targetEmail` defaults to the
   signed-in account itself; each result also carries `following`
   (does the *viewer* follow this person) and `isSelf` (is this row the
   viewer's own account, which can legitimately appear in someone else's
   list — the frontend uses it to skip rendering a Follow-yourself
   button).

   POST body `{ action: 'viewProfile', token, targetEmail }`: the one
   place following stops being purely additive (Home feed posts are
   never private) — `targetEmail`'s own post history is only shown in
   full to themselves, to a VA Dashboard admin, to any current internal
   team member (either viewing or being viewed — see isInternalTeamMember()),
   or to a viewer who has a *mutual* follow with them (both follow each
   other); everyone else only sees that account's admin-authored posts, if
   any (same ones that would already show on Home regardless of following).
   Also returns the
   target's profile (name/photo/position, same shape as 'profile'),
   `isAdmin`, `followers`/`following` counts, `isFollowing` (does the
   viewer follow them)/`followsYou` (do they follow the viewer back), and
   `morePostsHidden` (true if posts exist beyond what this viewer is
   allowed to see, for a "follow each other to see more" prompt).

   POST body `{ action: 'reactPost', token, postId }`: toggles the
   signed-in account's own heart on a post — any signed-in account, not
   just admins. A second call un-reacts. Reacting (never un-reacting)
   drops a notification for that post's author, skipped if you're
   reacting to your own post (see toggleReaction()).

   POST body `{ action: 'notifications', token }`: returns the signed-in
   account's own notifications (va_notifications), newest first, each
   with a `type` ('reaction' or 'follow'), the acting account's e-mail
   (`actorEmail`, for linking to their profile) and name, and a `read`
   flag. A 'follow' notification has no `postId`/`postSnippet` — those
   only apply to 'reaction'.

   POST body `{ action: 'markNotificationsRead', token }`: marks all of
   the signed-in account's currently-unread notifications read — called
   when the notification bell's dropdown is opened, same pattern as a
   social feed's "seen" state.


   POST body `{ action: 'gameLeaderboard', token, game }`: returns the
   top 10 scores for one of the Insurance Games (va_game_scores, one row
   per (game, player) — their personal best, not a full attempt history)
   plus this viewer's own best (`myScore`, null if they haven't played).
   `game` must be one of GAME_SLUGS — the same slugs VADashboard.html's
   own GAMES object uses. The games themselves run in a sandboxed
   same-origin iframe with no Supabase access or auth token of their
   own, so VADashboard.html relays this over postMessage (see its
   'message' listener) rather than the game calling this API directly.

   POST body `{ action: 'submitGameScore', token, game, score }`: records
   a finished playthrough — but only overwrites that (game, player)'s row
   if `score` beats their existing best (see submitGameScore()), so the
   leaderboard always reflects everyone's best run, never a worse retry.
   Returns the refreshed top-10 alongside the usual `ok`, so
   VADashboard.html can relay one response back to the iframe covering
   both "did this count as a new best" and "here's the current board."
   Self-reported by client-side game code, same trust model as every
   other "the frontend says so" value in this app — acceptable for an
   internal morale feature, not something worth a server-side replay of
   each game's logic just to verify.

   POST body `{ action: 'farmSimLoad', token }` / `{ action: 'farmSimSave',
   token, state }`: Sunnyside Farm's persistent save (va_farm_sim_state,
   one jsonb row per player — see fetchFarmSimState()/saveFarmSimState()).
   Load returns `state: null` for a first-time player, not an error; save
   always upserts the player's COMPLETE current state, never a partial
   patch (PostgREST's merge-duplicates replaces the whole jsonb value, not
   individual keys inside it). Same sandboxed-iframe/postMessage relay as
   the leaderboard actions above, not called by the game directly.

   POST body `{ action: 'budgetLoad', token }` / `{ action: 'budgetSave',
   token, state }`: the Budget tab's persistent save (va_budget_state, one
   jsonb row per VA — see fetchBudgetState()/saveBudgetState()). Load
   returns `state: null` for a first-time user, not an error — the client
   seeds its own default categories in that case. Save always upserts the
   VA's COMPLETE current state, never a partial patch, same reasoning as
   farmSimSave above. Called directly from VADashboard.html (no iframe/
   postMessage relay — the Budget tab is native dashboard content, not an
   embedded game).

   POST body `{ action: 'logClientError', message, stack?, page?, url?, line?,
   col?, email? }`: VADashboard.html's window.onerror/unhandledrejection
   handlers report here (see logClientError() above, va_client_error_log
   table) so bugs are visible without a VA noticing and reporting them.
   Deliberately NOT gated on verifyVaToken — the pre-login code-entry
   screen has no token yet and is exactly the kind of place a bug would
   otherwise go unseen. `email` is whatever the client already has locally,
   unverified — fine for a diagnostic log, never used to authorize
   anything. No in-app viewer yet; read rows directly in the Supabase
   table editor.

   POST body `{ action: 'chatConversations', token }` / `{ action:
   'chatHistory', token, withEmail }` / `{ action: 'chatSend', token,
   toEmail, body }` / `{ action: 'chatMarkRead', token, withEmail }` /
   `{ action: 'chatDeleteConversation', token, withEmail }`: the
   floating Messenger-style chat widget (va_messages, one row per message —
   see fetchChatConversations()/fetchChatThread()/insertChatMessage()
   above). This is the only read/write path for message history — the
   client's anon-key Supabase connection is used purely to *subscribe* to
   Realtime Broadcast for instant delivery, which never touches this table,
   so there is no client-side RLS policy to get right (this app's VA
   identity is a custom HMAC token, not a real Supabase Auth session, so
   `auth.uid()`-based RLS isn't available without one). chatSend fires a
   Broadcast to both the sender's and recipient's channel (see
   deriveChatChannel()) right after the row lands, so an open chat window
   updates immediately; chatConversations/chatHistory remain the source of
   truth for anything the client missed (reload, a second device, a dropped
   socket). chatDeleteConversation is Messenger-style: it only hides the
   thread from the VA who deleted it (va_chat_clears — a per-viewer "hide
   anything at or before this timestamp" cursor, see fetchChatClear()),
   never the other participant's copy, and a new message after that
   cursor naturally brings the conversation back for them.

   POST body `{ action: 'verify', token }`: re-checks a previously minted
   token's signature and that account's *current* va_accounts status —
   called on every VADashboard.html load, so a later Deny takes effect
   immediately rather than only at next sign-in. Replies one of three
   ways: `{ok:true, email}` once approved; `{ok:false, pending:true}`
   for a still-pending signup (the frontend keeps the token and shows a
   waiting screen instead of signing out); or plain `{ok:false}` for
   anything else (denied, no account, bad signature — token cleared,
   back to the sign-in form). Only the first of these ever grants real
   access; every other action still independently re-checks via
   verifyVaToken(). */
const crypto = require('crypto');
const { mintVaToken, verifyVaToken, verifyVaTokenSignature, vaStillActive, internalStillActive, accountStillActive, emailAllowedForBranch, verifyPhdToken, vaAccountApproved, INACTIVE_RETENTION } = require('./_session');
const { sendMail } = require('./_mail');

const SUPABASE_URL = 'https://esjxzcmfxtestkettdyp.supabase.co';
// Used only to address the new-signup notification e-mail (see
// 'requestCode' below) — who actually gets VA Dashboard admin rights is
// no longer hardcoded here, see isVaDashboardAdmin().
const ANDY_EMAIL = 'andy@lavaautomation.com';

// Mirrors Main Branch's own "Security Level" admin model (see
// api/_session.js's emailAllowedForBranch doc comment): whoever has
// internal_team_members.allowed_branches containing 'va-dashboard' — set
// via Internal Data's Edit Team Member > Allowed Branch(es) > "VA
// Dashboard" checkbox — can post to the company feed. Only an
// @lavaautomation.com account can ever have that row, so agency VAs are
// never even queried.
async function isVaDashboardAdmin(email) {
  return email.endsWith(INTERNAL_DOMAIN) && emailAllowedForBranch(email, 'va-dashboard');
}
const CODE_STEP_MS = 10 * 60 * 1000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INTERNAL_DOMAIN = '@lavaautomation.com';

function escHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function codeForWindow(email, windowIndex) {
  const h = crypto.createHmac('sha256', process.env.SESSION_SECRET).update(`${email}:${windowIndex}`).digest();
  return String(h.readUInt32BE(0) % 1000000).padStart(6, '0');
}
function currentCode(email) {
  return codeForWindow(email, Math.floor(Date.now() / CODE_STEP_MS));
}
// Accepts the current window plus the previous one, so a code e-mailed
// right before a 10-minute boundary still has a full 10 minutes of
// real-world validity instead of sometimes expiring in a few seconds.
function isValidCode(email, submitted) {
  const sub = Buffer.from(String(submitted || '').trim());
  const w = Math.floor(Date.now() / CODE_STEP_MS);
  return [w, w - 1].some(windowIndex => {
    const buf = Buffer.from(codeForWindow(email, windowIndex));
    return buf.length === sub.length && crypto.timingSafeEqual(buf, sub);
  });
}

// Wrong-code lockout for verifyCode. A sign-in code is only 6 digits, so
// without a limit someone could keep guessing a VA's code until one hit.
// After LOGIN_MAX_FAILS wrong codes within LOGIN_FAIL_WINDOW_MIN minutes,
// that e-mail is locked for LOGIN_LOCK_MIN minutes (even a correct code
// is refused while locked). A successful sign-in clears the counter.
// Counts live in Supabase (va_login_attempts table + va_login_fail()
// function, service-role only), not in memory, because each serverless
// instance has its own memory; the increment is one atomic upsert in
// va_login_fail() so parallel guesses can't slip past the limit.
// If that table/function is missing or Supabase errors, these fail open
// (log and allow) so a database hiccup can never lock every VA out.
const LOGIN_MAX_FAILS = 5;
const LOGIN_FAIL_WINDOW_MIN = 15;
const LOGIN_LOCK_MIN = 15;
async function loginLockedMinutes(serviceKey, email) {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/va_login_attempts?email=eq.${encodeURIComponent(email)}&select=locked_until&limit=1`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
    });
    if (!r.ok) { console.error('va_login_attempts read failed', r.status); return 0; }
    const rows = await r.json();
    const until = Array.isArray(rows) && rows[0] && rows[0].locked_until ? Date.parse(rows[0].locked_until) : 0;
    return until > Date.now() ? Math.ceil((until - Date.now()) / 60000) : 0;
  } catch (e) { console.error('va_login_attempts read failed', e); return 0; }
}
async function recordLoginFail(serviceKey, email) {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/va_login_fail`, {
      method: 'POST',
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_email: email, p_max: LOGIN_MAX_FAILS, p_window_minutes: LOGIN_FAIL_WINDOW_MIN, p_lock_minutes: LOGIN_LOCK_MIN })
    });
    if (!r.ok) { console.error('va_login_fail rpc failed', r.status); return 0; }
    const rows = await r.json();
    const until = Array.isArray(rows) && rows[0] && rows[0].lock_until ? Date.parse(rows[0].lock_until) : 0;
    return until > Date.now() ? Math.ceil((until - Date.now()) / 60000) : 0;
  } catch (e) { console.error('va_login_fail rpc failed', e); return 0; }
}
async function clearLoginFails(serviceKey, email) {
  try {
    await fetch(`${SUPABASE_URL}/rest/v1/va_login_attempts?email=eq.${encodeURIComponent(email)}`, {
      method: 'DELETE',
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Prefer: 'return=minimal' }
    });
  } catch (e) { console.error('va_login_attempts clear failed', e); }
}
function lockedMessage(mins) {
  return `Too many incorrect codes. For your security, sign-in for this e-mail is paused for ${mins} minute${mins === 1 ? '' : 's'}. Please try again then.`;
}
// Cross-app single sign-on bridge into the separately owned/hosted SOP
// portal (lava-insurance-sop-portal.vercel.app — its own Supabase
// project, its own Vercel account, a real Supabase Auth login, nothing
// shared with this app). SOP_SSO_SECRET is deliberately its OWN env var,
// never SESSION_SECRET: that other codebase/team needs to know this
// secret too (to verify the token on their end), so it must never be the
// same key that signs every other VA Dashboard session token — a leak on
// their side would otherwise compromise sign-in here too.
//
// Payload shape (base64url-encoded JSON `{email, iat}`, signed over the
// *encoded* string) and the field name `iat` ("issued at", not an
// expiry) are dictated by the SOP portal's own verifier, not a choice
// made here — it checks freshness itself against its own window (as of
// 2026-10-08, ~180s, loosened from an initial 60s to tolerate a cold
// cross-origin iframe boot — that number lives entirely on their side,
// never hardcoded here) rather than trusting a self-reported expiry,
// which is also why this must be minted right when the VA clicks
// through, never cached or pre-generated.
// `isAdmin` rides inside the signed payload, not a separate query param —
// a plain `&admin=true` tacked onto the URL could be typed in by anyone,
// but this value is only trustworthy because it's covered by the same
// signature as the e-mail. Whether the SOP portal's own backend actually
// honors it (its own admin model is entirely separate from this app's)
// is up to that side.
function mintSopSsoToken(email, isAdmin) {
  const payload = Buffer.from(JSON.stringify({ email, isAdmin: !!isAdmin, iat: Date.now() })).toString('base64url');
  const sig = crypto.createHmac('sha256', process.env.SOP_SSO_SECRET).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

async function findVaAccount(serviceKey, email) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_accounts?email=ilike.${encodeURIComponent(email)}&select=*`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return [];
  return r.json();
}

// Access (both requesting a code and completing signup/login with one) is
// only open to VAs the main dashboard already tracks (the agency_vas
// table, one row per VA under an agency in Agency Accountability) —
// otherwise anyone could type in an arbitrary e-mail and request a code.
// Checked by e-mail only, and also used to pull the VA's on-file name for
// the new va_accounts row (so signup no longer needs to ask for it).
async function findMainVaByEmail(serviceKey, email) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/agency_vas?email=ilike.${encodeURIComponent(email)}&select=id,name&limit=1`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return null;
  const rows = await r.json();
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

// An @lavaautomation.com address belongs to LAVA Automation's own staff,
// not a VA, so it's never going to be in agency_vas — checked against
// Internal Data's own team directory instead.
async function findInternalTeamMemberByEmail(serviceKey, email) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/internal_team_members?email=ilike.${encodeURIComponent(email)}&select=id,name&limit=1`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return null;
  const rows = await r.json();
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

// Broader than isVaDashboardAdmin() — any row at all in internal_team_members
// (LAVA's own staff), regardless of the narrower "VA Dashboard" Allowed
// Branches checkbox. Per Andy's call, ordinary internal-team visibility in
// the Home feed shouldn't be gated behind that admin-only flag: every
// internal team member's posts should read like a company update to every
// VA, and every internal team member should see the *entire* feed (not just
// admins/self/follows) — including posts made before this rule existed,
// since both checks below are evaluated live against the current roster
// rather than a snapshot taken at post time.
async function isInternalTeamMember(serviceKey, email) {
  return !!(await findInternalTeamMemberByEmail(serviceKey, email));
}
// Batched version of isInternalTeamMember() for a list of post authors —
// one query instead of one per row. Only @lavaautomation.com addresses are
// ever checked; VAs' own agency e-mails are filtered out up front since
// they can never match.
async function fetchInternalTeamEmailSet(serviceKey, emails) {
  const candidates = Array.from(new Set(emails.filter(e => e.endsWith(INTERNAL_DOMAIN))));
  if (!candidates.length) return new Set();
  const emailList = candidates.map(e => `"${e}"`).join(',');
  const r = await fetch(`${SUPABASE_URL}/rest/v1/internal_team_members?email=in.(${emailList})&select=email`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return new Set();
  const rows = await r.json();
  return new Set(rows.map(row => String(row.email || '').toLowerCase()));
}

// Gates every requestCode/verifyCode call (both signup and login): an
// @lavaautomation.com e-mail is checked against Internal Data's team
// directory (with its own rejection message, since "not on file as a
// Virtual Assistant" would be confusing for LAVA's own staff), every
// other e-mail is checked against agency_vas as before. Returns the name
// on file either way, for the new va_accounts row on signup.
async function checkVaEligibility(serviceKey, email) {
  if (email.endsWith(INTERNAL_DOMAIN)) {
    const member = await findInternalTeamMemberByEmail(serviceKey, email);
    if (!member) {
      return { ok: false, error: 'This e-mail isn’t on file as one of LAVA Internal Teams. Please reach out to the LAVA team admin for assistance.' };
    }
    // Same treatment as the external-VA branch below: a member tagged
    // Inactive in Internal Data's own Status field can't request a code
    // either, with verifyVaToken() as the backstop for an already-open
    // session.
    if (!(await internalStillActive(email))) {
      return { ok: false, error: 'This account is no longer active. Contact your admin if you believe this is a mistake.' };
    }
    return { ok: true, name: member.name || '' };
  }
  const va = await findMainVaByEmail(serviceKey, email);
  if (!va) {
    return { ok: false, error: 'This e-mail isn’t on file as one of LAVA Automation’s Virtual Assistants. Please reach out to the LAVA team for assistance.' };
  }
  // A VA tagged Terminated/Resigned/AWOL in Main Dashboard's Retention
  // field can no longer request a code at all (covers both login and
  // signup) — verifyVaToken() also re-checks this on every later request
  // as a backstop, but rejecting here gives an honest message right at
  // sign-in instead of a confusing bounce right after.
  if (!(await vaStillActive(email))) {
    return { ok: false, error: 'This VA account is no longer active. Contact your admin if you believe this is a mistake.' };
  }
  return { ok: true, name: va.name || '' };
}

// Full profile for the VA Dashboard homepage — the same Agency
// Accountability record findMainVaByEmail() checks against, just with
// every field that page actually displays, including photoUrl (so a VA
// sees the exact same photo an admin uploaded for them on the main
// dashboard) and the owning agency's name (a separate lookup, since
// agency_vas only stores agency_id).
async function findVaProfile(serviceKey, email) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/agency_vas?email=ilike.${encodeURIComponent(email)}&select=name,photoUrl,nickname,checkinStatus,typeOfVa,startDate,nextCheckin,retention,status,agency_id&limit=1`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return null;
  const rows = await r.json();
  if (!Array.isArray(rows) || !rows.length) return null;
  const va = rows[0];
  let agencyName = '';
  if (va.agency_id) {
    const ar = await fetch(`${SUPABASE_URL}/rest/v1/agency_accountability?id=eq.${encodeURIComponent(va.agency_id)}&select=agency`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
    });
    if (ar.ok) {
      const arows = await ar.json();
      if (Array.isArray(arows) && arows.length) agencyName = arows[0].agency || '';
    }
  }
  delete va.agency_id;
  return { kind: 'va', ...va, agencyName };
}

// Lightweight version of findVaProfile() for callers that never show the
// owning agency's name — displayNameFor() and createHomePost() only
// ever need name/photo/nickname, so they'd otherwise pay for
// findVaProfile()'s extra agency_accountability round trip for nothing.
async function findVaBasicProfile(serviceKey, email) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/agency_vas?email=ilike.${encodeURIComponent(email)}&select=name,photoUrl,nickname&limit=1`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return null;
  const rows = await r.json();
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

// Profile for an @lavaautomation.com sign-in — LAVA Automation's own
// staff, not a VA, so their homepage pulls from Internal Data's own
// record instead of agency_vas: the same photo an admin uploads for them
// there, and their designation as their "position" (Others falls back to
// its own free-text designation_other, same as Internal Data's own card
// does). kind:'internal' tells the front end to render the simpler
// name/e-mail/position layout instead of the VA one.
async function findInternalProfile(serviceKey, email) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/internal_team_members?email=ilike.${encodeURIComponent(email)}&select=name,photo_url,nickname,designation,designation_other,status&limit=1`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return null;
  const rows = await r.json();
  if (!Array.isArray(rows) || !rows.length) return null;
  const row = rows[0];
  const position = row.designation === 'Others' ? (row.designation_other || 'Others') : (row.designation || '');
  return { kind: 'internal', name: row.name || '', photoUrl: row.photo_url || '', nickname: row.nickname || '', position, status: row.status || 'active' };
}

// Saves a nickname to whichever table this account's profile actually
// comes from — internal_team_members for @lavaautomation.com,
// agency_vas for everyone else — same domain split used throughout this
// file. An empty string clears it back to showing the real name.
async function saveNickname(serviceKey, email, nickname) {
  const table = email.endsWith(INTERNAL_DOMAIN) ? 'internal_team_members' : 'agency_vas';
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${table}?email=ilike.${encodeURIComponent(email)}`, {
    method: 'PATCH',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal'
    },
    body: JSON.stringify({ nickname })
  });
  if (!r.ok) {
    const text = await r.text().catch(() => '');
    throw new Error(text || 'Could not save nickname.');
  }
}

// Home feed — any signed-in VA can post (open posting), but a viewer
// only sees: every admin's posts (company announcements, always
// visible), their own posts, and posts from people they follow. Fetched
// as the newest 200 raw rows then filtered in JS against author_is_admin
// (a snapshot taken at post time — see createHomePost — so a later
// admin-status change never retroactively changes old posts' visibility)
// and the viewer's own follow list, before trimming back to 50. RLS on
// va_home_posts has no policies at all — every read and write here goes
// through this server with the service-role key, never a direct client
// Supabase connection, so there's nothing for a policy to gate.
// Split into a fetch and a pure filter (rather than one function that
// fetches the posts *and* the viewer's following list) so the homeFeed
// handler can run this fetch alongside fetchFollowing() instead of
// waiting for one before starting the other — fetching never actually
// depended on following; only the filtering step did.
async function fetchRawHomePosts(serviceKey) {
  // select=* rather than an explicit column list — PostgREST 400s the
  // *entire* request if any named column doesn't exist yet (this bit
  // once already: feeling/photo were added here before their migration
  // had actually been run, which silently emptied the whole feed, not
  // just those two fields). A wildcard select degrades gracefully
  // instead: a column that isn't there yet is simply absent from each
  // row, read as undefined by the mapping code below either way.
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_home_posts?select=*&order=created_at.desc&limit=200`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return [];
  return r.json();
}
// `internalTeamEmails` is the live set of post authors (from this batch)
// who are currently on file in internal_team_members — their posts are
// always visible, same as author_is_admin, regardless of when the post was
// made. `viewerIsInternal` short-circuits the whole filter for an internal
// team viewer: they see every post in the feed, admin or VA, not just
// admins/self/follows (see isInternalTeamMember() above for why).
function filterHomePosts(rows, viewerEmail, following, internalTeamEmails, viewerIsInternal) {
  if (viewerIsInternal) return rows.slice(0, 50);
  const viewer = viewerEmail.toLowerCase();
  return rows.filter(row => {
    const authorEmail = String(row.author_email || '').toLowerCase();
    return row.author_is_admin ||
      internalTeamEmails.has(authorEmail) ||
      authorEmail === viewer ||
      following.has(authorEmail);
  }).slice(0, 50);
}
// A single target's own posts, newest first — used by the 'viewProfile'
// action, same shape as fetchRawHomePosts' rows but never filtered here;
// the caller decides which of them this particular viewer is allowed to
// see (see the 'viewProfile' handler's canSeeAll/mutualFollow check).
async function fetchUserPosts(serviceKey, targetEmail) {
  // select=* — same reasoning as fetchRawHomePosts() above.
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_home_posts?author_email=eq.${encodeURIComponent(targetEmail)}&select=*&order=created_at.desc&limit=50`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return [];
  return r.json();
}
// Everyone `email` follows — gates which non-admin VAs' posts show up in
// their Home feed (admins' own posts and the viewer's own posts always
// show regardless of this list). Also doubles as the "am I already
// following this search result" check and the Profile tab's following
// count.
async function fetchFollowing(serviceKey, email) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_follows?follower_email=ilike.${encodeURIComponent(email)}&select=followed_email`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return new Set();
  const rows = await r.json();
  return new Set(rows.map(row => String(row.followed_email || '').toLowerCase()));
}
async function countFollowers(serviceKey, email) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_follows?followed_email=ilike.${encodeURIComponent(email)}&select=follower_email`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return 0;
  const rows = await r.json();
  return Array.isArray(rows) ? rows.length : 0;
}
// Posting is open to any signed-in VA now, not just admins — author_is_
// admin is stamped at creation time (from isVaDashboardAdmin(), the same
// check that used to gate posting outright) so the frontend can badge a
// post "Company Update" and so filterHomePosts() above can always surface
// it regardless of who's following whom. pollOptions is null for a plain
// text post, or an array of 2-6 option strings for a poll post. feeling
// is a single ready-to-display string ("😊 happy") or null — Facebook-
// style optional mood tag, purely decorative, never affects visibility.
// photo is a data: URI (compressed client-side the same way every other
// photo in this app is, no Supabase Storage bucket) or null.
async function createHomePost(serviceKey, email, text, pollOptions, feeling, photo) {
  // The profile lookup and the admin check don't depend on each other —
  // running them one after another (as this used to) was an avoidable
  // extra round trip on every single post.
  const [profile, authorIsAdmin] = await Promise.all([
    email.endsWith(INTERNAL_DOMAIN) ? findInternalProfile(serviceKey, email) : findVaBasicProfile(serviceKey, email),
    isVaDashboardAdmin(email)
  ]);
  const authorName = (profile && (profile.nickname || profile.name)) || email;
  const authorPhoto = (profile && profile.photoUrl) || null;
  const id = crypto.randomUUID();
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_home_posts`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation'
    },
    body: JSON.stringify([{
      id, author_email: email, author_name: authorName, author_photo: authorPhoto,
      author_is_admin: authorIsAdmin, body: text,
      poll_options: pollOptions && pollOptions.length ? pollOptions : null,
      feeling: feeling || null, photo: photo || null
    }])
  });
  const responseText = await r.text();
  const data = responseText ? JSON.parse(responseText) : null;
  if (!r.ok) throw new Error((data && (data.message || JSON.stringify(data))) || 'Could not save post.');
  const row = Array.isArray(data) ? data[0] : data;
  return {
    id: row.id, authorEmail: row.author_email, authorName: row.author_name, authorPhoto: row.author_photo,
    authorIsAdmin: !!row.author_is_admin, body: row.body, pollOptions: row.poll_options || null,
    feeling: row.feeling || null, photo: row.photo || null,
    createdAt: row.created_at, updatedAt: row.updated_at
  };
}

// Victory Volcano (phd.html) cross-posts an approved nomination/win post
// here so it shows up on every VA's Home feed too, not just inside
// Victory Volcano itself. Always author_is_admin: true (see
// filterHomePosts() above — that's what makes a post visible to every
// viewer regardless of follows/internal-team membership), since a
// company recognition shoutout is inherently company-wide, not scoped to
// whichever PH Director admin happened to click Approve. author_email is
// a synthetic address (never a real account) purely so the post has
// *some* value in that column — it's never looked up against any table.
// Returns the new row's id so the caller (Victory Volcano) can remember it
// against the eruption/win-post it came from — that's what lets a later
// delete there also remove this copy (see deleteVvCrossPost below).
async function createVvCrossPost(serviceKey, text, photo) {
  const id = crypto.randomUUID();
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_home_posts`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal'
    },
    body: JSON.stringify([{
      id, author_email: 'victory-volcano@lavaautomation.com',
      author_name: 'Victory Volcano', author_photo: null, author_is_admin: true,
      body: text, poll_options: null, feeling: null, photo: photo || null
    }])
  });
  if (!r.ok) {
    const txt = await r.text().catch(() => '');
    throw new Error(txt || 'Could not cross-post to VA Dashboard.');
  }
  return id;
}
// Deletes a cross-posted copy when its source nomination/win post is
// deleted in Victory Volcano. Scoped to author_email=eq.'victory-
// volcano@lavaautomation.com' in the query itself (not just checked
// beforehand) — same "the filter IS the enforcement" pattern used
// elsewhere in this file — so this can only ever delete a row this
// mechanism created, never an arbitrary VA's own post, even though it's
// authenticated by a phd token rather than ownership of the row.
// `by` is { postId } for the normal case (Victory Volcano always knows the
// id it got back from createVvCrossPost), or { bodyExact } as a one-off
// fallback for cross-posts made before that id was tracked at all — still
// scoped to author_email=eq.'victory-volcano@lavaautomation.com' either
// way, so an exact-text match can never touch a real VA's own post.
async function deleteVvCrossPost(serviceKey, by) {
  const filters = by.postId
    ? `id=eq.${encodeURIComponent(by.postId)}`
    : `body=eq.${encodeURIComponent(by.bodyExact)}`;
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_home_posts?${filters}&author_email=eq.victory-volcano@lavaautomation.com`, {
    method: 'DELETE',
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Prefer: 'return=minimal' }
  });
  if (!r.ok) {
    const txt = await r.text().catch(() => '');
    throw new Error(txt || 'Could not delete that VA Dashboard post.');
  }
}
// Both scoped with `&author_email=eq.` in the query itself, not just
// checked beforehand — that filter is the actual enforcement (the
// service-role key would otherwise happily update/delete anyone's post),
// same principle as saveNickname()'s table-by-domain split. An empty
// `data` array back from PostgREST means the row either doesn't exist or
// isn't this account's, so both are reported the same honest way.
async function updateHomePost(serviceKey, email, postId, text) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_home_posts?id=eq.${encodeURIComponent(postId)}&author_email=eq.${encodeURIComponent(email)}`, {
    method: 'PATCH',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation'
    },
    body: JSON.stringify({ body: text, updated_at: new Date().toISOString() })
  });
  const responseText = await r.text();
  const data = responseText ? JSON.parse(responseText) : null;
  if (!r.ok) throw new Error((data && (data.message || JSON.stringify(data))) || 'Could not update that post.');
  const row = Array.isArray(data) ? data[0] : null;
  if (!row) throw new Error('That post no longer exists, or isn’t yours to edit.');
  return { id: row.id, authorEmail: row.author_email, authorName: row.author_name, authorPhoto: row.author_photo, body: row.body, createdAt: row.created_at, updatedAt: row.updated_at };
}
async function deleteHomePost(serviceKey, email, postId) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_home_posts?id=eq.${encodeURIComponent(postId)}&author_email=eq.${encodeURIComponent(email)}`, {
    method: 'DELETE',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      Prefer: 'return=representation'
    }
  });
  const responseText = await r.text();
  const data = responseText ? JSON.parse(responseText) : null;
  if (!r.ok) throw new Error((data && (data.message || JSON.stringify(data))) || 'Could not delete that post.');
  if (!Array.isArray(data) || !data.length) throw new Error('That post no longer exists, or isn’t yours to delete.');
}

// Event poster rail-card slideshow (shown above World Clock in the
// dashboard sidebar). Flat one-row-per-poster table, same "no Supabase
// Storage bucket, just a data: URI in a text column" pattern as every
// other photo in this app. Read access is any signed-in account; write
// access (add/delete) is gated server-side by isVaDashboardAdmin() in
// the action handlers below — this file has no per-row ownership check
// to make, unlike home posts, since posters are company-wide content.
async function fetchEventPosters(serviceKey) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_event_posters?select=id,image,caption,created_at&order=created_at.asc`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return [];
  const rows = await r.json();
  return Array.isArray(rows) ? rows.map(row => ({ id: row.id, image: row.image, caption: row.caption || '', createdAt: row.created_at })) : [];
}
async function createEventPoster(serviceKey, email, image, caption) {
  const id = crypto.randomUUID();
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_event_posters`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation'
    },
    body: JSON.stringify([{ id, image, caption: caption || null, created_by: email }])
  });
  const responseText = await r.text();
  const data = responseText ? JSON.parse(responseText) : null;
  if (!r.ok) throw new Error((data && (data.message || JSON.stringify(data))) || 'Could not save that poster.');
  const row = Array.isArray(data) ? data[0] : data;
  return { id: row.id, image: row.image, caption: row.caption || '', createdAt: row.created_at };
}
async function deleteEventPosterRow(serviceKey, posterId) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_event_posters?id=eq.${encodeURIComponent(posterId)}`, {
    method: 'DELETE',
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Prefer: 'return=representation' }
  });
  const responseText = await r.text();
  const data = responseText ? JSON.parse(responseText) : null;
  if (!r.ok) throw new Error((data && (data.message || JSON.stringify(data))) || 'Could not remove that poster.');
  if (!Array.isArray(data) || !data.length) throw new Error('That poster no longer exists.');
}

// Whichever table this account's profile actually comes from — used
// for the name shown on a reaction notification (the reactor, not the
// post's author).
async function displayNameFor(serviceKey, email) {
  const profile = email.endsWith(INTERNAL_DOMAIN)
    ? await findInternalProfile(serviceKey, email)
    : await findVaBasicProfile(serviceKey, email);
  return (profile && (profile.nickname || profile.name)) || email;
}

// One row per (post, reactor) — the unique constraint is what makes a
// second click toggle the reaction off instead of double-counting.
// Fetched in one batched `post_id=in.(...)` query for the whole feed
// rather than once per post.
async function fetchReactionsSummary(serviceKey, postIds, viewerEmail) {
  const summary = {};
  for (const id of postIds) summary[id] = { count: 0, reacted: false };
  if (!postIds.length) return summary;
  const idList = postIds.map(id => `"${id}"`).join(',');
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_post_reactions?post_id=in.(${idList})&select=post_id,reactor_email`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return summary;
  const rows = await r.json();
  const viewer = viewerEmail.toLowerCase();
  for (const row of rows) {
    if (!summary[row.post_id]) continue;
    summary[row.post_id].count++;
    if (String(row.reactor_email || '').toLowerCase() === viewer) summary[row.post_id].reacted = true;
  }
  return summary;
}
// Toggles the signed-in account's own heart on a post — reacting (never
// un-reacting) also drops a notification for that post's author, unless
// they're reacting to their own post.
//
// Un-reacting used to be check-then-delete (2 round trips); attempting
// the DELETE first and reading back what it removed (same
// `Prefer: return=representation` pattern deleteHomePost() uses) folds
// that into one — an empty result just means there was nothing to
// delete, so it falls through to inserting instead. Reacting itself
// used to be insert, *then* look up the post, *then* look up the
// reactor's name, one after another; those last two don't depend on
// each other (or on the insert succeeding) so they now run alongside it.
async function toggleReaction(serviceKey, email, postId) {
  const delR = await fetch(`${SUPABASE_URL}/rest/v1/va_post_reactions?post_id=eq.${encodeURIComponent(postId)}&reactor_email=eq.${encodeURIComponent(email)}`, {
    method: 'DELETE',
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Prefer: 'return=representation' }
  });
  const deleted = delR.ok ? await delR.json() : [];
  if (Array.isArray(deleted) && deleted.length) {
    return { reacted: false };
  }
  const [insertR, postRows, actorName] = await Promise.all([
    fetch(`${SUPABASE_URL}/rest/v1/va_post_reactions`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal'
      },
      body: JSON.stringify([{ post_id: postId, reactor_email: email }])
    }),
    fetch(`${SUPABASE_URL}/rest/v1/va_home_posts?id=eq.${encodeURIComponent(postId)}&select=author_email,body`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
    }).then(r => r.ok ? r.json() : []),
    displayNameFor(serviceKey, email)
  ]);
  if (!insertR.ok) {
    const text = await insertR.text().catch(() => '');
    throw new Error(text || 'Could not react to that post right now.');
  }
  try {
    const post = Array.isArray(postRows) && postRows[0];
    if (post && String(post.author_email || '').toLowerCase() !== email.toLowerCase()) {
      await fetch(`${SUPABASE_URL}/rest/v1/va_notifications`, {
        method: 'POST',
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal'
        },
        body: JSON.stringify([{
          recipient_email: post.author_email,
          actor_email: email,
          actor_name: actorName,
          post_id: postId,
          post_body_snippet: String(post.body || '').slice(0, 80)
        }])
      });
    }
  } catch (e) {
    // The reaction itself already succeeded — a notification that
    // fails to write shouldn't turn into a user-facing error.
    console.error('VA reaction notification failed', e);
  }
  return { reacted: true };
}

// Vote tallies for every poll post in one batched query, same pattern as
// fetchReactionsSummary above.
async function fetchPollTallies(serviceKey, postIds, viewerEmail) {
  const tallies = {};
  if (!postIds.length) return tallies;
  const idList = postIds.map(id => `"${id}"`).join(',');
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_poll_votes?post_id=in.(${idList})&select=post_id,voter_email,option_index`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return tallies;
  const rows = await r.json();
  const viewer = viewerEmail.toLowerCase();
  for (const row of rows) {
    if (!tallies[row.post_id]) tallies[row.post_id] = { counts: {}, total: 0, myVote: null };
    const t = tallies[row.post_id];
    t.counts[row.option_index] = (t.counts[row.option_index] || 0) + 1;
    t.total++;
    if (String(row.voter_email || '').toLowerCase() === viewer) t.myVote = row.option_index;
  }
  return tallies;
}
// One vote per (post, voter) — changing your mind re-votes instead of
// adding a second ballot, via the same on_conflict upsert pattern
// submitGameScore() uses for one-row-per-player.
async function castPollVote(serviceKey, email, postId, optionIndex) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_poll_votes?on_conflict=post_id,voter_email`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal'
    },
    body: JSON.stringify([{ post_id: postId, voter_email: email, option_index: optionIndex }])
  });
  if (!r.ok) {
    const text = await r.text().catch(() => '');
    throw new Error(text || 'Could not record your vote.');
  }
}

// Toggles whether `email` follows `targetEmail` — same delete-first
// toggle shape as toggleReaction() above (see its comment for why), and
// the same "run what doesn't depend on the write alongside it" shape for
// the follow-notification's name lookup. A new follow (never an
// unfollow) drops a notification for the target.
async function toggleFollow(serviceKey, email, targetEmail) {
  const delR = await fetch(`${SUPABASE_URL}/rest/v1/va_follows?follower_email=eq.${encodeURIComponent(email)}&followed_email=eq.${encodeURIComponent(targetEmail)}`, {
    method: 'DELETE',
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Prefer: 'return=representation' }
  });
  const deleted = delR.ok ? await delR.json() : [];
  if (Array.isArray(deleted) && deleted.length) {
    return { following: false };
  }
  const [insertR, actorName] = await Promise.all([
    fetch(`${SUPABASE_URL}/rest/v1/va_follows`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal'
      },
      body: JSON.stringify([{ follower_email: email, followed_email: targetEmail }])
    }),
    displayNameFor(serviceKey, email)
  ]);
  if (!insertR.ok) {
    const text = await insertR.text().catch(() => '');
    throw new Error(text || 'Could not follow that user right now.');
  }
  try {
    await fetch(`${SUPABASE_URL}/rest/v1/va_notifications`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal'
      },
      body: JSON.stringify([{ type: 'follow', recipient_email: targetEmail, actor_email: email, actor_name: actorName }])
    });
  } catch (e) {
    // The follow itself already succeeded — same reasoning as
    // toggleReaction()'s notification try/catch below it.
    console.error('VA follow notification failed', e);
  }
  return { following: true };
}

// Shared by searchUsers() and listFollows() — resolves a batch of
// e-mails to their current name/photo/admin status in as few round
// trips as possible: one `email=in.(...)` query per domain (internal vs
// agency), run in parallel, rather than one lookup per e-mail. See
// searchUsers()'s own comment for why that per-e-mail version used to
// make the search box feel slow.
async function resolveProfilesByEmail(serviceKey, emails) {
  const profileByEmail = new Map();
  if (!emails.length) return profileByEmail;
  const internalEmails = emails.filter(e => e.endsWith(INTERNAL_DOMAIN));
  const vaEmails = emails.filter(e => !e.endsWith(INTERNAL_DOMAIN));
  const emailList = list => list.map(e => `"${e}"`).join(',');

  const [internalRows, vaRows] = await Promise.all([
    internalEmails.length
      ? fetch(`${SUPABASE_URL}/rest/v1/internal_team_members?email=in.(${emailList(internalEmails)})&select=email,name,photo_url,nickname,allowed_branches`, {
          headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
        }).then(res => res.ok ? res.json() : [])
      : Promise.resolve([]),
    vaEmails.length
      ? fetch(`${SUPABASE_URL}/rest/v1/agency_vas?email=in.(${emailList(vaEmails)})&select=email,name,photoUrl,nickname`, {
          headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
        }).then(res => res.ok ? res.json() : [])
      : Promise.resolve([])
  ]);

  for (const row of internalRows) {
    profileByEmail.set(String(row.email).toLowerCase(), {
      name: row.nickname || row.name,
      photoUrl: row.photo_url || null,
      isAdmin: Array.isArray(row.allowed_branches) && row.allowed_branches.includes('va-dashboard')
    });
  }
  for (const row of vaRows) {
    profileByEmail.set(String(row.email).toLowerCase(), {
      name: row.nickname || row.name,
      photoUrl: row.photoUrl || null,
      isAdmin: false
    });
  }
  return profileByEmail;
}

// Search is scoped to va_accounts (the master "has an approved VA
// Dashboard account" table, covering both internal staff and agency
// VAs) so a denied or still-pending signup never shows up as a result.
// Current name/photo still comes from each person's own profile table
// (internal_team_members / agency_vas), same domain split as
// displayNameFor(), since va_accounts.name is only a snapshot from
// signup time and goes stale after a nickname or name change.
async function searchUsers(serviceKey, searcherEmail, query) {
  const safeQ = query.replace(/[%,()]/g, '').trim();
  if (!safeQ) return [];
  const pattern = encodeURIComponent(`*${safeQ}*`);
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_accounts?status=eq.approved&or=(name.ilike.${pattern},email.ilike.${pattern})&select=email,name&limit=20`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return [];
  const rows = await r.json();
  const searcher = searcherEmail.toLowerCase();
  const candidates = rows.filter(row => row.email && String(row.email).toLowerCase() !== searcher);
  if (!candidates.length) return [];

  const [following, profileByEmail] = await Promise.all([
    fetchFollowing(serviceKey, searcherEmail),
    resolveProfilesByEmail(serviceKey, candidates.map(row => String(row.email)))
  ]);

  return candidates.map(row => {
    const email = String(row.email);
    const profile = profileByEmail.get(email.toLowerCase());
    return {
      email,
      name: (profile && profile.name) || row.name || email,
      photoUrl: (profile && profile.photoUrl) || null,
      isAdmin: !!(profile && profile.isAdmin),
      following: following.has(email.toLowerCase())
    };
  });
}

// Facebook-style "see the names" behind a Followers/Following count —
// `kind` picks which side of va_follows to read (followed_email for
// their followers, follower_email for who they follow), then resolves
// every one of those e-mails the same batched way searchUsers() does.
// `isSelf` on each row lets the frontend skip rendering a Follow button
// for the viewer's own entry, same as searchUsers() excluding the
// searcher outright — except here the viewer legitimately can appear in
// someone else's list, so it's flagged rather than filtered out.
// Split out from listFollows() below so the action handler can kick
// this off *alongside* the auth check instead of waiting for it to
// finish first — which e-mails are behind targetEmail's Followers/
// Following count depends only on targetEmail (already known from the
// request body), never on who's asking, so there's no real reason to
// make it wait in line behind verifyVaToken().
async function fetchFollowRelationEmails(serviceKey, targetEmail, kind) {
  const column = kind === 'following' ? 'follower_email' : 'followed_email';
  const otherColumn = kind === 'following' ? 'followed_email' : 'follower_email';
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_follows?${column}=ilike.${encodeURIComponent(targetEmail)}&select=${otherColumn}&order=created_at.desc`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return [];
  const rows = await r.json();
  return rows.map(row => String(row[otherColumn] || '')).filter(Boolean);
}
async function listFollows(serviceKey, viewerEmail, emails) {
  if (!emails.length) return [];

  const [viewerFollowing, profileByEmail] = await Promise.all([
    fetchFollowing(serviceKey, viewerEmail),
    resolveProfilesByEmail(serviceKey, emails)
  ]);
  const viewer = viewerEmail.toLowerCase();

  return emails.map(email => {
    const profile = profileByEmail.get(email.toLowerCase());
    return {
      email,
      name: (profile && profile.name) || email,
      photoUrl: (profile && profile.photoUrl) || null,
      isAdmin: !!(profile && profile.isAdmin),
      following: viewerFollowing.has(email.toLowerCase()),
      isSelf: email.toLowerCase() === viewer
    };
  });
}

async function fetchNotifications(serviceKey, email) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_notifications?recipient_email=eq.${encodeURIComponent(email)}&select=id,type,actor_email,actor_name,post_id,post_body_snippet,created_at,read_at&order=created_at.desc&limit=50`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return [];
  return r.json();
}
async function markNotificationsRead(serviceKey, email) {
  await fetch(`${SUPABASE_URL}/rest/v1/va_notifications?recipient_email=eq.${encodeURIComponent(email)}&read_at=is.null`, {
    method: 'PATCH',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal'
    },
    body: JSON.stringify({ read_at: new Date().toISOString() })
  });
}

// Post comments (va_post_comments — see scripts/sql/va_post_comments.sql,
// run once in Supabase's SQL editor). Flat, one level deep, oldest first.
// commentsEnabled:false means the table doesn't exist yet, so the client
// hides the comment button instead of erroring until the SQL is run.
async function fetchCommentCounts(serviceKey, postIds) {
  const counts = {};
  for (const id of postIds) counts[id] = 0;
  if (!postIds.length) return { enabled: true, counts };
  const idList = postIds.map(id => `"${id}"`).join(',');
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_post_comments?post_id=in.(${idList})&select=post_id`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return { enabled: false, counts };
  const rows = await r.json();
  for (const row of rows) if (row.post_id in counts) counts[row.post_id]++;
  return { enabled: true, counts };
}
// Same visibility rules as the Home feed (filterHomePosts) and a profile's
// post list (viewProfile's canSeeAll), so comments can't be read or added
// on a post this viewer isn't allowed to see.
async function canViewPost(serviceKey, email, postId) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_home_posts?id=eq.${encodeURIComponent(postId)}&select=author_email,author_is_admin,body&limit=1`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return null;
  const rows = await r.json();
  const post = Array.isArray(rows) && rows[0];
  if (!post) return null;
  const author = String(post.author_email || '').toLowerCase();
  if (post.author_is_admin || author === email.toLowerCase()) return post;
  const [viewerIsAdmin, viewerIsInternal, following, authorIsInternal] = await Promise.all([
    isVaDashboardAdmin(email),
    isInternalTeamMember(serviceKey, email),
    fetchFollowing(serviceKey, email),
    author.endsWith(INTERNAL_DOMAIN) ? isInternalTeamMember(serviceKey, author) : Promise.resolve(false)
  ]);
  return (viewerIsAdmin || viewerIsInternal || authorIsInternal || following.has(author)) ? post : null;
}
function mapComment(row) {
  return {
    id: row.id, postId: row.post_id, authorEmail: row.author_email, authorName: row.author_name,
    authorPhoto: row.author_photo || null, body: row.body, createdAt: row.created_at
  };
}
async function fetchPostComments(serviceKey, postId) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_post_comments?post_id=eq.${encodeURIComponent(postId)}&select=*&order=created_at.asc&limit=200`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) throw new Error('Comments are unavailable right now.');
  return (await r.json()).map(mapComment);
}
async function addPostComment(serviceKey, email, post, postId, text) {
  const profile = email.endsWith(INTERNAL_DOMAIN) ? await findInternalProfile(serviceKey, email) : await findVaBasicProfile(serviceKey, email);
  const authorName = (profile && (profile.nickname || profile.name)) || email;
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_post_comments`, {
    method: 'POST',
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: JSON.stringify([{ id: crypto.randomUUID(), post_id: postId, author_email: email, author_name: authorName, author_photo: (profile && profile.photoUrl) || null, body: text }])
  });
  const data = await r.json().catch(() => null);
  if (!r.ok || !Array.isArray(data) || !data.length) throw new Error('Could not post that comment right now.');
  if (String(post.author_email || '').toLowerCase() !== email.toLowerCase() && EMAIL_RE.test(String(post.author_email || ''))) {
    try {
      await fetch(`${SUPABASE_URL}/rest/v1/va_notifications`, {
        method: 'POST',
        headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify([{ type: 'comment', recipient_email: post.author_email, actor_email: email, actor_name: authorName, post_id: postId, post_body_snippet: text.slice(0, 80) }])
      });
    } catch (e) {
      console.error('VA comment notification failed', e);
    }
  }
  return mapComment(data[0]);
}
// Own comments only, except a VA Dashboard admin can remove anyone's.
async function deletePostComment(serviceKey, email, commentId) {
  const isAdmin = await isVaDashboardAdmin(email);
  const ownerFilter = isAdmin ? '' : `&author_email=eq.${encodeURIComponent(email)}`;
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_post_comments?id=eq.${encodeURIComponent(commentId)}${ownerFilter}`, {
    method: 'DELETE',
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Prefer: 'return=representation' }
  });
  const data = await r.json().catch(() => null);
  if (!r.ok || !Array.isArray(data) || !data.length) throw new Error('That comment no longer exists, or isn’t yours to delete.');
}

// The signed-in VA's own scorecards (written by index.html's scSubmit()),
// summary fields only. formDetails, the Account Manager's full form
// answers and notes, is deliberately never sent to the VA.
async function fetchMyScorecards(serviceKey, email) {
  const vr = await fetch(`${SUPABASE_URL}/rest/v1/agency_vas?email=ilike.${encodeURIComponent(email)}&select=id`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!vr.ok) return [];
  const vaIds = (await vr.json()).map(v => v.id).filter(Boolean);
  if (!vaIds.length) return [];
  const idList = vaIds.map(id => `"${id}"`).join(',');
  const sr = await fetch(`${SUPABASE_URL}/rest/v1/scorecards?vaId=in.(${idList})&select=*&order=ts.desc&limit=100`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!sr.ok) return [];
  const rows = await sr.json();
  const agencyIds = [...new Set(rows.map(r => r.agencyId).filter(Boolean))];
  const agencyNames = {};
  if (agencyIds.length) {
    const ar = await fetch(`${SUPABASE_URL}/rest/v1/agency_accountability?id=in.(${agencyIds.map(id => `"${id}"`).join(',')})&select=id,agency`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
    });
    if (ar.ok) for (const a of await ar.json()) agencyNames[a.id] = a.agency || '';
  }
  return rows.map(r => ({
    id: r.id, type: r.type, date: r.date, ts: r.ts,
    totalPct: r.totalPct, totalScore: r.totalScore, trending: r.trending || '',
    tasks: Array.isArray(r.tasks) ? r.tasks : [], agencyName: agencyNames[r.agencyId] || ''
  }));
}
async function fetchMyGameScores(serviceKey, email) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_game_scores?player_email=eq.${encodeURIComponent(email)}&select=game,score`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return {};
  const scores = {};
  for (const row of await r.json()) scores[row.game] = row.score;
  return scores;
}

// Insurance Games leaderboard — must match VADashboard.html's own GAMES
// object keys exactly, since that's the slug each game reports itself
// as over postMessage.
const GAME_SLUGS = new Set([
  'fraud-buster', 'insurance-crossword',
  'insurance-hangman', 'peril-defender', 'risk-quest',
  'agency-sim', 'sunnyside-farm', 'claim-shark', 'coverage-hunt', 'policy-worm-adventures', 'policy-pop', 'policy-tycoon', 'gmail-sim', 'outlook-sim', 'gcal-sim', 'teams-sim', 'linkedin-sim', 'coverage-climb'
]);
async function fetchGameLeaderboard(serviceKey, game) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_game_scores?game=eq.${encodeURIComponent(game)}&select=player_name,score&order=score.desc&limit=10`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return [];
  return r.json();
}
async function fetchMyGameScore(serviceKey, game, email) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_game_scores?game=eq.${encodeURIComponent(game)}&player_email=eq.${encodeURIComponent(email)}&select=score&limit=1`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return null;
  const rows = await r.json();
  return Array.isArray(rows) && rows.length ? rows[0].score : null;
}
// One row per (game, player) — their personal best — not a full attempt
// history, so a worse retry never overwrites a better earlier run and
// the leaderboard never needs de-duping by player. The unique(game,
// player_email) constraint is what makes the on_conflict upsert below
// replace rather than duplicate.
async function submitGameScore(serviceKey, email, game, score) {
  const existing = await fetchMyGameScore(serviceKey, game, email);
  if (existing !== null && score <= existing) return { improved: false, best: existing };
  const name = await displayNameFor(serviceKey, email);
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_game_scores?on_conflict=game,player_email`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal'
    },
    body: JSON.stringify([{ game, player_email: email, player_name: name, score, updated_at: new Date().toISOString() }])
  });
  if (!r.ok) {
    const text = await r.text().catch(() => '');
    throw new Error(text || 'Could not save that score.');
  }
  return { improved: true, best: score };
}

// Sunnyside Farm's persistent save state — one jsonb blob per player in its
// own va_farm_sim_state table (not reusable va_game_scores, which is
// strictly {game, player_email, score}-shaped with no room for a farm's
// tiles/inventory/day-count). Unlike every other table this file touches,
// this one has exactly one reader/writer (the player's own save), so a
// single flat row keyed by email — mirroring va_accounts/va_follows'
// convention — is simpler and safer than normalizing the farm across
// several tables with no transactions to keep them consistent.
async function fetchFarmSimState(serviceKey, email) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_farm_sim_state?player_email=eq.${encodeURIComponent(email)}&select=state&limit=1`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return null;
  const rows = await r.json();
  return Array.isArray(rows) && rows.length ? rows[0].state : null;
}
// PostgREST's `merge-duplicates` resolves conflicts per ROW, not per key
// inside the jsonb column — an upsert replaces the whole `state` value
// wholesale. `state` here must always be the player's COMPLETE current
// save, never a partial patch, or this silently erases every field the
// caller didn't include.
async function saveFarmSimState(serviceKey, email, state) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_farm_sim_state?on_conflict=player_email`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal'
    },
    body: JSON.stringify([{ player_email: email, state, updated_at: new Date().toISOString() }])
  });
  if (!r.ok) {
    const text = await r.text().catch(() => '');
    throw new Error(text || 'Could not save your farm right now.');
  }
}

// Personal Budgeting (Budget nav tab) — one jsonb blob per VA in its own
// va_budget_state table, same reasoning as va_farm_sim_state just above:
// exactly one reader/writer (the VA's own budget), realistic transaction
// volume (hundreds/year) nowhere near large enough to need normalizing
// into separate transactions/categories/goals tables for a v1.
async function fetchBudgetState(serviceKey, email) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_budget_state?player_email=eq.${encodeURIComponent(email)}&select=state&limit=1`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return null;
  const rows = await r.json();
  return Array.isArray(rows) && rows.length ? rows[0].state : null;
}
// Same wholesale-replace caveat as saveFarmSimState(): `state` must always
// be the VA's COMPLETE current budget (all transactions/categories/goals),
// never a partial patch, or merge-duplicates silently erases every field
// the caller didn't include.
async function saveBudgetState(serviceKey, email, state) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_budget_state?on_conflict=player_email`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal'
    },
    body: JSON.stringify([{ player_email: email, state, updated_at: new Date().toISOString() }])
  });
  if (!r.ok) {
    const text = await r.text().catch(() => '');
    throw new Error(text || 'Could not save your budget right now.');
  }
}

// Write-only client-side error log (VADashboard.html's window.onerror/
// unhandledrejection handlers) — gives Andy real bug visibility without a
// VA having to notice and report something broke. No va-token check on the
// logClientError action itself (see its branch below): the most valuable
// errors to catch are ones on the pre-login code-entry screen, before any
// token exists. `email` is whatever the client already knows locally
// (unverified) — fine for a diagnostic log, never used to authorize
// anything. RLS-locked to service-role only, same posture as every other
// va_* table — view rows directly in the Supabase table editor for now,
// no in-app viewer built for v1.
async function logClientError(serviceKey, entry) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_client_error_log`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal'
    },
    body: JSON.stringify([entry])
  });
  if (!r.ok) {
    const text = await r.text().catch(() => '');
    throw new Error(text || 'Could not log the error.');
  }
}

// Floating Messenger-style chat widget — one va_messages row per message,
// RLS-locked to service-role only (same posture as every other VA-scoped
// table above). `pair_key` is the two participants' emails, lowercased and
// sorted, joined with `|` — a single equality filter then finds a whole
// thread in one PostgREST call instead of an OR/AND combination across two
// columns in either order.
function chatPairKey(a, b) {
  return [String(a).toLowerCase(), String(b).toLowerCase()].sort().join('|');
}
// A VA's own channel name for Realtime Broadcast — an HMAC of their email
// using the same SESSION_SECRET as va tokens, so it's unguessable without
// the server secret even though the client holds the public anon key.
// Handed to the client once, in the `profile` response, as `chatChannel`.
function deriveChatChannel(email) {
  return 'chat-' + crypto.createHmac('sha256', process.env.SESSION_SECRET).update('chat|' + String(email).toLowerCase()).digest('hex').slice(0, 32);
}
// Best-effort: delivery still lands via chatHistory/chatConversations on
// the next load if this fails (dropped connection, Realtime hiccup), so a
// broadcast failure must never fail the chatSend request itself.
async function sendChatBroadcast(serviceKey, channel, event, payload) {
  try {
    await fetch(`${SUPABASE_URL}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ topic: channel, event, payload, private: false }] })
    });
  } catch (e) {
    console.error('Chat broadcast failed', e);
  }
}
// "Delete conversation" — Messenger-style, hides it from the deleting VA
// only, not a destructive delete of the other participant's copy. A
// deletion is just a per-viewer cursor (va_chat_clears: one row per
// viewer+pair, `cleared_at`); fetchChatThread/fetchChatConversations below
// simply never show that pair's messages at or before the cursor to that
// viewer, and a new message after it naturally brings the conversation
// back — no row is ever actually removed from va_messages.
async function fetchChatClear(serviceKey, email, withEmail) {
  const pair = chatPairKey(email, withEmail);
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_chat_clears?viewer_email=eq.${encodeURIComponent(email)}&pair_key=eq.${encodeURIComponent(pair)}&select=cleared_at&limit=1`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return null;
  const rows = await r.json();
  return rows.length ? rows[0].cleared_at : null;
}
async function fetchChatClears(serviceKey, email) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_chat_clears?viewer_email=eq.${encodeURIComponent(email)}&select=pair_key,cleared_at`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return new Map();
  const rows = await r.json();
  return new Map(rows.map(row => [row.pair_key, row.cleared_at]));
}
async function setChatClear(serviceKey, email, withEmail) {
  const pair = chatPairKey(email, withEmail);
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_chat_clears?on_conflict=viewer_email,pair_key`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal'
    },
    body: JSON.stringify([{ viewer_email: email, pair_key: pair, cleared_at: new Date().toISOString() }])
  });
  if (!r.ok) {
    const text = await r.text().catch(() => '');
    throw new Error(text || 'Could not delete that conversation.');
  }
}
async function fetchChatThread(serviceKey, email, withEmail, limit, afterIso) {
  const pair = chatPairKey(email, withEmail);
  let url = `${SUPABASE_URL}/rest/v1/va_messages?pair_key=eq.${encodeURIComponent(pair)}&select=id,sender_email,recipient_email,body,created_at,read_at&order=created_at.asc&limit=${limit}`;
  if (afterIso) url += `&created_at=gt.${encodeURIComponent(afterIso)}`;
  const r = await fetch(url, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return [];
  return r.json();
}
async function fetchChatConversations(serviceKey, email) {
  const e = encodeURIComponent(email);
  const [r, clears] = await Promise.all([
    fetch(`${SUPABASE_URL}/rest/v1/va_messages?or=(sender_email.eq.${e},recipient_email.eq.${e})&select=sender_email,recipient_email,body,created_at,read_at&order=created_at.desc&limit=500`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
    }),
    fetchChatClears(serviceKey, email)
  ]);
  if (!r.ok) return [];
  const rows = await r.json();
  const self = email.toLowerCase();
  const byPartner = new Map();
  for (const row of rows) {
    const partner = String(self === String(row.sender_email).toLowerCase() ? row.recipient_email : row.sender_email);
    const key = partner.toLowerCase();
    const clearedAt = clears.get(chatPairKey(email, partner));
    if (clearedAt && new Date(row.created_at) <= new Date(clearedAt)) continue; // hidden for this viewer only — see the doc comment above
    if (!byPartner.has(key)) byPartner.set(key, { email: partner, lastBody: row.body, lastAt: row.created_at, unread: 0 });
    if (String(row.recipient_email).toLowerCase() === self && !row.read_at) byPartner.get(key).unread++;
  }
  const partners = [...byPartner.values()];
  if (!partners.length) return [];
  const profileByEmail = await resolveProfilesByEmail(serviceKey, partners.map(p => p.email.toLowerCase()));
  return partners.map(p => {
    const profile = profileByEmail.get(p.email.toLowerCase());
    return {
      email: p.email,
      name: (profile && profile.name) || p.email,
      photoUrl: (profile && profile.photoUrl) || null,
      lastBody: p.lastBody, lastAt: p.lastAt, unread: p.unread
    };
  });
}
async function insertChatMessage(serviceKey, sender, recipient, text) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_messages`, {
    method: 'POST',
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: JSON.stringify([{ sender_email: sender, recipient_email: recipient, body: text, pair_key: chatPairKey(sender, recipient) }])
  });
  if (!r.ok) {
    const text2 = await r.text().catch(() => '');
    throw new Error(text2 || 'Could not send that message.');
  }
  const rows = await r.json();
  return rows[0];
}
async function markChatRead(serviceKey, email, withEmail) {
  const pair = chatPairKey(email, withEmail);
  await fetch(`${SUPABASE_URL}/rest/v1/va_messages?pair_key=eq.${encodeURIComponent(pair)}&recipient_email=eq.${encodeURIComponent(email)}&read_at=is.null`, {
    method: 'PATCH',
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({ read_at: new Date().toISOString() })
  });
}

// ===== Victory Volcano (phd.html) — vv_employees / vv_kv =====
// Both tables have RLS enabled with no anon/authenticated policies at all
// (same posture as internal_team_members) — only this server, using the
// service-role key, can ever touch them. Every vv* action below verifies a
// phd token first (see verifyPhdToken in _session.js) before calling these.
// Nomination honoree rosters — distinct from vv_employees (that's who's
// *eligible to use Victory Volcano itself*; these are who can be
// *nominated*: every active internal staffer, and every active VA, so a
// PH Director admin can recognize anyone at the agency, not just other
// phd-eligible people). Reads the same tables Internal Data and Main
// Dashboard already manage (internal_team_members, agency_vas) — nothing
// new to maintain.
async function vvActiveInternalRoster(serviceKey) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/internal_team_members?select=name,team,designation,status&order=name`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) throw new Error('Could not load the internal team roster.');
  const rows = await r.json();
  // Matches internalStillActive()'s own logic (_session.js) — anything but
  // the literal string 'inactive' counts as active, including a missing
  // status, so this never silently excludes an unset row.
  return rows.filter(row => row.status !== 'inactive')
    .map(row => ({ name: row.name, department: row.team || null, position: row.designation || null }));
}
async function vvActiveVaRoster(serviceKey) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/agency_vas?select=name,typeOfVa,retention&order=name`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) throw new Error('Could not load the VA roster.');
  const rows = await r.json();
  return rows.filter(row => !INACTIVE_RETENTION.has(row.retention))
    .map(row => ({ name: row.name, department: 'Virtual Assistant', position: row.typeOfVa || null }));
}
async function vvListEmployeesDb(serviceKey) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/vv_employees?select=*&order=name`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) throw new Error('Could not load the employee roster.');
  return r.json();
}
async function vvKvGetDb(serviceKey, key) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/vv_kv?key=eq.${encodeURIComponent(key)}&select=value`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) throw new Error('Could not read that key.');
  const rows = await r.json();
  return rows.length ? rows[0].value : null;
}
async function vvKvSetDb(serviceKey, key, value) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/vv_kv?on_conflict=key`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal'
    },
    body: JSON.stringify([{ key, value, updated_at: new Date().toISOString() }])
  });
  if (!r.ok) {
    const text = await r.text().catch(() => '');
    throw new Error(text || 'Could not save that key.');
  }
}
async function vvKvDeleteDb(serviceKey, key) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/vv_kv?key=eq.${encodeURIComponent(key)}`, {
    method: 'DELETE',
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Prefer: 'return=minimal' }
  });
  if (!r.ok) throw new Error('Could not delete that key.');
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const body = req.body || {};

  if (body.action === 'verify') {
    // Distinguishes "not yet approved" from "truly invalid/denied" so
    // VADashboard.html can keep a pending signup's token and show a
    // waiting screen instead of bouncing them back through signup/login
    // once more — see authInit()'s handling of `pending` below. This
    // never grants any actual access on its own: every other action
    // still gates through verifyVaToken(), which only ever succeeds for
    // a currently-'approved' account regardless of what this reports.
    const email = verifyVaTokenSignature(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(200).json({ ok: false }); return; }
    try {
      const existing = await findVaAccount(serviceKey, email);
      const status = existing.length ? existing[0].status : null;
      if (status === 'approved') { res.status(200).json({ ok: true, email }); return; }
      if (status === 'pending') { res.status(200).json({ ok: false, pending: true }); return; }
      res.status(200).json({ ok: false }); // denied, or no account at all — clear the token client-side
    } catch (e) {
      console.error('VA verify failed', e);
      res.status(200).json({ ok: false });
    }
    return;
  }

  if (body.action === 'profile') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    try {
      // None of these four depend on each other — they used to run one
      // after another, which meant every single dashboard load paid for
      // 4+ round trips in series before the profile card could render.
      const [va, isAdmin, followers, followingSet] = await Promise.all([
        email.endsWith(INTERNAL_DOMAIN) ? findInternalProfile(serviceKey, email) : findVaProfile(serviceKey, email),
        isVaDashboardAdmin(email),
        countFollowers(serviceKey, email),
        fetchFollowing(serviceKey, email)
      ]);
      res.status(200).json({ ok: true, email, va, isAdmin, followers, following: followingSet.size, chatChannel: deriveChatChannel(email) });
    } catch (e) {
      console.error('VA profile fetch failed', e);
      res.status(500).json({ ok: false, error: 'Could not load your profile right now.' });
    }
    return;
  }

  if (body.action === 'homeFeed') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    try {
      const [following, rawRows, viewerIsInternal] = await Promise.all([
        fetchFollowing(serviceKey, email),
        fetchRawHomePosts(serviceKey),
        isInternalTeamMember(serviceKey, email)
      ]);
      const internalTeamEmails = viewerIsInternal
        ? new Set()
        : await fetchInternalTeamEmailSet(serviceKey, rawRows.map(r => String(r.author_email || '').toLowerCase()));
      const rows = filterHomePosts(rawRows, email, following, internalTeamEmails, viewerIsInternal);
      const pollPostIds = rows.filter(r => Array.isArray(r.poll_options) && r.poll_options.length).map(r => r.id);
      const [reactions, tallies, comments] = await Promise.all([
        fetchReactionsSummary(serviceKey, rows.map(r => r.id), email),
        fetchPollTallies(serviceKey, pollPostIds, email),
        fetchCommentCounts(serviceKey, rows.map(r => r.id))
      ]);
      const posts = rows.map(r => ({
        commentCount: comments.counts[r.id] || 0,
        id: r.id, authorEmail: r.author_email, authorName: r.author_name, authorPhoto: r.author_photo,
        authorIsAdmin: !!r.author_is_admin,
        authorFollowing: following.has(String(r.author_email || '').toLowerCase()),
        body: r.body, feeling: r.feeling || null, photo: r.photo || null, createdAt: r.created_at, updatedAt: r.updated_at,
        reactionCount: reactions[r.id].count, reacted: reactions[r.id].reacted,
        poll: Array.isArray(r.poll_options) && r.poll_options.length
          ? { options: r.poll_options, ...(tallies[r.id] || { counts: {}, total: 0, myVote: null }) }
          : null
      }));
      res.status(200).json({ ok: true, posts, commentsEnabled: comments.enabled });
    } catch (e) {
      console.error('VA home feed fetch failed', e);
      res.status(500).json({ ok: false, error: 'Could not load the feed right now.' });
    }
    return;
  }

  if (body.action === 'createPost') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    const text = String(body.body || '').trim().slice(0, 2000);
    let pollOptions = null;
    if (Array.isArray(body.pollOptions)) {
      pollOptions = body.pollOptions.map(o => String(o || '').trim().slice(0, 80)).filter(Boolean).slice(0, 6);
      if (pollOptions.length < 2) pollOptions = null;
    }
    const feeling = body.feeling ? String(body.feeling).trim().slice(0, 40) : null;
    // A generous but bounded cap on the whole data: URI — the client
    // already compresses to a modest JPEG before sending (see
    // compressImageDataUrl() in VADashboard.html), this is just a safety
    // net against a broken/malicious client sending something huge.
    let photo = null;
    if (typeof body.photo === 'string' && body.photo.startsWith('data:image/') && body.photo.length <= 2_000_000) {
      photo = body.photo;
    }
    // Facebook allows a post that's just a photo, or just a feeling, with
    // no text — only an entirely empty post (no text, no photo, no
    // feeling) is rejected.
    if (!text && !photo && !feeling) { res.status(400).json({ ok: false, error: 'Post cannot be empty.' }); return; }
    try {
      const post = await createHomePost(serviceKey, email, text, pollOptions, feeling, photo);
      res.status(200).json({ ok: true, post });
    } catch (e) {
      console.error('VA createPost failed', e);
      res.status(500).json({ ok: false, error: 'Could not publish your post right now.' });
    }
    return;
  }

  if (body.action === 'updatePost') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    const postId = String(body.postId || '');
    const text = String(body.body || '').trim().slice(0, 2000);
    if (!postId) { res.status(400).json({ ok: false, error: 'Missing post.' }); return; }
    if (!text) { res.status(400).json({ ok: false, error: 'Post cannot be empty.' }); return; }
    try {
      const post = await updateHomePost(serviceKey, email, postId, text);
      res.status(200).json({ ok: true, post });
    } catch (e) {
      console.error('VA updatePost failed', e);
      res.status(400).json({ ok: false, error: e.message || 'Could not update that post right now.' });
    }
    return;
  }

  if (body.action === 'deletePost') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    const postId = String(body.postId || '');
    if (!postId) { res.status(400).json({ ok: false, error: 'Missing post.' }); return; }
    try {
      await deleteHomePost(serviceKey, email, postId);
      await fetch(`${SUPABASE_URL}/rest/v1/va_post_comments?post_id=eq.${encodeURIComponent(postId)}`, {
        method: 'DELETE', headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
      }).catch(() => {});
      res.status(200).json({ ok: true });
    } catch (e) {
      console.error('VA deletePost failed', e);
      res.status(400).json({ ok: false, error: e.message || 'Could not delete that post right now.' });
    }
    return;
  }

  if (body.action === 'reactPost') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    const postId = String(body.postId || '');
    if (!postId) { res.status(400).json({ ok: false, error: 'Missing post.' }); return; }
    try {
      const result = await toggleReaction(serviceKey, email, postId);
      res.status(200).json({ ok: true, ...result });
    } catch (e) {
      console.error('VA reactPost failed', e);
      res.status(500).json({ ok: false, error: 'Could not react to that post right now.' });
    }
    return;
  }

  if (body.action === 'postComments' || body.action === 'addComment') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    const postId = String(body.postId || '');
    if (!postId) { res.status(400).json({ ok: false, error: 'Missing post.' }); return; }
    const text = String(body.body || '').trim().slice(0, 1000);
    if (body.action === 'addComment' && !text) { res.status(400).json({ ok: false, error: 'Write something first.' }); return; }
    try {
      const post = await canViewPost(serviceKey, email, postId);
      if (!post) { res.status(200).json({ ok: false, error: 'That post is no longer available.' }); return; }
      if (body.action === 'postComments') {
        res.status(200).json({ ok: true, comments: await fetchPostComments(serviceKey, postId) });
      } else {
        res.status(200).json({ ok: true, comment: await addPostComment(serviceKey, email, post, postId, text) });
      }
    } catch (e) {
      console.error('VA ' + body.action + ' failed', e);
      res.status(500).json({ ok: false, error: e.message || 'Comments are unavailable right now.' });
    }
    return;
  }

  if (body.action === 'deleteComment') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    const commentId = String(body.commentId || '');
    if (!commentId) { res.status(400).json({ ok: false, error: 'Missing comment.' }); return; }
    try {
      await deletePostComment(serviceKey, email, commentId);
      res.status(200).json({ ok: true });
    } catch (e) {
      res.status(200).json({ ok: false, error: e.message });
    }
    return;
  }

  if (body.action === 'myScorecards' || body.action === 'myGameScores') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    try {
      if (body.action === 'myScorecards') res.status(200).json({ ok: true, scorecards: await fetchMyScorecards(serviceKey, email) });
      else res.status(200).json({ ok: true, scores: await fetchMyGameScores(serviceKey, email) });
    } catch (e) {
      console.error('VA ' + body.action + ' failed', e);
      res.status(500).json({ ok: false, error: 'Could not load that right now.' });
    }
    return;
  }

  if (body.action === 'eventPosters') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    try {
      const posters = await fetchEventPosters(serviceKey);
      res.status(200).json({ ok: true, posters });
    } catch (e) {
      console.error('VA eventPosters fetch failed', e);
      res.status(500).json({ ok: false, error: 'Could not load event posters right now.' });
    }
    return;
  }

  if (body.action === 'addEventPoster') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    if (!(await isVaDashboardAdmin(email))) { res.status(403).json({ ok: false, error: 'Only LAVA Automation admins can add event posters.' }); return; }
    // Posters are the focal content of the slideshow (not a thumbnail
    // alongside text like a post photo), so a slightly larger cap than
    // createPost's 2,000,000 — still just a safety net against a broken/
    // malicious client, the real size limiting happens client-side via
    // compressImageDataUrl() before this ever gets sent.
    if (typeof body.image !== 'string' || !body.image.startsWith('data:image/') || body.image.length > 2_500_000) {
      res.status(400).json({ ok: false, error: 'Please attach a valid image.' }); return;
    }
    const caption = body.caption ? String(body.caption).trim().slice(0, 120) : '';
    try {
      const poster = await createEventPoster(serviceKey, email, body.image, caption);
      res.status(200).json({ ok: true, poster });
    } catch (e) {
      console.error('VA addEventPoster failed', e);
      res.status(500).json({ ok: false, error: 'Could not save that poster right now.' });
    }
    return;
  }

  if (body.action === 'deleteEventPoster') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    if (!(await isVaDashboardAdmin(email))) { res.status(403).json({ ok: false, error: 'Only LAVA Automation admins can remove event posters.' }); return; }
    const posterId = String(body.posterId || '');
    if (!posterId) { res.status(400).json({ ok: false, error: 'Missing poster.' }); return; }
    try {
      await deleteEventPosterRow(serviceKey, posterId);
      res.status(200).json({ ok: true });
    } catch (e) {
      console.error('VA deleteEventPoster failed', e);
      res.status(400).json({ ok: false, error: e.message || 'Could not remove that poster right now.' });
    }
    return;
  }

  if (body.action === 'notifications') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    try {
      const rows = await fetchNotifications(serviceKey, email);
      const notifications = rows.map(r => ({ id: r.id, type: r.type || 'reaction', actorEmail: r.actor_email, actorName: r.actor_name, postId: r.post_id, postSnippet: r.post_body_snippet, createdAt: r.created_at, read: !!r.read_at }));
      res.status(200).json({ ok: true, notifications });
    } catch (e) {
      console.error('VA notifications fetch failed', e);
      res.status(500).json({ ok: false, error: 'Could not load notifications right now.' });
    }
    return;
  }

  if (body.action === 'markNotificationsRead') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    try {
      await markNotificationsRead(serviceKey, email);
      res.status(200).json({ ok: true });
    } catch (e) {
      console.error('VA markNotificationsRead failed', e);
      res.status(500).json({ ok: false, error: 'Could not update notifications right now.' });
    }
    return;
  }

  if (body.action === 'gameLeaderboard') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    const game = String(body.game || '');
    if (!GAME_SLUGS.has(game)) { res.status(400).json({ ok: false, error: 'Unknown game.' }); return; }
    try {
      const [rows, myScore] = await Promise.all([
        fetchGameLeaderboard(serviceKey, game),
        fetchMyGameScore(serviceKey, game, email)
      ]);
      res.status(200).json({ ok: true, entries: rows.map(r => ({ name: r.player_name, score: r.score })), myScore });
    } catch (e) {
      console.error('VA gameLeaderboard fetch failed', e);
      res.status(500).json({ ok: false, error: 'Could not load the leaderboard right now.' });
    }
    return;
  }

  if (body.action === 'submitGameScore') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    const game = String(body.game || '');
    const score = Math.round(Number(body.score));
    if (!GAME_SLUGS.has(game)) { res.status(400).json({ ok: false, error: 'Unknown game.' }); return; }
    if (!Number.isFinite(score) || score < 0 || score > 1000000) { res.status(400).json({ ok: false, error: 'Invalid score.' }); return; }
    try {
      const result = await submitGameScore(serviceKey, email, game, score);
      const rows = await fetchGameLeaderboard(serviceKey, game);
      res.status(200).json({ ok: true, ...result, entries: rows.map(r => ({ name: r.player_name, score: r.score })) });
    } catch (e) {
      console.error('VA submitGameScore failed', e);
      res.status(500).json({ ok: false, error: 'Could not save your score right now.' });
    }
    return;
  }

  // Sunnyside Farm only — see fetchFarmSimState()/saveFarmSimState() above.
  // `state` is null for a first-time player (no row saved yet), never an
  // error — the game treats that as "start a fresh farm".
  if (body.action === 'farmSimLoad') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    try {
      const state = await fetchFarmSimState(serviceKey, email);
      res.status(200).json({ ok: true, state });
    } catch (e) {
      console.error('VA farmSimLoad failed', e);
      res.status(500).json({ ok: false, error: 'Could not load your farm right now.' });
    }
    return;
  }

  if (body.action === 'farmSimSave') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    if (!body.state || typeof body.state !== 'object') { res.status(400).json({ ok: false, error: 'Invalid farm state.' }); return; }
    try {
      await saveFarmSimState(serviceKey, email, body.state);
      res.status(200).json({ ok: true });
    } catch (e) {
      console.error('VA farmSimSave failed', e);
      res.status(500).json({ ok: false, error: 'Could not save your farm right now.' });
    }
    return;
  }

  // Personal Budgeting only — see fetchBudgetState()/saveBudgetState()
  // above. `state` is null for a first-time user (no row saved yet); the
  // client seeds its own default categories in that case, not the server.
  if (body.action === 'budgetLoad') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    try {
      const state = await fetchBudgetState(serviceKey, email);
      res.status(200).json({ ok: true, state });
    } catch (e) {
      console.error('VA budgetLoad failed', e);
      res.status(500).json({ ok: false, error: 'Could not load your budget right now.' });
    }
    return;
  }

  if (body.action === 'budgetSave') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    if (!body.state || typeof body.state !== 'object') { res.status(400).json({ ok: false, error: 'Invalid budget state.' }); return; }
    try {
      await saveBudgetState(serviceKey, email, body.state);
      res.status(200).json({ ok: true });
    } catch (e) {
      console.error('VA budgetSave failed', e);
      res.status(500).json({ ok: false, error: 'Could not save your budget right now.' });
    }
    return;
  }

  // See logClientError() above. Deliberately not gated on verifyVaToken —
  // the pre-login code-entry screen has no token yet, and it's exactly the
  // kind of place a bug would otherwise go unnoticed.
  if (body.action === 'logClientError') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false }); return; }
    if (!body.message || typeof body.message !== 'string') { res.status(400).json({ ok: false }); return; }
    try {
      await logClientError(serviceKey, {
        message: String(body.message).slice(0, 500),
        stack: typeof body.stack === 'string' ? body.stack.slice(0, 4000) : null,
        page: typeof body.page === 'string' ? body.page.slice(0, 200) : null,
        url: typeof body.url === 'string' ? body.url.slice(0, 500) : null,
        line: Number.isFinite(body.line) ? body.line : null,
        col: Number.isFinite(body.col) ? body.col : null,
        user_email: typeof body.email === 'string' ? body.email.slice(0, 200) : null,
        user_agent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 300) : null
      });
      res.status(200).json({ ok: true });
    } catch (e) {
      console.error('VA logClientError failed', e);
      res.status(500).json({ ok: false });
    }
    return;
  }

  // Floating Messenger-style chat widget — see the doc-comment paragraph
  // above and the helper functions above the Victory Volcano section.
  if (body.action === 'chatConversations') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    try {
      const conversations = await fetchChatConversations(serviceKey, email);
      res.status(200).json({ ok: true, conversations });
    } catch (e) {
      console.error('VA chatConversations failed', e);
      res.status(500).json({ ok: false, error: 'Could not load your messages right now.' });
    }
    return;
  }

  if (body.action === 'chatHistory') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    const withEmail = String(body.withEmail || '').trim().toLowerCase();
    if (!withEmail || !EMAIL_RE.test(withEmail)) { res.status(400).json({ ok: false, error: 'Invalid conversation.' }); return; }
    try {
      const clearedAt = await fetchChatClear(serviceKey, email, withEmail);
      const messages = await fetchChatThread(serviceKey, email, withEmail, 300, clearedAt);
      markChatRead(serviceKey, email, withEmail).catch(() => {});
      res.status(200).json({ ok: true, messages });
    } catch (e) {
      console.error('VA chatHistory failed', e);
      res.status(500).json({ ok: false, error: 'Could not load that conversation right now.' });
    }
    return;
  }

  if (body.action === 'chatSend') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    const toEmail = String(body.toEmail || '').trim().toLowerCase();
    const text = String(body.body || '').trim().slice(0, 2000);
    if (!toEmail || !EMAIL_RE.test(toEmail)) { res.status(400).json({ ok: false, error: 'Invalid recipient.' }); return; }
    if (!text) { res.status(400).json({ ok: false, error: 'Message is empty.' }); return; }
    if (toEmail === email.toLowerCase()) { res.status(400).json({ ok: false, error: "You can't message yourself." }); return; }
    try {
      const recipientOk = toEmail.endsWith(INTERNAL_DOMAIN) || await vaAccountApproved(toEmail);
      if (!recipientOk) { res.status(400).json({ ok: false, error: 'That person is not available to message.' }); return; }
      const name = await displayNameFor(serviceKey, email);
      const row = await insertChatMessage(serviceKey, email, toEmail, text);
      const outPayload = { id: row.id, senderEmail: email, senderName: name, recipientEmail: toEmail, body: text, createdAt: row.created_at };
      await Promise.all([
        sendChatBroadcast(serviceKey, deriveChatChannel(toEmail), 'message', outPayload),
        sendChatBroadcast(serviceKey, deriveChatChannel(email), 'message', outPayload)
      ]);
      res.status(200).json({ ok: true, message: outPayload });
    } catch (e) {
      console.error('VA chatSend failed', e);
      res.status(500).json({ ok: false, error: 'Could not send that message right now.' });
    }
    return;
  }

  if (body.action === 'chatMarkRead') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    const withEmail = String(body.withEmail || '').trim().toLowerCase();
    if (!withEmail || !EMAIL_RE.test(withEmail)) { res.status(400).json({ ok: false, error: 'Invalid conversation.' }); return; }
    try {
      await markChatRead(serviceKey, email, withEmail);
      res.status(200).json({ ok: true });
    } catch (e) {
      console.error('VA chatMarkRead failed', e);
      res.status(500).json({ ok: false, error: 'Could not update that right now.' });
    }
    return;
  }

  // "Delete conversation" — see the doc comment above fetchChatClear()
  // above. Only hides the thread from this viewer going forward; the
  // other participant's copy, and the rows themselves, are untouched.
  if (body.action === 'chatDeleteConversation') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    const withEmail = String(body.withEmail || '').trim().toLowerCase();
    if (!withEmail || !EMAIL_RE.test(withEmail)) { res.status(400).json({ ok: false, error: 'Invalid conversation.' }); return; }
    try {
      await setChatClear(serviceKey, email, withEmail);
      res.status(200).json({ ok: true });
    } catch (e) {
      console.error('VA chatDeleteConversation failed', e);
      res.status(500).json({ ok: false, error: 'Could not delete that conversation right now.' });
    }
    return;
  }

  if (body.action === 'updateNickname') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    const nickname = String(body.nickname || '').trim().slice(0, 40);
    try {
      await saveNickname(serviceKey, email, nickname);
      res.status(200).json({ ok: true, nickname });
    } catch (e) {
      console.error('VA updateNickname failed', e);
      res.status(500).json({ ok: false, error: 'Could not save that nickname right now.' });
    }
    return;
  }

  if (body.action === 'mintSopToken') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    if (!process.env.SOP_SSO_SECRET) { res.status(500).json({ ok: false, error: 'SOP single sign-on is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    try {
      const [profile, isAdmin] = await Promise.all([
        email.endsWith(INTERNAL_DOMAIN) ? findInternalProfile(serviceKey, email) : findVaBasicProfile(serviceKey, email),
        isVaDashboardAdmin(email)
      ]);
      const name = (profile && (profile.nickname || profile.name)) || '';
      const ssoToken = mintSopSsoToken(email, isAdmin);
      res.status(200).json({ ok: true, ssoToken, name, isAdmin });
    } catch (e) {
      console.error('VA mintSopToken failed', e);
      res.status(500).json({ ok: false, error: 'Could not prepare SOP sign-in right now.' });
    }
    return;
  }

  if (body.action === 'votePoll') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    const postId = String(body.postId || '');
    const optionIndex = Number(body.optionIndex);
    if (!postId) { res.status(400).json({ ok: false, error: 'Missing post.' }); return; }
    try {
      const postR = await fetch(`${SUPABASE_URL}/rest/v1/va_home_posts?id=eq.${encodeURIComponent(postId)}&select=poll_options`, {
        headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
      });
      const postRows = postR.ok ? await postR.json() : [];
      const options = postRows[0] && postRows[0].poll_options;
      if (!Array.isArray(options) || !options.length) { res.status(400).json({ ok: false, error: 'That post has no poll.' }); return; }
      if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= options.length) { res.status(400).json({ ok: false, error: 'Invalid poll option.' }); return; }
      await castPollVote(serviceKey, email, postId, optionIndex);
      const tallies = await fetchPollTallies(serviceKey, [postId], email);
      res.status(200).json({ ok: true, poll: { options, ...(tallies[postId] || { counts: {}, total: 0, myVote: optionIndex }) } });
    } catch (e) {
      console.error('VA votePoll failed', e);
      res.status(500).json({ ok: false, error: 'Could not record your vote right now.' });
    }
    return;
  }

  if (body.action === 'followUser') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    const targetEmail = String(body.targetEmail || '').trim().toLowerCase();
    if (!targetEmail || !EMAIL_RE.test(targetEmail)) { res.status(400).json({ ok: false, error: 'Invalid user.' }); return; }
    if (targetEmail === email.toLowerCase()) { res.status(400).json({ ok: false, error: 'You can’t follow yourself.' }); return; }
    try {
      const result = await toggleFollow(serviceKey, email, targetEmail);
      res.status(200).json({ ok: true, ...result });
    } catch (e) {
      console.error('VA followUser failed', e);
      res.status(500).json({ ok: false, error: 'Could not update that follow right now.' });
    }
    return;
  }

  if (body.action === 'listFollows') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const kind = body.kind === 'following' ? 'following' : 'followers';
    const rawTarget = String(body.targetEmail || '').trim().toLowerCase();
    const targetGiven = rawTarget && EMAIL_RE.test(rawTarget);
    // See fetchFollowRelationEmails()'s own comment — this query doesn't
    // need the verified viewer e-mail at all when the caller already
    // passed a targetEmail (always true today — both call sites in
    // VADashboard.html pass one explicitly), so it starts at the same
    // time as the auth check instead of after it.
    const [email, relationEmails] = await Promise.all([
      verifyVaToken(body.token),
      targetGiven ? fetchFollowRelationEmails(serviceKey, rawTarget, kind) : Promise.resolve(null)
    ]);
    if (!email) { res.status(200).json({ ok: false }); return; }
    const targetEmail = targetGiven ? rawTarget : email;
    try {
      const emails = targetGiven ? relationEmails : await fetchFollowRelationEmails(serviceKey, targetEmail, kind);
      const results = await listFollows(serviceKey, email, emails);
      res.status(200).json({ ok: true, kind, targetEmail, results });
    } catch (e) {
      console.error('VA listFollows failed', e);
      res.status(500).json({ ok: false, error: 'Could not load that list right now.' });
    }
    return;
  }

  if (body.action === 'searchUsers') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    const query = String(body.query || '').trim().slice(0, 60);
    if (!query) { res.status(200).json({ ok: true, results: [] }); return; }
    try {
      const results = await searchUsers(serviceKey, email, query);
      res.status(200).json({ ok: true, results });
    } catch (e) {
      console.error('VA searchUsers failed', e);
      res.status(500).json({ ok: false, error: 'Could not search right now.' });
    }
    return;
  }

  if (body.action === 'viewProfile') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    const targetEmail = String(body.targetEmail || '').trim().toLowerCase();
    if (!targetEmail || !EMAIL_RE.test(targetEmail)) { res.status(400).json({ ok: false, error: 'Invalid user.' }); return; }
    try {
      const isSelf = targetEmail === email.toLowerCase();
      const [va, viewerIsAdmin, targetIsAdmin, followers, viewerFollowing, targetFollowing, rawPosts, viewerIsInternal, targetIsInternal] = await Promise.all([
        targetEmail.endsWith(INTERNAL_DOMAIN) ? findInternalProfile(serviceKey, targetEmail) : findVaProfile(serviceKey, targetEmail),
        isVaDashboardAdmin(email),
        isVaDashboardAdmin(targetEmail),
        countFollowers(serviceKey, targetEmail),
        fetchFollowing(serviceKey, email),
        fetchFollowing(serviceKey, targetEmail),
        fetchUserPosts(serviceKey, targetEmail),
        isInternalTeamMember(serviceKey, email),
        targetEmail.endsWith(INTERNAL_DOMAIN) ? isInternalTeamMember(serviceKey, targetEmail) : Promise.resolve(false)
      ]);
      if (!va) { res.status(200).json({ ok: false, error: 'That user could not be found.' }); return; }
      const isFollowing = viewerFollowing.has(targetEmail);
      const followsYou = targetFollowing.has(email.toLowerCase());
      // Posting is open to everyone, but a profile's own post history is
      // more exposing than one post surfacing in a shared feed — shown
      // in full to the account itself, to any VA Dashboard admin
      // (checking in on a VA doesn't require that VA to have followed
      // them back), to any internal team member either viewing or being
      // viewed (isInternalTeamMember() — broader than the admin-only
      // checkbox, per Andy's call that ordinary internal-team visibility
      // shouldn't be admin-gated), or to anyone with a *mutual* follow with
      // this account. A post that was itself written by an admin (company
      // announcement) still always shows regardless, same as Home.
      const canSeeAll = isSelf || viewerIsAdmin || viewerIsInternal || targetIsInternal || (isFollowing && followsYou);
      const visiblePosts = rawPosts.filter(p => canSeeAll || p.author_is_admin);
      const pollPostIds = visiblePosts.filter(p => Array.isArray(p.poll_options) && p.poll_options.length).map(p => p.id);
      const [reactions, tallies, comments] = await Promise.all([
        fetchReactionsSummary(serviceKey, visiblePosts.map(p => p.id), email),
        fetchPollTallies(serviceKey, pollPostIds, email),
        fetchCommentCounts(serviceKey, visiblePosts.map(p => p.id))
      ]);
      const posts = visiblePosts.map(r => ({
        commentCount: comments.counts[r.id] || 0,
        id: r.id, authorEmail: r.author_email, authorName: r.author_name, authorPhoto: r.author_photo,
        authorIsAdmin: !!r.author_is_admin, authorFollowing: isFollowing,
        body: r.body, feeling: r.feeling || null, photo: r.photo || null, createdAt: r.created_at, updatedAt: r.updated_at,
        reactionCount: reactions[r.id].count, reacted: reactions[r.id].reacted,
        poll: Array.isArray(r.poll_options) && r.poll_options.length
          ? { options: r.poll_options, ...(tallies[r.id] || { counts: {}, total: 0, myVote: null }) }
          : null
      }));
      // HR fields (check-in status, VA type, start date, next check-in,
      // the exact retention reason) are only for the account itself and
      // for LAVA staff/admins. Any other signed-in VA gets just what the
      // profile page shows: name, nickname, photo, agency/position, and a
      // plain inactive flag (for the "Inactive" badge) in place of the
      // retention value itself.
      const canSeeHr = isSelf || viewerIsAdmin || viewerIsInternal;
      const vaOut = canSeeHr ? va : (va.kind === 'internal'
        ? { kind: 'internal', name: va.name || '', nickname: va.nickname || '', photoUrl: va.photoUrl || '', position: va.position || '', inactive: va.status === 'inactive' }
        : { kind: 'va', name: va.name || '', nickname: va.nickname || '', photoUrl: va.photoUrl || '', agencyName: va.agencyName || '', inactive: INACTIVE_RETENTION.has(va.retention) });
      res.status(200).json({
        ok: true, email: targetEmail, va: vaOut, isAdmin: targetIsAdmin, isSelf,
        followers, following: targetFollowing.size,
        isFollowing, followsYou,
        morePostsHidden: !canSeeAll && visiblePosts.length < rawPosts.length,
        posts, commentsEnabled: comments.enabled
      });
    } catch (e) {
      console.error('VA viewProfile failed', e);
      res.status(500).json({ ok: false, error: 'Could not load that profile right now.' });
    }
    return;
  }

  // ===== Victory Volcano (phd.html) ===== — gated on a phd token (Internal
  // Data's Security Level for the 'phd' branch), not a VA token like
  // everything above this point.
  if (body.action === 'vvListEmployees') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyPhdToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    try {
      const employees = await vvListEmployeesDb(serviceKey);
      res.status(200).json({ ok: true, employees });
    } catch (e) {
      console.error('vvListEmployees failed', e);
      res.status(500).json({ ok: false, error: 'Could not load the employee roster.' });
    }
    return;
  }

  // Powers the Nominate flow's "Internal Team" / "VA" honoree picker.
  if (body.action === 'vvNominationRoster') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyPhdToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    try {
      const [internal, vas] = await Promise.all([vvActiveInternalRoster(serviceKey), vvActiveVaRoster(serviceKey)]);
      res.status(200).json({ ok: true, internal, vas });
    } catch (e) {
      console.error('vvNominationRoster failed', e);
      res.status(500).json({ ok: false, error: 'Could not load the nomination roster.' });
    }
    return;
  }

  if (body.action === 'vvKvGet') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyPhdToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    const key = String(body.key || '');
    if (!key) { res.status(400).json({ ok: false, error: 'Missing key.' }); return; }
    try {
      const value = await vvKvGetDb(serviceKey, key);
      res.status(200).json({ ok: true, value });
    } catch (e) {
      console.error('vvKvGet failed', e);
      res.status(500).json({ ok: false, error: 'Could not read that key.' });
    }
    return;
  }

  if (body.action === 'vvKvSet') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyPhdToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    const key = String(body.key || '');
    if (!key) { res.status(400).json({ ok: false, error: 'Missing key.' }); return; }
    try {
      await vvKvSetDb(serviceKey, key, body.value ?? null);
      res.status(200).json({ ok: true });
    } catch (e) {
      console.error('vvKvSet failed', e);
      res.status(500).json({ ok: false, error: 'Could not save that key.' });
    }
    return;
  }

  if (body.action === 'vvKvDelete') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyPhdToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    const key = String(body.key || '');
    if (!key) { res.status(400).json({ ok: false, error: 'Missing key.' }); return; }
    try {
      await vvKvDeleteDb(serviceKey, key);
      res.status(200).json({ ok: true });
    } catch (e) {
      console.error('vvKvDelete failed', e);
      res.status(500).json({ ok: false, error: 'Could not delete that key.' });
    }
    return;
  }

  // Fired when a PH Director admin approves a Victory Volcano nomination or
  // win/milestone post — see createVvCrossPost() above for why
  // author_is_admin is always true here.
  if (body.action === 'vvCrossPost') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyPhdToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    const text = String(body.text || '').trim();
    if (!text) { res.status(400).json({ ok: false, error: 'Missing text.' }); return; }
    const photo = typeof body.photo === 'string' && body.photo ? body.photo : null;
    try {
      const id = await createVvCrossPost(serviceKey, text, photo);
      res.status(200).json({ ok: true, id });
    } catch (e) {
      console.error('vvCrossPost failed', e);
      res.status(500).json({ ok: false, error: 'Could not post to VA Dashboard.' });
    }
    return;
  }

  // Fired when a PH Director admin deletes a nomination/win post whose
  // approval previously cross-posted it (see vvCrossPost above) — removes
  // that copy from VA Dashboard too.
  if (body.action === 'vvDeleteCrossPost') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyPhdToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    const postId = String(body.postId || '');
    const bodyExact = String(body.text || '');
    if (!postId && !bodyExact) { res.status(400).json({ ok: false, error: 'Missing postId or text.' }); return; }
    try {
      await deleteVvCrossPost(serviceKey, postId ? { postId } : { bodyExact });
      res.status(200).json({ ok: true });
    } catch (e) {
      console.error('vvDeleteCrossPost failed', e);
      res.status(500).json({ ok: false, error: 'Could not delete that VA Dashboard post.' });
    }
    return;
  }

  const serviceKey = process.env.SUPABASE_SERVICE_KEY;
  if (!serviceKey) { res.status(500).json({ error: 'Server is not configured yet.' }); return; }
  if (!process.env.SESSION_SECRET) { res.status(500).json({ error: 'SESSION_SECRET is not configured yet on the server.' }); return; }

  const email = String(body.email || '').trim().toLowerCase();
  if (!email || !EMAIL_RE.test(email)) { res.status(400).json({ ok: false, error: 'Please enter a valid e-mail address.' }); return; }

  if (body.action === 'submitSignup') {
    try {
      const [eligibility, existing] = await Promise.all([
        checkVaEligibility(serviceKey, email),
        findVaAccount(serviceKey, email),
      ]);
      if (!eligibility.ok) {
        res.status(200).json({ ok: false, notFound: true, error: eligibility.error });
        return;
      }
      if (existing.length) {
        const status = existing[0].status;
        if (status === 'approved') { res.status(200).json({ ok: false, alreadyApproved: true, error: 'You already have an approved account — just sign in instead.' }); return; }
        if (status === 'denied') { res.status(200).json({ ok: false, error: 'Your previous request was denied. Contact your admin if you believe this is a mistake.' }); return; }
        res.status(200).json({ ok: false, pending: true, error: 'You already have a pending request — an admin will review it soon.' });
        return;
      }
      const name = eligibility.name || '';
      const id = crypto.randomUUID();
      const r = await fetch(`${SUPABASE_URL}/rest/v1/va_accounts`, {
        method: 'POST',
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation'
        },
        body: JSON.stringify([{ id, name, email, status: 'pending' }])
      });
      const text = await r.text();
      const data = text ? JSON.parse(text) : null;
      if (!r.ok) {
        res.status(500).json({ ok: false, error: (data && (data.message || JSON.stringify(data))) || 'Could not submit your signup.' });
        return;
      }

      const emailBody = '<div style="font-family:Arial,sans-serif;font-size:14px;color:#222">'
        + '<p>A VA signed up for VA Dashboard access.</p>'
        + '<p style="margin:6px 0"><b>Name:</b> ' + escHtml(name) + '<br>'
        + '<b>Email:</b> ' + escHtml(email) + '</p>'
        + '<p>This sign-up did not use a verification code, so confirm it\'s really them before approving. '
        + 'Review and accept or deny it in the Fulfillment Team portal (VA Dashboard sign-ups): '
        + '<a href="https://lava-automation.vercel.app/ft.html">open the Fulfillment Team portal</a>.</p>'
        + '<p style="color:#888;font-size:12px">Sent automatically from the LAVA Automation Tracker Console.</p></div>';
      await sendMail(ANDY_EMAIL, 'New VA Dashboard signup: ' + (name || email), emailBody);

      // No token on purpose — see the 'submitSignup' doc comment at the
      // top of this file. Once approved, they sign in with a login code.
      res.status(200).json({ ok: true, pending: true });
    } catch (e) {
      console.error('VA signup failed', e);
      res.status(500).json({ ok: false, error: 'Could not submit your signup right now.' });
    }
    return;
  }

  if (body.action === 'requestCode') {
    try {
      // These two reads don't depend on each other, so run them
      // concurrently instead of back to back — the e-mail step below
      // (an external mail relay) is already the slow part of this
      // request; no reason to also pay two round trips in sequence here.
      const [eligibility, existing] = await Promise.all([
        checkVaEligibility(serviceKey, email),
        findVaAccount(serviceKey, email),
      ]);
      if (!eligibility.ok) {
        res.status(200).json({ ok: false, notFound: true, error: eligibility.error });
        return;
      }
      if (!existing.length) { res.status(200).json({ ok: false, notSignedUp: true, error: 'No account found for this e-mail — please sign up first.' }); return; }
      const status = existing[0].status;
      if (status === 'pending') { res.status(200).json({ ok: false, pending: true, error: 'Your account is still pending admin approval.' }); return; }
      if (status === 'denied') { res.status(200).json({ ok: false, error: 'Your signup request was denied. Contact your admin if you believe this is a mistake.' }); return; }

      const code = currentCode(email);
      const emailBody = '<div style="font-family:Arial,sans-serif;font-size:14px;color:#222">'
        + '<p>Your VA Dashboard sign-in code is:</p>'
        + '<p style="font-size:28px;font-weight:700;letter-spacing:4px;margin:14px 0">' + code + '</p>'
        + '<p>This code expires in about 10 minutes. If you didn’t request this, you can ignore this e-mail.</p>'
        + '<p style="color:#888;font-size:12px">Sent automatically from the LAVA Automation Tracker Console.</p></div>';
      const sent = await sendMail(email, 'Your VA Dashboard sign-in code', emailBody);
      if (!sent) { res.status(500).json({ ok: false, error: 'Could not send a code right now — please try again shortly.' }); return; }
      res.status(200).json({ ok: true });
    } catch (e) {
      console.error('VA requestCode failed', e);
      res.status(500).json({ ok: false, error: 'Could not send a code right now.' });
    }
    return;
  }

  if (body.action === 'verifyCode') {
    const lockedMins = await loginLockedMinutes(serviceKey, email);
    if (lockedMins) { res.status(200).json({ ok: false, locked: true, error: lockedMessage(lockedMins) }); return; }
    if (!isValidCode(email, body.code)) {
      const nowLocked = await recordLoginFail(serviceKey, email);
      if (nowLocked) { res.status(200).json({ ok: false, locked: true, error: lockedMessage(nowLocked) }); return; }
      res.status(200).json({ ok: false, error: 'That code is incorrect or has expired. Please request a new one.' });
      return;
    }
    await clearLoginFails(serviceKey, email);

    try {
      const existing = await findVaAccount(serviceKey, email);
      if (!existing.length) { res.status(200).json({ ok: false, notSignedUp: true, error: 'No account found for this e-mail — please sign up first.' }); return; }
      const status = existing[0].status;
      if (status === 'pending') { res.status(200).json({ ok: false, pending: true, error: 'Your account is still pending admin approval.' }); return; }
      if (status === 'denied') { res.status(200).json({ ok: false, error: 'Your signup request was denied. Contact your admin if you believe this is a mistake.' }); return; }
      // Re-checked here too (requestCode already checked it above, via
      // checkVaEligibility) in case retention/status flipped in the few
      // minutes between requesting the code and typing it back in. This
      // branch doesn't already know if the email is external VA or
      // internal staff, so it checks both via accountStillActive().
      if (!(await accountStillActive(email))) { res.status(200).json({ ok: false, error: 'This account is no longer active. Contact your admin if you believe this is a mistake.' }); return; }
      res.status(200).json({ ok: true, email, name: existing[0].name || '', token: mintVaToken(email) });
    } catch (e) {
      console.error('VA login failed', e);
      res.status(500).json({ ok: false, error: 'Could not sign you in right now.' });
    }
    return;
  }

  res.status(400).json({ ok: false, error: 'Unknown action.' });
};
