// Regression test: a VA marked Floating at one account who is then added to
// (or set Active at) a DIFFERENT account flips to "Reprofiled" at the old
// account automatically, logged in Activity History, and the new Active
// record shows a small "Reprofiled" tag beside the name. It fires on the
// save (drawer add, drawer edit, inline Retention edit), not on page load,
// so a Combo VA already Active elsewhere stays Floating until someone acts;
// Scout's Fixer offers those older pairs instead.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });

    await page.evaluate(() => {
      store.agency = [
        { id: 'a1', agency: 'Old Agency', status: 'Active' },
        { id: 'a2', agency: 'New Agency', status: 'Active' },
        { id: 'a3', agency: 'Combo Agency', status: 'Active' },
      ];
      store.vas = [
        { id: 'v1', agency_id: 'a1', name: 'Maria Santos', retention: 'Floating' },
        { id: 'v2', agency_id: 'a1', name: 'Pedro Reyes', retention: 'Floating' },
        { id: 'v3', agency_id: 'a3', name: 'Pedro Reyes', retention: 'Active' },
        { id: 'v4', agency_id: 'a1', name: 'Ana Cruz', retention: 'Floating' },
        { id: 'v5', agency_id: 'a2', name: 'ana  cruz', retention: '' },
        { id: 'v6', agency_id: 'a1', name: 'Joy Lim', retention: 'Floating' },
        { id: 'v7', agency_id: 'a2', name: 'Joy Lim', retention: '' },
      ];
      store.activity = [];
      tab = 'agency'; refreshUI();
    });

    // Loading the page alone changes nothing (Pedro is a Combo-style pair).
    const onLoad = await page.evaluate(() => store.vas.find(v => v.id === 'v2').retention);
    assert(onLoad === 'Floating', 'Expected no change just from loading, got: ' + onLoad);

    // 1. Add Maria to a different account as Active via the VA drawer.
    await page.evaluate(() => openVaDrawer('a2', null));
    await page.waitForTimeout(200);
    const added = await page.evaluate(async () => {
      const set = (k, val) => { const el = document.querySelector('#drawerBody [data-k="' + k + '"]'); el.value = val; };
      set('name', 'Maria Santos'); set('retention', 'Active');
      await saveVa();
      const nu = store.vas.find(v => v.agency_id === 'a2' && v.name === 'Maria Santos');
      return {
        old: store.vas.find(v => v.id === 'v1').retention,
        pedro: store.vas.find(v => v.id === 'v2').retention,
        log: (store.activity || []).map(a => a.detail || '').join(' | '),
        tag: nu ? vaReproTagHTML(nu) : '',
        card: nu ? vaCardHtml(nu, 'a2') : '',
        oldTag: vaReproTagHTML(store.vas.find(v => v.id === 'v1')),
        pedroTag: vaReproTagHTML(store.vas.find(v => v.id === 'v3')),
      };
    });
    assert(added.old === 'Reprofiled', 'Expected Maria\'s old Floating record to become Reprofiled, got: ' + added.old);
    assert(added.pedro === 'Floating', 'Expected an unrelated Floating VA untouched, got: ' + added.pedro);
    assert(/Maria Santos/.test(added.log) && /Floating → Reprofiled/.test(added.log) && /New Agency/.test(added.log), 'Expected an Activity History entry for the automatic change, got: ' + added.log);
    assert(/va-repro-tag/.test(added.tag) && /Old Agency/.test(added.tag), 'Expected a Reprofiled tag naming the old account, got: ' + added.tag);
    assert(/va-repro-tag/.test(added.card), 'Expected the VA card to show the Reprofiled tag');
    assert(added.oldTag === '' && added.pedroTag === '', 'Expected no tag on the old record or on an Active VA with no Reprofiled history');

    // 2. Inline Retention edit to Active (name matched case/spacing-insensitively).
    const inline = await page.evaluate(async () => {
      await commitInlineEdit('va-retention', 'v5', 'Active');
      return store.vas.find(v => v.id === 'v4').retention;
    });
    assert(inline === 'Reprofiled', 'Expected the inline Retention -> Active edit to reprofile Ana\'s old record, got: ' + inline);

    // 3. A non-Active retention doesn't trigger it.
    const notActive = await page.evaluate(async () => {
      await commitInlineEdit('va-retention', 'v7', 'Red Flag');
      return store.vas.find(v => v.id === 'v6').retention;
    });
    assert(notActive === 'Floating', 'Expected a non-Active retention to leave the Floating record alone, got: ' + notActive);

    // 3b. Retention filter "Active - Reprofiled": Active AND reprofiled only;
    //     a reprofiled VA who later resigned, or an ordinary Active VA, is out.
    const flt = await page.evaluate(() => {
      store.vas.push({ id: 'v8', agency_id: 'a1', name: 'Lea Tan', retention: 'Reprofiled' });
      store.vas.push({ id: 'v9', agency_id: 'a2', name: 'Lea Tan', retention: 'Resigned' });
      tab = 'agency'; refreshUI();
      const sel = [...document.querySelectorAll('select.filter')].find(x => /Retention: All/.test(x.options[0].text));
      const opt = sel ? [...sel.options].find(o => o.text === 'Active - Reprofiled') : null;
      const prevOpt = opt ? opt.previousElementSibling.text : '';
      filters.__vaRetention = opt ? opt.value : '__activeReprofiled';
      const names = store.vas.filter(v => vaPassesRowFilters(v)).map(v => v.name + '@' + v.agency_id).sort();
      const agencies = rows().map(r => r.agency).sort();
      filters.__vaRetention = '';
      return { hasOpt: !!opt, prevOpt, names, agencies };
    });
    assert(flt.hasOpt && flt.prevOpt === 'Active', 'Expected "Active - Reprofiled" in the Retention filter right after Active, got: ' + JSON.stringify(flt));
    assert(JSON.stringify(flt.names) === JSON.stringify(['Maria Santos@a2', 'ana  cruz@a2']), 'Expected only the Active reprofiled VAs (not resigned Lea, not plain Active Pedro), got: ' + flt.names.join(', '));
    assert(JSON.stringify(flt.agencies) === JSON.stringify(['New Agency']), 'Expected only the account holding them to remain, got: ' + flt.agencies.join(', '));

    // 4. The tag renders in the real Agency Accountability view: on the VA
    //    cards once the new account is opened, and in "VA Names Only".
    await page.evaluate(() => refreshUI());
    await page.click('text=New Agency');
    await page.waitForTimeout(400);
    const onCards = await page.evaluate(() => document.querySelectorAll('.va-card .va-repro-tag').length);
    assert(onCards >= 1, 'Expected a Reprofiled tag on the opened account\'s VA cards, got: ' + onCards);
    await page.click('text=VA Names Only');
    await page.waitForTimeout(400);
    const inList = await page.evaluate(() => document.querySelectorAll('.amd-list-item .va-repro-tag').length);
    assert(inList >= 2, 'Expected the Reprofiled icon beside Maria and Ana in the VA Names Only list, got: ' + inList);

    // 5. Scout's Fixer offers the pre-existing pair (approve to apply).
    const fix = await page.evaluate(() => {
      const f = scoutFixes(scoutCtx('all')).find(x => x.rec && x.rec.id === 'v2' && x.changes && x.changes.retention === 'Reprofiled');
      return f ? { conf: f.conf, reason: f.reason } : null;
    });
    assert(fix && fix.conf === 'medium' && /Combo Agency/.test(fix.reason), 'Expected Scout to suggest marking Pedro Reprofiled (Check this), got: ' + JSON.stringify(fix));
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
