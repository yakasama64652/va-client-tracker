// Regression test for wireDebouncedSearch() — the shared helper that
// replaced ~9 near-identical search-box handlers (AM Hub, Activity
// History, SOP, the Reports/Scorecard drill-downs, the main dashboard
// search). Previously each one re-rendered its container synchronously on
// every keystroke (full innerHTML rebuild, replacing the input node) and
// always forced the caret to the end afterward — so clicking into the
// middle of a typed search term to fix a typo was impossible. Verifies:
// the re-render is debounced (doesn't fire before the delay), and typing
// a character in the middle of existing text lands the caret right after
// that character instead of snapping to the end.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });

    await page.evaluate(() => {
      store.agency = [{ id: 'ag1', agency: 'Acme Insurance', status: 'Active' }];
      store.vas = [];
      const vs = document.getElementById('viewSelect'); vs.value = 'reports';
      setView('reports');
      reportsSubView = 'accounts';
      renderReportsArea();
    });
    await page.waitForTimeout(300);

    // Debounced: the render behind amHubSearch shouldn't have run yet
    // immediately after typing (before the delay elapses).
    await page.click('#amHubSearchInput');
    await page.type('#amHubSearchInput', 'Acme', { delay: 10 });
    const beforeDebounce = await page.evaluate(() => amHubSearch);
    assert(beforeDebounce === '', 'Expected amHubSearch state to not update until the debounce delay elapses, got: ' + JSON.stringify(beforeDebounce));
    await page.waitForTimeout(300);
    const afterDebounce = await page.evaluate(() => amHubSearch);
    assert(afterDebounce === 'Acme', 'Expected amHubSearch state to update once the debounce delay elapses, got: ' + JSON.stringify(afterDebounce));

    // Caret preservation: typing a character at position 2 lands right
    // after it, not at the end of the string.
    await page.evaluate(() => { const el = document.getElementById('amHubSearchInput'); el.focus(); el.setSelectionRange(2, 2); });
    await page.keyboard.type('X');
    await page.waitForTimeout(300);
    const midEdit = await page.evaluate(() => { const el = document.getElementById('amHubSearchInput'); return { value: el.value, selStart: el.selectionStart, focused: document.activeElement === el }; });
    assert(midEdit.value === 'AcXme', 'Expected the character to land at the clicked position, got: ' + midEdit.value);
    assert(midEdit.selStart === 3, 'Expected the caret to stay right after the typed character (position 3), not jump to the end, got position: ' + midEdit.selStart);
    assert(midEdit.focused, 'Expected the search input to keep focus across the re-render');
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
