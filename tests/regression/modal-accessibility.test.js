// Regression test for the accessibility pass: every true full-screen
// modal must be announced as role="dialog" aria-modal="true" (the two
// floating, non-blocking widgets — the scratch notepad and compose panel
// — are role="dialog" only, since the page behind them stays interactive
// and aria-modal="true" would incorrectly tell assistive tech otherwise).
// Also: opening a modal must move focus into it, and closing it must
// restore focus to whatever triggered the open — via a stack, so a modal
// opened from inside another modal (paired scorecard + note) unwinds in
// the right order.
const { withPage, assert, BASE_URL } = require('../helpers');

const TRUE_MODALS = ['drawer', 'scOverlay', 'vaProfileOverlay', 'carrierOverlay', 'cancelOverlay', 'picklistOverlay', 'templateSaveOverlay', 'signatureOverlay', 'repModal', 'cmdkBox'];
const NON_BLOCKING_DIALOGS = ['noteWidget', 'composeWidget'];

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    // The command palette (#cmdkBox) is created lazily on first use, unlike
    // every other modal here (already static HTML at page load) — force it
    // into existence first so the existence/attribute check below is fair.
    await page.evaluate(() => { ensureCmdPalette(); });

    const attrs = await page.evaluate(({ trueModals, nonBlocking }) => {
      const check = (id) => { const el = document.getElementById(id); return el ? { role: el.getAttribute('role'), modal: el.getAttribute('aria-modal') } : null; };
      const out = {};
      [...trueModals, ...nonBlocking].forEach(id => { out[id] = check(id); });
      return out;
    }, { trueModals: TRUE_MODALS, nonBlocking: NON_BLOCKING_DIALOGS });

    for (const id of TRUE_MODALS) {
      assert(attrs[id], `Modal #${id} not found in DOM`);
      assert(attrs[id].role === 'dialog', `#${id} expected role="dialog", got ${attrs[id].role}`);
      assert(attrs[id].modal === 'true', `#${id} expected aria-modal="true" (it has a real full-screen scrim), got ${attrs[id].modal}`);
    }
    for (const id of NON_BLOCKING_DIALOGS) {
      assert(attrs[id], `Dialog #${id} not found in DOM`);
      assert(attrs[id].role === 'dialog', `#${id} expected role="dialog", got ${attrs[id].role}`);
      assert(attrs[id].modal !== 'true', `#${id} is a floating, non-blocking panel — aria-modal="true" would wrongly tell assistive tech the page behind it is inert`);
    }

    // Focus-stack behavior: open picklistOverlay (simplest true modal to
    // drive directly), confirm focus lands inside it, then close and
    // confirm focus returns to the element that had it beforehand.
    await page.evaluate(() => {
      const btn = document.createElement('button');
      btn.id = '__test_trigger';
      btn.textContent = 'trigger';
      document.body.appendChild(btn);
      btn.focus();
    });
    let activeId = await page.evaluate(() => document.activeElement.id);
    assert(activeId === '__test_trigger', 'Setup: expected the test trigger button to be focused, got ' + activeId);

    await page.evaluate(() => openAddPicklistName('typeOfVa', null));
    await page.waitForTimeout(120);
    const insideModalAfterOpen = await page.evaluate(() => {
      const ov = document.getElementById('picklistOverlay');
      return ov.contains(document.activeElement);
    });
    assert(insideModalAfterOpen, 'Expected focus to move inside #picklistOverlay after opening it');

    await page.evaluate(() => closeAddPicklistName(false));
    activeId = await page.evaluate(() => document.activeElement.id);
    assert(activeId === '__test_trigger', `Expected focus to return to the trigger element after closing, got #${activeId}`);

    // Same check for the command palette specifically — it used to skip
    // the a11y focus-stack contract every other modal here follows.
    await page.evaluate(() => { document.getElementById('__test_trigger').focus(); });
    await page.evaluate(() => openCmdPalette());
    await page.waitForTimeout(120);
    const cmdkFocusedInput = await page.evaluate(() => document.activeElement.id === 'cmdkInput');
    assert(cmdkFocusedInput, 'Expected focus to move to #cmdkInput after opening the command palette');
    await page.evaluate(() => closeCmdPalette());
    activeId = await page.evaluate(() => document.activeElement.id);
    assert(activeId === '__test_trigger', `Expected focus to return to the trigger element after closing the command palette, got #${activeId}`);
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
