// Regression test for account edit rights (review item 44 + follow-up):
// everyone can read every account, but only its Account Manager (the
// agency's POC), her Executive Assistant and admins can change it.
//
// Two halves:
//  1. api/_access.js checkWrite() against a fake database: the server-side
//     rule that api/write.js applies to every save.
//  2. index.html as a signed-in AM (op 'myAccess' stubbed): her own
//     accounts are the default filter, someone else's account opens
//     view-only, and an inline edit on it is refused without a write.
const path = require('path');
const { withPage, assert, BASE_URL } = require('../helpers');

async function serverRule() {
  const { checkWrite } = require(path.join(__dirname, '..', '..', 'api', '_access.js'));
  const { allowedAmNames } = require(path.join(__dirname, '..', '..', 'api', '_mailview.js'));
  const members = [
    { name: 'Alicia Example', email: 'am1@example.com', designation: 'Account Manager (POC)', ea_for: '', status: 'active' },
    { name: 'Karla Sample', email: 'am2@example.com', designation: 'Account Manager (POC)', ea_for: '', status: 'active' },
    { name: 'Erin Helper', email: 'ea1@example.com', designation: 'Executive Assistant', ea_for: 'Alicia Example', status: 'active' }
  ];
  const T = {
    agency_accountability: [{ id: 'a1', agency: 'Acme', poc: 'Alicia' }, { id: 'a2', agency: 'Beacon', poc: 'Karla' }, { id: 'a3', agency: 'Nobody', poc: 'Unassigned' }],
    agency_vas: [{ id: 'v1', agency_id: 'a1', retention: 'Active' }, { id: 'v2', agency_id: 'a2', retention: 'Floating' }],
    client_notes: [{ id: 'n1', agency: 'Acme' }, { id: 'n2', agency: 'Beacon' }],
    scorecards: [], sops: [], agency_carriers: []
  };
  const db = {
    async select(p) {
      const [t, q0] = p.split('?'); const q = decodeURIComponent(q0 || '');
      let rows = T[t] || [];
      const eq = /([A-Za-z_]+)=eq\.([^&]+)/.exec(q); if (eq) rows = rows.filter(r => String(r[eq[1]]) === eq[2]);
      const inn = /([A-Za-z_]+)=in\.\(([^)]*)\)/.exec(q); if (inn) { const vals = inn[2].split(',').map(s => s.replace(/"/g, '')); rows = rows.filter(r => vals.includes(String(r[inn[1]]))); }
      return rows;
    }
  };
  const who = (email, enforced = true, admin = false) => ({ db, email, enforced, admin, amNames: allowedAmNames(email, members) });
  const cases = [
    ['AM edits her own agency', who('am1@example.com'), { table: 'agency_accountability', op: 'update', payload: { notes: 'x' }, match: { col: 'id', val: 'a1' } }, true],
    ['AM edits another AM\'s agency', who('am1@example.com'), { table: 'agency_accountability', op: 'update', payload: { notes: 'x' }, match: { col: 'id', val: 'a2' } }, false],
    ['EA edits the AM she supports', who('ea1@example.com'), { table: 'agency_vas', op: 'update', payload: { name: 'x' }, match: { col: 'id', val: 'v1' } }, true],
    ['EA edits another AM\'s VA', who('ea1@example.com'), { table: 'agency_vas', op: 'update', payload: { name: 'x' }, match: { col: 'id', val: 'v2' } }, false],
    ['AM logs a note on another AM\'s account', who('am1@example.com'), { table: 'client_notes', op: 'insert', payload: { id: 'n9', agency: 'Beacon' } }, false],
    ['AM adds an agency for someone else', who('am1@example.com'), { table: 'agency_accountability', op: 'insert', payload: { id: 'a9', poc: 'Karla' } }, false],
    ['AM edits an unassigned account', who('am1@example.com'), { table: 'agency_accountability', op: 'update', payload: { notes: 'x' }, match: { col: 'id', val: 'a3' } }, false],
    ['anyone stamps "last viewed"', who('am1@example.com'), { table: 'agency_accountability', op: 'update', payload: { lastViewedBy: 'x', lastViewedAt: 't' }, match: { col: 'id', val: 'a2' } }, true],
    ['Floating -> Reprofiled bookkeeping', who('am1@example.com'), { table: 'agency_vas', op: 'update', payload: { retention: 'Reprofiled' }, match: { col: 'id', val: 'v2' } }, true],
    ['non-admin bulk wipe', who('am1@example.com'), { table: 'client_notes', op: 'delete', matchNot: { col: 'id', op: 'is', val: null } }, false],
    ['someone not in Internal Data edits', who('x@example.com'), { table: 'agency_vas', op: 'update', payload: { name: 'x' }, match: { col: 'id', val: 'v1' } }, false],
    ['admin edits anything', who('boss@example.com', true, true), { table: 'agency_accountability', op: 'update', payload: { notes: 'x' }, match: { col: 'id', val: 'a2' } }, true],
    ['not enforced (no ACCOUNT_ADMIN_EMAILS): anyone edits', who('x@example.com', false), { table: 'agency_vas', op: 'update', payload: { name: 'x' }, match: { col: 'id', val: 'v2' } }, true]
  ];
  for (const [name, acc, req, allowed] of cases) {
    const r = await checkWrite(acc, req);
    assert((r === null) === allowed, `Server rule: "${name}" should be ${allowed ? 'allowed' : 'refused'}, got ${r === null ? 'allowed' : 'refused (' + r + ')'}`);
  }
}

module.exports = async function run() {
  await serverRule();

  const errors = await withPage(async (page) => {
    const writes = [];
    await page.route('**/accounts.google.com/**', r => r.fulfill({ status: 200, body: '' }));
    await page.route('**/api/write', r => {
      const body = JSON.parse(r.request().postData() || '{}');
      if (body.op === 'myAccess') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { enforced: true, admin: false, amNames: ['Alicia Example'] }, error: null }) });
      writes.push(body.op + ' ' + (body.table || ''));
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: null, error: null }) });
    });
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);
    await page.evaluate(() => {
      document.getElementById('loginOverlay').classList.add('hidden');
      picklists.accountManager = ['Alicia', 'Karla'];
      store.agency = [{ id: 'a1', agency: 'Acme Insurance', status: 'Active', poc: 'Alicia' }, { id: 'a2', agency: 'Beacon Agency', status: 'Active', poc: 'Karla' }];
      store.vas = [{ id: 'v1', name: 'Jane Doe', agency_id: 'a1', retention: 'Active' }, { id: 'v2', name: 'Sam Roe', agency_id: 'a2', retention: 'Active' }];
      store.notes = []; store.activity = []; store.scorecards = [];
      setTab('agency'); refreshUI();
    });
    await page.evaluate(() => loadMyAccess());
    await page.waitForTimeout(400);

    const poc = await page.evaluate(() => filters.poc || '');
    assert(poc === 'Alicia', `Expected an AM to land on her own accounts (POC filter "Alicia"), got "${poc}"`);

    await page.evaluate(() => { filters.poc = ''; myAccountsOff.poc = true; render(); selectAgencyDetail('a2'); });
    await page.waitForTimeout(400);
    const note = await page.$eval('.amd-ro-note', e => e.textContent).catch(() => '');
    assert(/Only Karla/.test(note), `Expected Karla's account to show a view-only note, got "${note}"`);

    await page.evaluate(() => openDrawer(1));
    await page.waitForTimeout(300);
    const ro = await page.evaluate(() => ({ saveHidden: getComputedStyle(document.getElementById('drawerSave')).display === 'none', disabled: document.querySelectorAll('#drawerBody [disabled]').length }));
    assert(ro.saveHidden && ro.disabled > 0, `Expected Karla's account to open read-only (no Save, fields disabled), got ${JSON.stringify(ro)}`);
    await page.evaluate(() => closeDrawer());

    await page.evaluate(() => commitInlineEdit('agency-status', 'a2', 'Inactive'));
    await page.waitForTimeout(200);
    const status = await page.evaluate(() => store.agency.find(a => a.id === 'a2').status);
    assert(status === 'Active' && !writes.length, `Expected an inline edit on Karla's account to be refused with no write, got status "${status}" and writes ${JSON.stringify(writes)}`);

    await page.evaluate(() => openDrawer(0));
    await page.waitForTimeout(300);
    const own = await page.evaluate(() => getComputedStyle(document.getElementById('drawerSave')).display !== 'none' && !document.querySelector('#drawerBody [disabled]'));
    assert(own, 'Expected the AM\'s own account to open editable');
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
