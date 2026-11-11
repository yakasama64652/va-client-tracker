# CLAUDE.md

Project-specific rules for working on the LAVA Automation VA Dashboard app, distilled from how the Insurance Games have actually been built this session. These are conventions to follow, not aspirational tech choices — see the "Not used" note under Engine/Rendering before assuming a library is available.

## Engine / rendering

- **Vanilla HTML5 Canvas 2D, not Phaser 3.** Every Insurance Game in `games/` (Risk Quest, Peril Defender, LAVA Farm, Agency Simulator, etc.) is a single self-contained `.html` file using the raw Canvas 2D API — no game engine, no build step, no bundler. Keep new games consistent with this: it's what lets a game embed as a plain iframe `src` with zero dependencies and no breaking changes to the dashboard shell. A Phaser 3 game (loaded via a pinned CDN `<script>` tag, since there's no bundler to npm-install it into) was tried once as a reference build and then deliberately removed — treat vanilla Canvas as the only pattern to follow unless the user explicitly asks for Phaser again.
- **There is no npm/bundler pipeline for this app's pages, and no component framework.** `package.json` only has a devDependency for an HTML-minify build script — no page `import`s anything, and nothing here is React/Vue/JSX. `npm install <some-client-library>` would sit unused in `node_modules`; the only way a third-party JS library reaches one of these static pages is a direct CDN `<script>` tag in that one game's `<head>`, the same pattern already used for Google Fonts. There's no reusable UI "component" the way a framework would have one — the self-contained `.html` file *is* the reusable unit, and that's what already gives each game clean mount/unmount for free (the whole page, DOM and JS together, is torn down by the browser the instant the dashboard swaps the iframe `src` to a different game).
- **Pixel art rendering**: canvas element gets `image-rendering: pixelated; image-rendering: crisp-edges;` in CSS, and the drawing context gets `ctx.imageSmoothingEnabled = false`. Always set both — one without the other still blurs on some browsers.
- **Native low-res canvas, scaled up via CSS.** Draw at a small internal resolution (e.g. 384×240, 480×320) and let the canvas element's CSS `width/height` (with the pixelated rendering above) scale it up crisply. Never draw at a large internal resolution and shrink via CSS — that blurs pixel art.
- **No audio library is wired into any game yet.** If a future game wants sound effects, **ZzFX** (github.com/KilledByAPixel/ZzFX, MIT, the `ZzFXMicro.js` build) is the right fit: a ~1KB zero-dependency single-function synth for retro 8/16-bit-style sound effects, pastable inline (no CDN load needed). Paste it in verbatim from upstream rather than reconstructing it from memory — it's dense, easy to get subtly wrong, and hard to debug once minified. Don't reach for a bigger audio library or sample-based sound — it doesn't match this app's "every game is one flat file" convention.

## Productivity Tool Simulators — a second, distinct category

Gmail Training (`games/gmail_sim.html`), Outlook Training (`games/outlook_sim.html`), Calendar Training (`games/gcal_sim.html`), and Teams Training (`games/teams_sim.html`) are the full planned set of realistic training simulators of real productivity apps — a deliberately different kind of artifact from the Insurance Games above, not a style drift to "fix":

