// Regression test: the Project Manager dropdowns offer "N/A" (not every
// agency has a Project Manager), and list it LAST rather than sorted into
// the middle of the names where it was easy to miss: the Agency drawer,
// the inline table editor, and the Filters panel. A name added via
// "+ Add New..." still sorts alphabetically above N/A.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });

    const r = await page.evaluate(() => {
      store.agency = [{ id: 'a1', agency: 'Test Agency', status: 'Active', projectManager: '' }];
      tab = 'agency'; refreshUI();
      const filter = [...document.querySelectorAll('select.filter')].find(x => /Project Manager/.test(x.options[0].text));
      openDrawer(0);
      const drawer = document.querySelector('#drawerBody select[data-k="projectManager"]');
      const out = {
        drawer: drawer ? [...drawer.options].map(o => o.value).filter(v => v && !/^__/.test(v)) : null,
        filter: filter ? [...filter.options].map(o => o.value).filter(Boolean) : null,
        inline: INLINE_EDIT_FIELDS['agency-projectManager'].opts().filter(Boolean),
      };
      try { closeDrawer(); } catch (e) {}
      picklists.projectManager = [...picklists.projectManager, 'Zed'].sort(picklistSort);
      out.afterAdd = picklists.projectManager.slice();
      return out;
    });
    for (const k of ['drawer', 'filter', 'inline']) {
      const list = (r[k] || []).filter(v => !/add new/i.test(v));
      assert(list.includes('N/A'), 'Expected N/A in the ' + k + ' Project Manager dropdown, got: ' + JSON.stringify(r[k]));
      assert(list[list.length - 1] === 'N/A', 'Expected N/A last in the ' + k + ' Project Manager dropdown, got: ' + JSON.stringify(list));
    }
    assert(r.afterAdd[r.afterAdd.length - 1] === 'N/A' && r.afterAdd.indexOf('Zed') === r.afterAdd.length - 2, 'Expected a newly added name to sort above N/A, got: ' + JSON.stringify(r.afterAdd));
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
