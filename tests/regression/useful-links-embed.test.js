// Regression test for opening certain Useful Links/Templates links inside
// the app (ulEmbedModal) instead of a new tab. Only links whose domain was
// verified not to block iframe embedding (HubSpot, Google Docs, Google
// Sheets — see ulIsEmbeddable()) get this treatment; everything else keeps
// opening in a new tab as before, since most sites block third-party
// framing and there's no reliable way to detect that in advance. Verifies:
// eligible links are marked and clicking one opens the modal with the
// right title/src/"open in a new tab" href (including one nested inside a
// folder), a non-eligible link is left as a plain unmarked link, and the
// modal closes via its Close button, the backdrop, and Escape.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });

    await page.evaluate(() => {
      usefulLinks.length = 0;
      usefulLinks.push(
        { id: 'l1', name: 'Onboarding Doc', url: 'https://docs.google.com/document/d/abc123/edit', pos: 0, isFolder: false, folderId: null },
        { id: 'f1', name: 'Templates', url: '', pos: 1, isFolder: true, folderId: null },
        { id: 'l2', name: 'Rate Sheet', url: 'https://sheets.google.com/spreadsheets/d/xyz789/edit', pos: 2, isFolder: false, folderId: 'f1' },
        { id: 'l3', name: 'Booking Link', url: 'https://meetings.hubspot.com/alicia225', pos: 3, isFolder: false, folderId: null },
        { id: 'l4', name: 'Carrier Portal', url: 'https://example.com/portal', pos: 4, isFolder: false, folderId: null },
      );
      usefulFoldersExpanded.add('f1');
      saveUsefulLinksLocal();
      renderUsefulLinks();
    });

    // Eligible domains (Google Docs, Google Sheets — including one nested
    // inside a folder — and HubSpot) are all marked embeddable...
    const embeddableTexts = await page.$$eval('.ul-link[data-ul-embeddable]', els => els.map(el => el.textContent));
    assert(embeddableTexts.length === 3, 'Expected exactly 3 links marked embeddable (2 Google + 1 HubSpot), got ' + embeddableTexts.length + ': ' + embeddableTexts.join(', '));
    assert(embeddableTexts.includes('Onboarding Doc'), 'Expected the Google Docs link to be marked embeddable');
    assert(embeddableTexts.includes('Rate Sheet'), 'Expected the Google Sheets link (nested in a folder) to be marked embeddable');
    assert(embeddableTexts.includes('Booking Link'), 'Expected the HubSpot link to be marked embeddable');

    // ...a non-matching domain is left as a plain link, untouched.
    const carrierPortalEmbeddable = await page.evaluate(() => {
      const links = Array.from(document.querySelectorAll('.ul-link'));
      const el = links.find(a => a.textContent === 'Carrier Portal');
      return el ? el.hasAttribute('data-ul-embeddable') : null;
    });
    assert(carrierPortalEmbeddable === false, 'Expected the non-whitelisted domain link to NOT be marked embeddable, got: ' + carrierPortalEmbeddable);

    // Clicking an eligible link opens the modal instead of navigating away.
    const modalHiddenBefore = await page.evaluate(() => document.getElementById('ulEmbedModal').getAttribute('aria-hidden'));
    assert(modalHiddenBefore === 'true', 'Expected the embed modal to start hidden');

    await page.click('.ul-link:has-text("Onboarding Doc")');
    await page.waitForTimeout(150);
    let state = await page.evaluate(() => ({
      open: document.getElementById('ulEmbedModal').classList.contains('open'),
      ariaHidden: document.getElementById('ulEmbedModal').getAttribute('aria-hidden'),
      title: document.getElementById('ulEmbedTitle').textContent,
      frameSrc: document.getElementById('ulEmbedFrame').src,
      openTabHref: document.getElementById('ulEmbedOpenTab').href,
    }));
    assert(state.open && state.ariaHidden === 'false', 'Expected the embed modal to open after clicking an eligible link');
    assert(state.title === 'Onboarding Doc', 'Expected the modal title to be the link name, got: ' + state.title);
    assert(state.frameSrc === 'https://docs.google.com/document/d/abc123/edit', 'Expected the iframe src to be the Google Doc URL, got: ' + state.frameSrc);
    assert(state.openTabHref === 'https://docs.google.com/document/d/abc123/edit', 'Expected "Open in a new tab" to point at the same URL, got: ' + state.openTabHref);

    // Close button works and clears the iframe src.
    await page.click('#ulEmbedClose');
    await page.waitForTimeout(150);
    state = await page.evaluate(() => ({
      open: document.getElementById('ulEmbedModal').classList.contains('open'),
      // .getAttribute (not the .src property) — an empty src attribute
      // resolves the *property* to the current page's own URL, which is
      // normal DOM behavior, not evidence the attribute wasn't cleared.
      frameSrc: document.getElementById('ulEmbedFrame').getAttribute('src'),
    }));
    assert(!state.open, 'Expected the Close button to close the embed modal');
    assert(!state.frameSrc, 'Expected the iframe src attribute to be cleared after closing, got: ' + state.frameSrc);

    // Reopen with the folder-nested link, close via the backdrop this time.
    await page.click('.ul-link:has-text("Rate Sheet")');
    await page.waitForTimeout(150);
    let isOpen = await page.evaluate(() => document.getElementById('ulEmbedModal').classList.contains('open'));
    assert(isOpen, 'Expected clicking the folder-nested Google Sheets link to open the embed modal');
    // Click near a corner, not the scrim's bounding-box center — the
    // centered modal sits on top of that exact point (higher z-index), so
    // a center click would hit the modal instead of the backdrop behind it.
    await page.click('#ulEmbedScrim', { position: { x: 10, y: 10 } });
    await page.waitForTimeout(150);
    isOpen = await page.evaluate(() => document.getElementById('ulEmbedModal').classList.contains('open'));
    assert(!isOpen, 'Expected clicking the backdrop to close the embed modal');

    // Reopen once more, close via Escape.
    await page.click('.ul-link:has-text("Booking Link")');
    await page.waitForTimeout(150);
    isOpen = await page.evaluate(() => document.getElementById('ulEmbedModal').classList.contains('open'));
    assert(isOpen, 'Expected clicking the HubSpot link to open the embed modal');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    isOpen = await page.evaluate(() => document.getElementById('ulEmbedModal').classList.contains('open'));
    assert(!isOpen, 'Expected Escape to close the embed modal');
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