- **Plain DOM/CSS, not Canvas.** These are text-and-icon-heavy app clones (lists, form inputs, popups), not pixel-art scenes — real `<div>`/`<input>`/`<textarea>` elements styled to match the real app is the right tool, not hand-drawn canvas chrome. Still a single self-contained `.html` file, still no build step, still iframe-able with zero dependencies — only the rendering technique differs from the games above.
- **No dedicated `_assets/` image folder.** Icons are **Material Symbols** (Google Fonts) on every simulator so far, including Outlook — there is no reliable CDN-hosted Fluent/Fabric MDL2 icon font to match Microsoft's apps with; Microsoft's own icon packages (`@fluentui/font-icons-mdl2`, `@uifabric/icons`) require a JS `initializeIcons()` call that pulls the font from an internal SharePoint CDN, confirmed via a websearch not to have a stable public CDN path worth depending on. Don't re-chase this for Teams either — Material Symbols plus the real app's actual color tokens and layout is what sells it (see below), and for Outlook/Teams specifically the *system* font stack (`'Segoe UI', Roboto, Arial, sans-serif`) gets the real Microsoft typeface for free on any Windows VA machine, no web font needed.
- **Visually accurate, not pixel-perfect.** Match the real app's actual layout structure, color tokens, and interaction patterns closely enough that it's unmistakably that app — but don't chase a specific production build's exact CSS, which changes constantly and isn't the point of the training. This includes real *structural* differences between apps, not just reskinning the same layout: Gmail toggles between a list view and a full-width thread view, while Outlook's hallmark is a true three-pane layout (folder list + message list + an always-visible reading pane beside it) — Outlook Training implements the real three-pane behavior rather than reusing Gmail's toggle. Likewise Outlook uses a follow-up flag (not a star) and colored Categories (not labels/tabs) — copy each app's actual vocabulary, not Gmail's. Calendar Training is structurally its own thing again: a real week-grid (hour rows x day columns) with overlapping-event layout (two events at the same time render side-by-side, which is how a VA actually spots a double-booking), Google Calendar's real named event colors (Tomato/Basil/Grape/Banana/Peacock, not generic color names), and a fixed fictional training week (so objective targets never go stale) rather than the real current date — the Today/Back/Next controls are still functionally real, they just only have seeded events on that one week. Teams Training is the most structurally distinct of the four: channels with threaded replies and reactions, 1:1 chats you can also start fresh, @mentions, a presence/status picker (Available/Busy/Do not disturb/etc., the real Teams labels), per-channel mute, and message pinning — none of which have an equivalent in the three mail/calendar sims, so it shares only the shell (start overlay, objectives panel, leaderboard bridge) with them, not any interaction pattern.
- **No real logos/branding** — copy functionality and layout, not trademarked marks, since this ships in a commercial product.
- **Scenario-driven like the games above, but not blocking.** A persistent, non-blocking checklist panel (objectives with live checkmarks as the VA's real actions satisfy each one) replaces the games' blocking quiz overlays, because the point is free use of a realistic interface, not gating progress behind multiple-choice questions.
- **Single-session, not persistent.** Like every Insurance Game (and unlike the database-backed Farm Sim save state), a simulator's seeded data resets every time it's opened — `submitGameScore` is already a best-score ratchet per playthrough, so this needs no new backend table.
- **Same 3-place wiring and leaderboard bridge as every Insurance Game** (see below). Nav placement: Andy placed Gmail Training inside the existing **"LAVA Simulators"** sidebar section (`simsSubgroup` — renamed from "Insurance Simulators", id unchanged, alongside Progressive/EZLynx/Applied Epic) rather than a separate section — a standalone "Productivity Tools" toggle section was built first and then removed in favor of this. Put future Productivity Tool Simulators there too unless told otherwise.

## Wiring a new game into the dashboard

A new game needs **all three** of these updated together, or the leaderboard silently no-ops (the postMessage listener gates on `GAMES[data.game]` existing):

1. `VADashboard.html` — add an entry to the `GAMES` object (`const GAMES = {...}`): `'slug-name': { label: 'Display Name', file: 'game_file.html' }`.
2. `VADashboard.html` — add a sidebar nav button: `<button type="button" class="dash-nav-item dash-nav-sub" data-nav="game-slug-name">...<span>Display Name</span></button>`, inside whichever `dash-nav-subgroup` fits the content — `gamesSubgroup` for an Insurance Game, `simsSubgroup` for a Productivity Tool Simulator (see above), or a new sibling toggle section entirely if neither fits (copy the `*ToggleBtn`/`*Subgroup` pattern plus its 3-line `onclick` wiring — nothing here is hardcoded to assume only one or two such sections exist). The `game-` prefix is stripped generically (`key.slice(5)`) to get the slug regardless of which subgroup it lives in — no per-game mapping code needed beyond the button itself. **Both `gamesSubgroup` and `simsSubgroup` are hidden (`nav-retired`) — the Learning Hub is the only visible entry to games/sims**, but the hidden buttons still supply each item's label and icon, so keep adding them. Also add the item to `LEARNING_SECTIONS` in `VADashboard.html`, or nobody can reach it.
3. `api/va-session.js` — add the same slug string to the `GAME_SLUGS` Set. This is the server-side allowlist `submitGameScore`/`fetchGameLeaderboard` check against.

**Removing a game** is the same three edits in reverse, plus deleting `games/<name>.html` and `games/<name>_assets/`. Grep the repo for the old slug afterward (`cover-quest`, `cover_quest`, `Cover Quest` style — try all three cases) to catch stray references in other games' doc comments.

**Never add a new file under `api/`** for a new game's backend needs — **Vercel's Hobby plan caps this project at 12 serverless functions per deployment**, and every top-level `.js` file in `api/` (not prefixed with `_`) counts as one. Route new server logic through the existing `api/va-session.js` as a new `action` branch instead.

## Leaderboard bridge (copy this pattern verbatim)

Every game that wants a leaderboard uses the same postMessage protocol — see `games/peril_defender.html` or `games/agency_sim.html` for a full reference implementation:

```js
var GAME_SLUG = 'your-slug'; // must match GAMES / GAME_SLUGS exactly
function saveHighScore(score){
  try{ window.parent.postMessage({ source:'lava-game', type:'gameOver', game:GAME_SLUG, score:Math.max(0,Math.round(score)) }, window.location.origin); }catch(e){}
}
function requestLeaderboard(){
  renderLeaderboard(null); // null = "Loading…" state
  try{ window.parent.postMessage({ source:'lava-game', type:'requestLeaderboard', game:GAME_SLUG }, window.location.origin); }catch(e){}
  clearTimeout(requestLeaderboard._t);
  requestLeaderboard._t = setTimeout(() => renderLeaderboard(undefined), 2500); // undefined = "only loads inside VA Dashboard" fallback
}
window.addEventListener('message', (e) => {
  if(e.origin !== window.location.origin) return;
  const data = e.data;
  if(!data || data.source !== 'lava-dashboard' || data.type !== 'leaderboard' || data.game !== GAME_SLUG) return;
  clearTimeout(requestLeaderboard._t);
  renderLeaderboard(data.entries || []);
});
```

`submitGameScore` on the server is a **ratchet** — it only ever keeps the highest score ever submitted for that player+game. Call `saveHighScore()` any time the in-game score/coins/gold total changes; never worry about calling it "too often." Label the UI as "Best X" (Best Gold Earned, Best Coins Earned), not "Current X" — it is never a live/current value.

## Standard game UI shape

Every game opens the same way (see `games/peril_defender.html`'s `#startOverlay`, or `games/agency_sim.html`): a `.panel`/`#startOverlay` with a kicker label, title, a short description, a `.lesson-grid` of the coverage concepts the game teaches, a Start button, and a leaderboard preview. Match this shape for new games — don't invent a different opening-screen convention.

Keep gameplay UI (HUD, dialogue, shop) **visible without scrolling the page**. If a layout needs a question/dialogue panel, prefer a fixed-height block with an idle placeholder state over an overlay that covers the play area, and prefer side-by-side columns (stage + shop) with internal scroll on the longer list over stacking everything vertically. See `games/agency_sim.html`'s `.dialogue`/`.shop-scroll` for the current reference layout.

## Pixel art asset sourcing

Everything in `game assets/` is fair game, with no license-verification gate — Andy has confirmed (2026-10-16) that he downloaded all of it himself and that's sufficient for him to use it in this app, including packs whose own readme says "non-commercial only" (e.g. Cute_Fantasy_Free, Mystic Woods/`TopDownHouse_*.png`) and packs with no bundled license file at all. Earlier sessions this project gated every asset on finding and reading a license file first and excluded anything non-commercial or unverified; that gate is lifted project-wide — don't re-raise it or re-litigate it per game/session, and don't ask the user to re-confirm packs already noted as "non-commercial" or "no license found" in an existing game's doc comment. Still worth knowing: a few existing games' doc comments assert packs like Sunnyside World or Farm RPG 16x16 as "verified commercial-safe" when no license file actually exists locally for them — that assertion can be treated as already-settled rather than something to re-audit, same as everything else here.

What still matters for quality, independent of licensing:

1. **AI-generated "concept art" vs. usable sprites are different things.** Large single-angle illustrations with painterly shading (hero portraits, scene mockups) are not game-ready sprites — wrong scale, wrong angle, often no transparency, inconsistent with this app's top-down pixel-art style. Check each file before committing to using it; don't assume a whole batch is usable just because one piece is. (Also still watch for a locked/watermarked preview sitting in an otherwise-usable folder — e.g. `sprites/characters/skeleton.png` turned out to be a "Premium Version!" promo image despite its siblings being clean; a quick look before wiring each file in still catches this.)
2. **Background removal for AI-generated images**: these are frequently delivered on a solid-color backdrop (not actually transparent, even when the PNG has an alpha channel — check with a pixel sample, don't assume). Remove it with a **flood-fill from the canvas border inward** (background is the one region guaranteed to touch every edge; real sprites are disconnected islands the flood fill won't reach), not a naive global color-key — a global key risks eating into shadows/dark details inside a sprite that happen to be a similar tone. A per-step color-distance tolerance of ~15-20 (on a 0-255 RGB scale) has worked well in practice.
3. **Precise cropping**: use a small Node/PowerShell script to scan for alpha-channel bounding boxes or color-boundary runs (row/column scans checking where opacity or color changes) rather than eyeballing pixel coordinates from a shrunk preview image. Verify every crop by saving it standalone and viewing it (upscaled with nearest-neighbor, e.g. 6-10x) before wiring it into a game — confirm alignment before, not after, integrating it into the actual game file.
4. **Every game owns a copy of its own assets** in `games/<name>_assets/`, even when reusing a sprite already used by another game (e.g. the Risk Quest Agency building is copied into both `games/agency_sim_assets/` and `games/cover_quest_assets/` rather than one game reaching into another's folder). The root `game assets/` directory is the working/source library — never referenced directly from a shipped game.
5. **Document provenance inline** in the game file, next to the `ASSETS` object or the relevant `Image()` load: name the source pack/file and note any cross-game reuse. Future readers (including future Claude sessions) should never have to re-derive where a sprite came from.

## Insurance game design conventions

- **Coverage categories used across these games**: Personal Auto, Personal Home, Commercial Auto, Commercial Property, and occasionally a narrower add-on like Flood/Water Backup when a scenario specifically calls for it (e.g. drain/sewer backup, which a standard Home policy usually excludes). Pick realistic scenario-to-category mappings — these games are training material, not just trivia, so a "correct" answer should hold up as actually correct insurance guidance.
- **Tone**: "mischief over tragedy" (borrowed from in-repo design docs, but true of every game here) — hazards, enemies, and wrong answers are low-stakes and forgiving. A wrong quiz answer just says "try again," not a penalty; a roaming hazard/enemy (e.g. a lawnmower) bumps the player back rather than causing real harm.
- **Quiz/scenario format**: a short, concrete scenario description, 3 multiple-choice answers, immediate feedback with a one-line explanation of *why* the correct answer is correct (not just "✅ Correct!"). This is what makes the game teach something rather than just gate progress.

## phd.html — the one page that isn't a flat static file

`phd.html` (PH Director's portal) is a deliberate, one-off exception to every
rule above about no-build-step static HTML: it's the built static output of
`victory volcano/` — a React + Vite + TypeScript SPA ("Victory Volcano", a
cross-department recognition feed) dropped in whole and integrated, with its
own Supabase Auth/login screen stripped out and replaced with the identity
this app's own login already resolves. Don't treat it as license to bring
React/a build step into the rest of the app — it's scoped to this one page
because the alternative (hand-porting a 7,600-line component to vanilla JS)
carried far more risk of introducing bugs than keeping it as-is.

- **Source of truth**: `victory volcano/` (its own `package.json`/
  `vite.config.ts`, `base: '/phd_assets/'`). `phd.html` and `phd_assets/` at
  the repo root are its *build output*, committed as plain static files —
  Vercel never runs `npm run build` for it; this project's own build step
  (`scripts/minify-build.js`) only minifies top-level `.html` files in
  place, which `phd.html` just rides along with harmlessly.
- **To make a change**: edit `victory volcano/src/*`, then
  `cd "victory volcano" && npm install && npm run build`, then copy
  `dist/index.html` → `phd.html` and everything else under `dist/`
  (`dist/assets/*`, plus every loose file `dist/` puts at its own root —
  currently `volcano.svg` and `lavaclip.gif`, both from
  `victory volcano/public/`, Vite's convention for a static file copied
  as-is rather than bundled) → `phd_assets/`. Delete the old content-hashed
  bundle under `phd_assets/assets/` once the new one is copied in — each
  build's filename hash changes, so the previous one is immediately dead
  weight, not a fallback. There is no watch/dev-server step in the deployed
  app — only the rebuild-and-copy above ships a change.
- **Identity, not Supabase Auth**: index.html mints a dedicated `phd` session
  token the same way team-leaders/training already do (`mintPhdToken`/
  `verifyPhdToken` in `api/_session.js`, gated on Internal Data's Security
  Level for the `'phd'` branch — see `api/google-login.js`), then stashes
  `{ email, token }` as `localStorage['lava_vv_identity']` right before
  redirecting. The React app reads that on boot instead of running its own
  login screen; if it's missing or the email isn't in the roster, it shows a
  plain message instead of the app.
- **Data layer**: Victory Volcano's own Supabase project/tables were never
  used — its actual persistence surface turned out to be one KV blob table
  (not the 8 relational tables its `data/repositories.ts` defines on paper,
  which the real app barely calls) plus an employee roster. Both now live in
  *this* app's own Supabase project (`vv_kv`, `vv_employees`, RLS-locked to
  the service role only, same posture as `internal_team_members`), accessed
  through new `vvKvGet`/`vvKvSet`/`vvKvDelete`/`vvListEmployees` actions in
  `api/va-session.js`, verified against the `phd` token — not client-side
  RLS with the anon key the way the original app did it.
- **Known gaps, not bugs**: AI-drafting (Anthropic) and Slack-notify both
  degrade gracefully (buttons disable / messages say so) since there's no
  Edge Function backend wired up for either — this was a deliberate scope
  cut, not something broken. Self-service team-edit (`updateMyTeam`) and
  first-run onboarding were dropped too; roster fields are edited directly
  in Supabase for now.

## Verification workflow (every change, no exceptions)

1. Syntax-check: extract `<script>` blocks from any modified `.html` file and run `new Function(src)` on each; `require()` any modified `.js` file under `api/`.
2. `node tests/run-all.js` — expect 33/33. A single isolated failure that passes clean on an immediate re-run is accepted as environment flakiness, not a regression (this has recurred on `sop-frozen-header.test.js`, `useful-links-crud.test.js`, `modal-accessibility.test.js`, `music-player.test.js`, and `activity-calendar.test.js` at various points — none tied to the actual change being made each time). A failure that repeats identically across re-runs and is plausibly related to the change is not flakiness — investigate it.
3. `git add` specific files only, never `-A` or `.`.
4. Commit with a detailed message explaining *why*, ending with `Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>`.
5. `git push origin main`, then poll `gh api repos/yakasama64652/va-client-tracker/commits/<SHA>/status --jq '.state'` until `success`/`failure` (often worth backgrounding — deploy status reporting has been slow/flaky at times this session).
6. Verify live with `curl -s -o /dev/null -w "%{http_code}\n" "https://lava-automation.vercel.app/<path>"` — the production domain is **lava-automation.vercel.app**, not `va-client-tracker.vercel.app`.
