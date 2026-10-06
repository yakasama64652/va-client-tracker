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

   POST body `{ action: 'requestCode', mode: 'signup'|'login', email }`:
   checks the e-mail's eligibility first (see checkVaEligibility()) — an
   @lavaautomation.com address (LAVA Automation's own staff) is checked
   against Internal Data's team directory, every other address against
   agency_vas (the main dashboard's own Virtual Assistants records); only
   a match can request a code, anyone else gets a rejection message
   tailored to which directory they should have been in. For 'login' mode
   also requires an existing va_accounts row; for 'signup' mode rejects if
   one already exists (same pending/approved/denied messaging as before).
   Once those checks pass, e-mails the current code to that address.

   POST body `{ action: 'verifyCode', mode: 'signup'|'login', email, code }`:
   recomputes the expected code and compares it (timingSafeEqual) against
   what was submitted. On success, 'signup' inserts a 'pending' row into
   va_accounts if one doesn't already exist and emails
   andy@lavaautomation.com so the signup doesn't go unnoticed — mirrors
   request-access.js's "pending, needs a human to approve" flow, but for
   VAs rather than LAVA Automation staff, and reviewed from its own panel
   on the Main Dashboard. It also mints and returns a token immediately
   (before approval), so VADashboard.html can save it and pick this
   account up automatically via 'verify' the next time they open the
   page once an admin approves it — no second separate login code
   needed. 'login' checks va_accounts for that email's current status
   before minting a session token the same way.

   POST body `{ action: 'profile', token }`: returns the signed-in
   account's own record for the post-login homepage — an
   @lavaautomation.com sign-in gets their Internal Data record (name,
   photo, designation) via findInternalProfile(), everyone else gets
   their Agency Accountability record (name, photo, check-in status,
   etc.) via findVaProfile(). Either way the photo shown is the exact
   same one an admin uploads for them elsewhere in the app, not a
   separate upload of its own.

   POST body `{ action: 'updateNickname', token, nickname }`: any
   signed-in account can set/clear their own nickname (saved to
   internal_team_members or agency_vas, whichever this account's profile
   actually comes from — see saveNickname()). Only matters for the admin
   in practice today, since createPost() prefers it over their real name
   when it's set, and only the admin's posts show anywhere.

   POST body `{ action: 'homeFeed', token }`: returns the company feed
   shown on the VA Dashboard homepage (va_home_posts, newest first) —
   any signed-in account can read it. Each post carries the author's
   e-mail (so a viewer's own posts can be picked out for their Profile
   tab and the edit/delete icons shown only on their own posts), a
   snapshot of their photo at post time, `updatedAt` (set once this post
   has been edited), and this viewer's own reactionCount/reacted for the
   heart button.

   POST body `{ action: 'createPost', token, body }`: publishes a new
   post to that same feed — but only if the token belongs to a VA
   Dashboard admin (see isVaDashboardAdmin()): an @lavaautomation.com
   account whose Internal Data row has 'va-dashboard' in
   allowed_branches, granted via Main Branch's own Internal Data > Edit
   Team Member > Allowed Branch(es) > "VA Dashboard" checkbox — the same
   mechanism that already gates the Main Branch login portals (see
   api/_session.js's emailAllowedForBranch doc comment). Everyone else
   gets a plain rejection. The post stores a snapshot of the admin's
   current name/nickname and photo rather than looking them up live on
   every read.

   POST body `{ action: 'updatePost', token, postId, body }` /
   `{ action: 'deletePost', token, postId }`: edits or deletes a post —
   but only the account whose e-mail matches that post's author_email
   (enforced in the query itself, not just checked beforehand — see
   updateHomePost()/deleteHomePost()). Not admin-gated separately since
   only an admin's posts exist to begin with; this is really "edit/delete
   your own", which happens to only ever be the admin today.

   POST body `{ action: 'reactPost', token, postId }`: toggles the
   signed-in account's own heart on a post — any signed-in account, not
   just admins. A second call un-reacts. Reacting (never un-reacting)
   drops a notification for that post's author, skipped if you're
   reacting to your own post (see toggleReaction()).

   POST body `{ action: 'notifications', token }`: returns the signed-in
   account's own notifications (va_notifications), newest first, each
   with a `read` flag.

   POST body `{ action: 'markNotificationsRead', token }`: marks all of
   the signed-in account's currently-unread notifications read — called
   when the notification bell's dropdown is opened, same pattern as a
   social feed's "seen" state.

   The 'profile' action above also returns `isAdmin` (same check) so the
   dashboard knows whether to show the real posting flow or the "coming
   soon" placeholder for this account.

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
const { mintVaToken, verifyVaToken, verifyVaTokenSignature, emailAllowedForBranch } = require('./_session');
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
    return { ok: true, name: member.name || '' };
  }
  const va = await findMainVaByEmail(serviceKey, email);
  if (!va) {
    return { ok: false, error: 'This e-mail isn’t on file as one of LAVA Automation’s Virtual Assistants. Please reach out to the LAVA team for assistance.' };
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

// Profile for an @lavaautomation.com sign-in — LAVA Automation's own
// staff, not a VA, so their homepage pulls from Internal Data's own
// record instead of agency_vas: the same photo an admin uploads for them
// there, and their designation as their "position" (Others falls back to
// its own free-text designation_other, same as Internal Data's own card
// does). kind:'internal' tells the front end to render the simpler
// name/e-mail/position layout instead of the VA one.
async function findInternalProfile(serviceKey, email) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/internal_team_members?email=ilike.${encodeURIComponent(email)}&select=name,photo_url,nickname,designation,designation_other&limit=1`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return null;
  const rows = await r.json();
  if (!Array.isArray(rows) || !rows.length) return null;
  const row = rows[0];
  const position = row.designation === 'Others' ? (row.designation_other || 'Others') : (row.designation || '');
  return { kind: 'internal', name: row.name || '', photoUrl: row.photo_url || '', nickname: row.nickname || '', position };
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

// Home feed — company announcements any signed-in account can read, but
// only a VA Dashboard admin (isVaDashboardAdmin()) can write to. RLS on
// va_home_posts has no policies at all — every read and write here goes
// through this server with the service-role key, never a direct client
// Supabase connection, so there's nothing for a policy to gate.
async function fetchHomePosts(serviceKey) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_home_posts?select=id,author_email,author_name,author_photo,body,created_at,updated_at&order=created_at.desc&limit=50`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  if (!r.ok) return [];
  return r.json();
}
async function createHomePost(serviceKey, email, text) {
  const profile = await findInternalProfile(serviceKey, email);
  const authorName = (profile && (profile.nickname || profile.name)) || 'LAVA Automation';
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
    body: JSON.stringify([{ id, author_email: email, author_name: authorName, author_photo: authorPhoto, body: text }])
  });
  const responseText = await r.text();
  const data = responseText ? JSON.parse(responseText) : null;
  if (!r.ok) throw new Error((data && (data.message || JSON.stringify(data))) || 'Could not save post.');
  const row = Array.isArray(data) ? data[0] : data;
  return { id: row.id, authorEmail: row.author_email, authorName: row.author_name, authorPhoto: row.author_photo, body: row.body, createdAt: row.created_at, updatedAt: row.updated_at };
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

// Whichever table this account's profile actually comes from — used
// for the name shown on a reaction notification (the reactor, not the
// post's author).
async function displayNameFor(serviceKey, email) {
  const profile = email.endsWith(INTERNAL_DOMAIN)
    ? await findInternalProfile(serviceKey, email)
    : await findVaProfile(serviceKey, email);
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
// they're reacting to their own post. Fails closed if the post doesn't
// exist: the insert's own foreign key would reject it anyway, this just
// gives a clearer error than a raw constraint violation.
async function toggleReaction(serviceKey, email, postId) {
  const checkR = await fetch(`${SUPABASE_URL}/rest/v1/va_post_reactions?post_id=eq.${encodeURIComponent(postId)}&reactor_email=eq.${encodeURIComponent(email)}&select=id`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  });
  const existing = checkR.ok ? await checkR.json() : [];
  if (Array.isArray(existing) && existing.length) {
    await fetch(`${SUPABASE_URL}/rest/v1/va_post_reactions?id=eq.${encodeURIComponent(existing[0].id)}`, {
      method: 'DELETE',
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
    });
    return { reacted: false };
  }
  const insertR = await fetch(`${SUPABASE_URL}/rest/v1/va_post_reactions`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal'
    },
    body: JSON.stringify([{ post_id: postId, reactor_email: email }])
  });
  if (!insertR.ok) {
    const text = await insertR.text().catch(() => '');
    throw new Error(text || 'Could not react to that post right now.');
  }
  try {
    const postR = await fetch(`${SUPABASE_URL}/rest/v1/va_home_posts?id=eq.${encodeURIComponent(postId)}&select=author_email,body`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
    });
    const postRows = postR.ok ? await postR.json() : [];
    const post = Array.isArray(postRows) && postRows[0];
    if (post && String(post.author_email || '').toLowerCase() !== email.toLowerCase()) {
      const actorName = await displayNameFor(serviceKey, email);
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

async function fetchNotifications(serviceKey, email) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/va_notifications?recipient_email=eq.${encodeURIComponent(email)}&select=id,actor_name,post_id,post_body_snippet,created_at,read_at&order=created_at.desc&limit=50`, {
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

// Insurance Games leaderboard — must match VADashboard.html's own GAMES
// object keys exactly, since that's the slug each game reports itself
// as over postMessage.
const GAME_SLUGS = new Set([
  'compliant-communicator', 'fraud-buster', 'insurance-crossword',
  'insurance-hangman', 'peril-defender', 'underwriter', 'harvest-hedge'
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
      const va = email.endsWith(INTERNAL_DOMAIN)
        ? await findInternalProfile(serviceKey, email)
        : await findVaProfile(serviceKey, email);
      const isAdmin = await isVaDashboardAdmin(email);
      res.status(200).json({ ok: true, email, va, isAdmin });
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
      const rows = await fetchHomePosts(serviceKey);
      const reactions = await fetchReactionsSummary(serviceKey, rows.map(r => r.id), email);
      const posts = rows.map(r => ({
        id: r.id, authorEmail: r.author_email, authorName: r.author_name, authorPhoto: r.author_photo,
        body: r.body, createdAt: r.created_at, updatedAt: r.updated_at,
        reactionCount: reactions[r.id].count, reacted: reactions[r.id].reacted
      }));
      res.status(200).json({ ok: true, posts });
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
    if (!(await isVaDashboardAdmin(email))) { res.status(200).json({ ok: false, error: 'Only an admin can post to the company feed.' }); return; }
    const text = String(body.body || '').trim().slice(0, 2000);
    if (!text) { res.status(400).json({ ok: false, error: 'Post cannot be empty.' }); return; }
    try {
      const post = await createHomePost(serviceKey, email, text);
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

  if (body.action === 'notifications') {
    const serviceKey = process.env.SUPABASE_SERVICE_KEY;
    if (!serviceKey) { res.status(500).json({ ok: false, error: 'Server is not configured yet.' }); return; }
    const email = await verifyVaToken(body.token);
    if (!email) { res.status(200).json({ ok: false }); return; }
    try {
      const rows = await fetchNotifications(serviceKey, email);
      const notifications = rows.map(r => ({ id: r.id, actorName: r.actor_name, postId: r.post_id, postSnippet: r.post_body_snippet, createdAt: r.created_at, read: !!r.read_at }));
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
      const rows = await fetchGameLeaderboard(serviceKey, game);
      const myScore = await fetchMyGameScore(serviceKey, game, email);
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

  const serviceKey = process.env.SUPABASE_SERVICE_KEY;
  if (!serviceKey) { res.status(500).json({ error: 'Server is not configured yet.' }); return; }
  if (!process.env.SESSION_SECRET) { res.status(500).json({ error: 'SESSION_SECRET is not configured yet on the server.' }); return; }

  const email = String(body.email || '').trim().toLowerCase();
  const mode = body.mode === 'signup' ? 'signup' : 'login';
  if (!email || !EMAIL_RE.test(email)) { res.status(400).json({ ok: false, error: 'Please enter a valid e-mail address.' }); return; }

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
      if (mode === 'login') {
        if (!existing.length) { res.status(200).json({ ok: false, notSignedUp: true, error: 'No account found for this e-mail — please sign up first.' }); return; }
        const status = existing[0].status;
        if (status === 'pending') { res.status(200).json({ ok: false, pending: true, error: 'Your account is still pending admin approval.' }); return; }
        if (status === 'denied') { res.status(200).json({ ok: false, error: 'Your signup request was denied. Contact your admin if you believe this is a mistake.' }); return; }
      } else if (existing.length) {
        const status = existing[0].status;
        if (status === 'approved') { res.status(200).json({ ok: false, alreadyApproved: true, error: 'You already have an approved account — just sign in instead.' }); return; }
        if (status === 'denied') { res.status(200).json({ ok: false, error: 'Your previous request was denied. Contact your admin if you believe this is a mistake.' }); return; }
        res.status(200).json({ ok: false, pending: true, error: 'You already have a pending request — an admin will review it soon.' });
        return;
      }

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
    if (!isValidCode(email, body.code)) {
      res.status(200).json({ ok: false, error: 'That code is incorrect or has expired. Please request a new one.' });
      return;
    }

    if (mode === 'signup') {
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
          + '<p>Review and accept or deny this request from Main Dashboard &gt; VA Accounts in the app.</p>'
          + '<p style="color:#888;font-size:12px">Sent automatically from the LAVA Automation Tracker Console.</p></div>';
        await sendMail(ANDY_EMAIL, 'New VA Dashboard signup: ' + (name || email), emailBody);

        // Minted now, not just after a later separate login code — lets
        // VADashboard.html save it immediately and pick this account up
        // automatically (via 'verify', above) the next time they open
        // the page, once an admin approves it, with no second code
        // needed. Grants nothing on its own: every real feature still
        // goes through verifyVaToken(), which keeps rejecting this
        // account until its status is actually 'approved'.
        res.status(200).json({ ok: true, pending: true, token: mintVaToken(email) });
      } catch (e) {
        console.error('VA signup failed', e);
        res.status(500).json({ ok: false, error: 'Could not submit your signup right now.' });
      }
      return;
    }

    // mode === 'login'
    try {
      const existing = await findVaAccount(serviceKey, email);
      if (!existing.length) { res.status(200).json({ ok: false, notSignedUp: true, error: 'No account found for this e-mail — please sign up first.' }); return; }
      const status = existing[0].status;
      if (status === 'pending') { res.status(200).json({ ok: false, pending: true, error: 'Your account is still pending admin approval.' }); return; }
      if (status === 'denied') { res.status(200).json({ ok: false, error: 'Your signup request was denied. Contact your admin if you believe this is a mistake.' }); return; }
      res.status(200).json({ ok: true, email, name: existing[0].name || '', token: mintVaToken(email) });
    } catch (e) {
      console.error('VA login failed', e);
      res.status(500).json({ ok: false, error: 'Could not sign you in right now.' });
    }
    return;
  }

  res.status(400).json({ ok: false, error: 'Unknown action.' });
};
