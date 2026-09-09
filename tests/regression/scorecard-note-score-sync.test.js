// Regression test for: scorecard Total Percentage should live-fill the
// paired Client Note/Record's Score field — but only while that field is
// still in "auto-filled" mode (data-auto-filled="1"), and it must stop
// the moment a real keystroke lands, since a manual edit should never be
// silently overwritten by the scorecard.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    // Build the minimal DOM shape scSyncNoteScoreLive() expects, without
    // going through the full scorecard/drawer UI flow.
    await page.evaluate(() => {
      let ov = document.getElementById('scOverlay');
      if (!ov) { ov = document.createElement('div'); ov.id = 'scOverlay'; document.body.appendChild(ov); }
      ov.classList.add('paired');
      let drawer = document.getElementById('drawerBody');
      if (!drawer) { drawer = document.createElement('div'); drawer.id = 'drawerBody'; document.body.appendChild(drawer); }
      drawer.innerHTML = '<input data-k="score" value="0">';
      const scoreInput = drawer.querySelector('[data-k="score"]');
      scoreInput.dataset.autoFilled = '1';
    });

    // While auto-filled, calling the sync function should update the value.
    await page.evaluate(() => scSyncNoteScoreLive(87));
    let val = await page.evaluate(() => document.querySelector('#drawerBody [data-k="score"]').value);
    assert(val === '87' || val === 87, 'Expected auto-fill to set the note Score field to 87, got: ' + val);

    // A second sync call with a different value should still update it (still auto-filled).
    await page.evaluate(() => scSyncNoteScoreLive(92));
    val = await page.evaluate(() => document.querySelector('#drawerBody [data-k="score"]').value);
    assert(val === '92' || val === 92, 'Expected auto-fill to update the note Score field to 92, got: ' + val);

    // Simulate a real user keystroke, which should clear the auto-filled marker
    // (mirrors the {once:true} 'input' listener wired in openQuickNoteFromScorecard).
    await page.evaluate(() => {
      const scoreInput = document.querySelector('#drawerBody [data-k="score"]');
      scoreInput.addEventListener('input', () => { delete scoreInput.dataset.autoFilled; }, { once: true });
      scoreInput.value = '75';
      scoreInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const autoFilledAfterEdit = await page.evaluate(() => document.querySelector('#drawerBody [data-k="score"]').dataset.autoFilled);
    assert(autoFilledAfterEdit === undefined, 'Expected data-auto-filled to be cleared after a real keystroke, got: ' + autoFilledAfterEdit);

    // Once cleared, further scorecard changes must NOT overwrite the user's manual value.
    await page.evaluate(() => scSyncNoteScoreLive(99));
    val = await page.evaluate(() => document.querySelector('#drawerBody [data-k="score"]').value);
    assert(val === '75', 'Expected manual edit (75) to survive a later scorecard sync call, but it was overwritten to: ' + val);

    // Without the "paired" class (note opened independently, not from the scorecard),
    // sync must be a no-op even if the field happens to still be marked auto-filled.
    await page.evaluate(() => {
      document.getElementById('scOverlay').classList.remove('paired');
      const scoreInput = document.querySelector('#drawerBody [data-k="score"]');
      scoreInput.dataset.autoFilled = '1';
      scoreInput.value = '10';
    });
    await page.evaluate(() => scSyncNoteScoreLive(50));
    val = await page.evaluate(() => document.querySelector('#drawerBody [data-k="score"]').value);
    assert(val === '10', 'Expected sync to no-op when scOverlay is not "paired", but value changed to: ' + val);
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
