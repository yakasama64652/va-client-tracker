# CLAUDE.md

Project-specific rules for working on the LAVA Automation VA Dashboard app, distilled from how the Insurance Games have actually been built this session. These are conventions to follow, not aspirational tech choices — see the "Not used" note under Engine/Rendering before assuming a library is available.

## Engine / rendering

- **Default: vanilla HTML5 Canvas 2D, not Phaser 3.** Most Insurance Games in `games/` (Risk Quest, Peril Defender, LAVA Farm, Agency Simulator, Cover Quest, etc.) are single self-contained `.html` files using the raw Canvas 2D API — no game engine, no build step, no bundler. Default to this: it's what lets a game embed as a plain iframe `src` with zero dependencies and no breaking changes to the dashboard shell.
- **Phaser 3 is an approved option for a new game, loaded via a pinned CDN `<script>` tag** — see `games/claim_dash.html` for the reference implementation (Phaser 3.80.1 from cdnjs, `pixelArt: true`, `roundPixels: true`, `scale: { mode: Phaser.Scale.FIT }`, Arcade physics with `gravity: { y: 0 }`). **There is no npm/bundler pipeline anywhere in this app** — `package.json` only has a devDependency for an HTML-minify build script, and no page `import`s anything. `npm install phaser` would sit unused in `node_modules`; a direct `<script src="https://cdnjs.cloudflare.com/ajax/libs/phaser/<pinned-version>/phaser.min.js">` in that one game's `<head>` is the only way a third-party JS library actually reaches one of these static pages — same pattern already used for Google Fonts. Pin an exact version at least two weeks old, the same rule as any other CDN load in this app.
- **There's no `<PixelGameCanvas />`-style reusable component, and there doesn't need to be.** This app has no React/Vue/any component framework. The "reusable" unit here is the whole self-contained `.html` file — that's what already gives each game clean mount/unmount behavior for free: a game's entire DOM, JS, and (if using Phaser) its `Phaser.Game` instance live inside one iframe document, and the browser tears the whole thing down the moment the dashboard swaps that iframe's `src` to a different game. A Phaser game should still call `game.destroy(true)` on its own "Main Menu" button and on `pagehide` (see `claim_dash.html`'s `destroyGame()`) for tidiness and to allow a clean in-page restart, but this is not load-bearing against a memory leak the way it would be in a persistent SPA.
- **Pixel art rendering**: canvas element gets `image-rendering: pixelated; image-rendering: crisp-edges;` in CSS. For a raw Canvas 2D game, also set `ctx.imageSmoothingEnabled = false` on the drawing context — always set both, one without the other still blurs on some browsers. For a Phaser game, `pixelArt: true` + `roundPixels: true` in the game config covers the canvas-internal half; the CSS rule above (targeting `canvas` generically, since Phaser injects its own element) still has to be added by hand.
- **Native low-res canvas, scaled up via CSS/Phaser Scale.FIT.** Draw at a small internal resolution (e.g. 384×240, 480×320) and let the canvas scale up crisply via CSS (vanilla Canvas games) or `Phaser.Scale.FIT` within a CSS-sized parent container (Phaser games — see `claim_dash.html`'s `.stage-wrap`). Never draw at a large internal resolution and shrink down — that blurs pixel art either way.
- **No audio library is wired into most games.** `games/claim_dash.html` is the one exception — it pastes **ZzFX** (github.com/KilledByAPixel/ZzFX, MIT, ~1KB, the `ZzFXMicro.js` build) inline, verbatim from upstream rather than reconstructed from memory, for a zero-dependency 8/16-bit-style pickup sound. If another game wants sound, copy that same inlined block rather than re-fetching/re-deriving it, and don't reach for a bigger audio library or sample-based sound — it doesn't match this app's "every game is one flat file" convention.

## Wiring a new game into the dashboard

A new game needs **all three** of these updated together, or the leaderboard silently no-ops (the postMessage listener gates on `GAMES[data.game]` existing):

1. `VADashboard.html` — add an entry to the `GAMES` object (`const GAMES = {...}`): `'slug-name': { label: 'Display Name', file: 'game_file.html' }`.
2. `VADashboard.html` — add a sidebar nav button under Insurance Games: `<button type="button" class="dash-nav-item dash-nav-sub" data-nav="game-slug-name">...<span>Display Name</span></button>`. The `game-` prefix is stripped generically (`key.slice(5)`) to get the slug — no per-game mapping code needed beyond the button itself.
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

## Pixel art asset sourcing — verify before every single use

This is the rule that matters most and has been enforced on every asset this session, no exceptions:

1. **Before using any asset pack, find and read its license file.** Known-good packs used so far: Kenney.nl (always CC0 — public domain, commercial use explicit, no attribution required), Farm RPG 16x16, Sunnyside World Asset Pack, Bitglow Asset Pack (personal + commercial use allowed, modification allowed, no reselling/redistributing the raw files). If a pack has no bundled license file and you can't identify its source with confidence, **ask the user** before using it — don't assume.
2. **AI-generated images are a distinct case.** Filenames like `gen-<uuid>.png` are a strong tell. These never come with a license file. **Always ask the user whether they generated it themselves and hold commercial usage rights**, even if a previous asset in the same session was already confirmed — confirm per batch/folder, not just once for the whole project.
3. **AI-generated "concept art" vs. usable sprites are different things.** Large single-angle illustrations with painterly shading (hero portraits, scene mockups) are not game-ready sprites even when properly licensed — wrong scale, wrong angle, often no transparency, inconsistent with this app's top-down pixel-art style. Check each file before committing to using it; don't assume a whole batch is usable just because one piece is.
4. **Background removal for AI-generated images**: these are frequently delivered on a solid-color backdrop (not actually transparent, even when the PNG has an alpha channel — check with a pixel sample, don't assume). Remove it with a **flood-fill from the canvas border inward** (background is the one region guaranteed to touch every edge; real sprites are disconnected islands the flood fill won't reach), not a naive global color-key — a global key risks eating into shadows/dark details inside a sprite that happen to be a similar tone. A per-step color-distance tolerance of ~15-20 (on a 0-255 RGB scale) has worked well in practice.
5. **Precise cropping**: use a small Node/PowerShell script to scan for alpha-channel bounding boxes or color-boundary runs (row/column scans checking where opacity or color changes) rather than eyeballing pixel coordinates from a shrunk preview image. Verify every crop by saving it standalone and viewing it (upscaled with nearest-neighbor, e.g. 6-10x) before wiring it into a game — confirm alignment before, not after, integrating it into the actual game file.
6. **Every game owns a copy of its own assets** in `games/<name>_assets/`, even when reusing a sprite already used by another game (e.g. the Risk Quest Agency building is copied into both `games/agency_sim_assets/` and `games/cover_quest_assets/` rather than one game reaching into another's folder). The root `game assets/` directory is the working/source library — never referenced directly from a shipped game.
7. **Document provenance inline** in the game file, next to the `ASSETS` object or the relevant `Image()` load: name the source pack/file, confirm its license status in one line, and note any cross-game reuse. Future readers (including future Claude sessions) should never have to re-derive where a sprite came from or whether it's safe to use.

## Insurance game design conventions

- **Coverage categories used across these games**: Personal Auto, Personal Home, Commercial Auto, Commercial Property, and occasionally a narrower add-on like Flood/Water Backup when a scenario specifically calls for it (e.g. drain/sewer backup, which a standard Home policy usually excludes). Pick realistic scenario-to-category mappings — these games are training material, not just trivia, so a "correct" answer should hold up as actually correct insurance guidance.
- **Tone**: "mischief over tragedy" (borrowed from in-repo design docs, but true of every game here) — hazards, enemies, and wrong answers are low-stakes and forgiving. A wrong quiz answer just says "try again," not a penalty; a roaming hazard/enemy (e.g. a lawnmower) bumps the player back rather than causing real harm.
- **Quiz/scenario format**: a short, concrete scenario description, 3 multiple-choice answers, immediate feedback with a one-line explanation of *why* the correct answer is correct (not just "✅ Correct!"). This is what makes the game teach something rather than just gate progress.

## Verification workflow (every change, no exceptions)

1. Syntax-check: extract `<script>` blocks from any modified `.html` file and run `new Function(src)` on each; `require()` any modified `.js` file under `api/`.
2. `node tests/run-all.js` — expect 33/33. A single isolated failure that passes clean on an immediate re-run is accepted as environment flakiness, not a regression (this has recurred on `sop-frozen-header.test.js`, `useful-links-crud.test.js`, `modal-accessibility.test.js`, `music-player.test.js`, and `activity-calendar.test.js` at various points — none tied to the actual change being made each time). A failure that repeats identically across re-runs and is plausibly related to the change is not flakiness — investigate it.
3. `git add` specific files only, never `-A` or `.`.
4. Commit with a detailed message explaining *why*, ending with `Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>`.
5. `git push origin main`, then poll `gh api repos/yakasama64652/va-client-tracker/commits/<SHA>/status --jq '.state'` until `success`/`failure` (often worth backgrounding — deploy status reporting has been slow/flaky at times this session).
6. Verify live with `curl -s -o /dev/null -w "%{http_code}\n" "https://lava-automation.vercel.app/<path>"` — the production domain is **lava-automation.vercel.app**, not `va-client-tracker.vercel.app`.
