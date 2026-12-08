// Regression test for Internal Data, which lives in the Fulfillment Team
// portal (ft.html) since Dec 2026 — a company-wide team directory with 12
// fixed teams, each with its own set of valid designations (most have
// just one; several also offer "Executive Assistant", which asks who that
// EA supports), plus the Access Requests and VA Dashboard sign-up
// approval panels. Verifies: the page loads its data through
// /api/write op:'ftLoad' with the 'ft' session, all 12 team panels render,
// the Add-member drawer's designation list is scoped per team, the
// "Others" free-text field and the Executive Assistant "who do they
// support" field toggle correctly (EA candidates scoped to Account
// Manager/POC for Customer Success, to any non-EA member elsewhere), edit
// prefills and updates a row, delete removes it, saves go to /api/write
// with role 'ft', and accepting an access request adds the person at
// Level 1 and marks the request approved. Also checks the Customer Success
// dashboard no longer offers an Internal Data view.
const { withPage, assert, BASE_URL } = require('../helpers');

const SEED = {
  email: 'qa@example.com',
  members: [
    { id: 'poc1', status: 'active', team: 'customerSuccess', name: 'Alicia Almanza', email: 'alicia@example.com', designation: 'Account Manager (POC)', designation_other: '', ea_for: '', pos: 0, security_level: 0, allowed_branches: [], photo_url: '' },
    { id: 'sales1', status: 'active', team: 'sales', name: 'Anna Leah Rodrigo', email: 'anna@example.com', designation: 'Sales Team', designation_other: '', ea_for: '', pos: 1, security_level: 0, allowed_branches: [], photo_url: '' }
  ],
  accessRequests: [
    { id: 'req1', first_name: 'Rita', last_name: 'Reyes', suffix: '', team: 'it', designation: 'IT Team', email: 'rita@example.com', status: 'pending', created_at: '2026-12-01T01:00:00Z' }
  ],
  vaAccounts: [
    { id: 'va1', name: 'Vina Santos', email: 'vina@example.com', status: 'pending', created_at: '2026-12-01T02:00:00Z' },
    { id: 'va2', name: 'Old VA', email: 'old@example.com', status: 'approved', created_at: '2026-11-01T02:00:00Z' }
  ]
};

module.exports = async function run() {
  const writes = [];
  let loads = 0;
  const errors = await withPage(async (page) => {
    await page.addInitScript(() => { try { localStorage.setItem('lava_auth_ft', 'fake-ft-token'); } catch (e) {} });
    await page.route('**/api/write', route => {
      const body = JSON.parse(route.request().postData() || '{}');
      if (body.op === 'ftLoad') {
        loads++;
        // first load seeds the page; later polls answer "offline" so they never overwrite in-page edits mid-test
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(loads === 1 ? { data: SEED, error: null } : { data: null, error: 'offline' }) });
      }
      writes.push(body);
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [], error: null }) });
    });
    await page.goto(`${BASE_URL}/ft.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);

    const first = await page.evaluate(() => ({
      user: document.getElementById('ftUser').textContent,
      arq: document.getElementById('arqPanelHost').textContent,
      vaq: document.getElementById('vaqPanelHost').textContent,
      title: document.title
    }));
    assert(first.user === 'qa@example.com', 'Expected the signed-in e-mail from ftLoad in the header, got: ' + first.user);
    assert(/Access Requests/.test(first.arq) && /1 pending/.test(first.arq) && /Rita Reyes/.test(first.arq), 'Expected the Access Requests panel with the pending request, got: ' + first.arq);
    assert(/VA Dashboard Sign-ups/.test(first.vaq) && /1 pending/.test(first.vaq) && /Vina Santos/.test(first.vaq) && !/Old VA/.test(first.vaq), 'Expected only the pending VA sign-up, got: ' + first.vaq);
    assert(/^\(2\)/.test(first.title), 'Expected the tab title to count 2 pending items, got: ' + first.title);

    // All 12 team panels render, each with its own "+ Add ... Member" button.
    const panelCount = await page.evaluate(() => document.querySelectorAll('.im-team').length);
    assert(panelCount === 12, 'Expected 12 team panels, got ' + panelCount);
    const addButtons = await page.evaluate(() => Array.from(document.querySelectorAll('[data-im-add]')).map(b => b.dataset.imAdd));
    assert(addButtons.includes('fulfillmentService') && addButtons.includes('directors') && addButtons.includes('agencyAutomate'), 'Expected an add-member button for every team, got: ' + addButtons.join(','));

    // Simple single-designation team (IT).
    await page.click('[data-im-add="it"]');
    await page.waitForTimeout(150);
    let state = await page.evaluate(() => ({
      designationOptions: Array.from(document.getElementById('imDesignation').options).map(o => o.value),
      otherVisible: document.getElementById('imOtherField').offsetParent !== null,
      eaVisible: document.getElementById('imEaForField').offsetParent !== null,
    }));
    assert(JSON.stringify(state.designationOptions) === JSON.stringify(['IT Team']), 'Expected IT Team to offer only one designation, got: ' + state.designationOptions.join(','));
    assert(!state.otherVisible && !state.eaVisible, 'Expected no Others/EA fields for a single-designation team');
    await page.click('#internalMemberCancelBtn');
    await page.waitForTimeout(150);

    // Department Directors: the director-title list.
    await page.click('[data-im-add="directors"]');
    await page.waitForTimeout(150);
    const directorOptions = await page.evaluate(() => Array.from(document.getElementById('imDesignation').options).map(o => o.value));
    assert(directorOptions.includes('CEO, Owner') && directorOptions.includes('PH Director') && directorOptions.includes('R&D'), 'Expected the full director-title list, got: ' + directorOptions.join(','));
    await page.click('#internalMemberCancelBtn');
    await page.waitForTimeout(150);

    // Sales EA: "who do they support" scoped to non-EA Sales Team members.
    await page.click('[data-im-add="sales"]');
    await page.waitForTimeout(150);
    await page.selectOption('#imDesignation', 'Executive Assistant');
    await page.waitForTimeout(150);
    state = await page.evaluate(() => ({
      eaVisible: document.getElementById('imEaForField').offsetParent !== null,
      eaLabel: document.getElementById('imEaForLabel').textContent,
      eaCandidates: Array.from(document.getElementById('imEaFor').options).map(o => o.textContent),
    }));
    assert(state.eaVisible, 'Expected the "who do they support" field to appear once Executive Assistant is chosen');
    assert(state.eaLabel.includes('Sales Team'), 'Expected the EA label to name the Sales Team, got: ' + state.eaLabel);
    assert(state.eaCandidates.includes('Anna Leah Rodrigo'), 'Expected the existing Sales Team member to be an EA candidate, got: ' + state.eaCandidates.join(','));
    await page.fill('#imName', 'Test EA Person');
    await page.fill('#imEmail', 'testea@example.com');
    await page.selectOption('#imEaFor', 'Anna Leah Rodrigo');
    await page.click('#internalMemberSaveBtn');
    await page.waitForTimeout(300);
    const savedEa = await page.evaluate(() => internalTeamMembers.find(m => m.name === 'Test EA Person'));
    assert(savedEa && savedEa.team === 'sales' && savedEa.designation === 'Executive Assistant' && savedEa.eaFor === 'Anna Leah Rodrigo', 'Expected the new EA to save with team=sales, designation=Executive Assistant, eaFor=Anna Leah Rodrigo, got: ' + JSON.stringify(savedEa));
    const eaWrite = writes.find(w => w.table === 'internal_team_members' && w.op === 'upsert' && w.payload && w.payload.name === 'Test EA Person');
    assert(eaWrite && eaWrite.role === 'ft' && eaWrite.credentialHash === 'fake-ft-token' && eaWrite.payload.ea_for === 'Anna Leah Rodrigo', 'Expected the save to upsert through /api/write as role ft, got: ' + JSON.stringify(eaWrite));

    // Customer Success: "Others" free-text, EA candidates = Account Manager/POC.
    await page.click('[data-im-add="customerSuccess"]');
    await page.waitForTimeout(150);
    await page.selectOption('#imDesignation', 'Others');
    await page.waitForTimeout(150);
    const othersVisible = await page.evaluate(() => document.getElementById('imOtherField').offsetParent !== null);
    assert(othersVisible, 'Expected the "please specify" field to appear once Others is chosen');
    await page.selectOption('#imDesignation', 'Executive Assistant');
    await page.waitForTimeout(150);
    const csEaCandidates = await page.evaluate(() => Array.from(document.getElementById('imEaFor').options).map(o => o.textContent));
    assert(csEaCandidates.includes('Alicia Almanza'), 'Expected the existing Account Manager/POC to be an EA candidate for Customer Success, got: ' + csEaCandidates.join(','));
    await page.click('#internalMemberCancelBtn');
    await page.waitForTimeout(150);

    // Edit: prefills and updates in place.
    await page.click('[data-im-edit="poc1"]');
    await page.waitForTimeout(150);
    const editPrefill = await page.evaluate(() => ({ name: document.getElementById('imName').value, team: document.getElementById('imTeam').value, designation: document.getElementById('imDesignation').value }));
    assert(editPrefill.name === 'Alicia Almanza' && editPrefill.team === 'customerSuccess' && editPrefill.designation === 'Account Manager (POC)', 'Expected Edit to prefill the existing record, got: ' + JSON.stringify(editPrefill));
    await page.fill('#imEmail', 'alicia-updated@example.com');
    await page.click('#internalMemberSaveBtn');
    await page.waitForTimeout(250);
    const updatedEmail = await page.evaluate(() => internalTeamMembers.find(m => m.id === 'poc1').email);
    assert(updatedEmail === 'alicia-updated@example.com', 'Expected editing to update the existing record\'s email, got: ' + updatedEmail);

    // Delete (Sales isn't open by default, so expand it first).
    await page.evaluate(() => { document.querySelector('[data-im-toggle="sales"]').click(); });
    await page.waitForTimeout(350);
    const beforeCount = await page.evaluate(() => internalTeamMembers.length);
    await page.click('[data-im-del="sales1"]');
    await page.waitForTimeout(150);
    await page.click('.confirm [data-yes]');
    await page.waitForTimeout(250);
    const afterCount = await page.evaluate(() => internalTeamMembers.length);
    const stillThere = await page.evaluate(() => internalTeamMembers.some(m => m.id === 'sales1'));
    assert(afterCount === beforeCount - 1 && !stillThere, 'Expected deleting a member to remove exactly that record, before=' + beforeCount + ' after=' + afterCount);
    assert(writes.some(w => w.table === 'internal_team_members' && w.op === 'delete' && w.match && w.match.val === 'sales1'), 'Expected the delete to go through /api/write');

    // Accept an access request: Level 1 member for that branch + request approved.
    await page.click('[data-arq-accept="req1"]');
    await page.waitForTimeout(150);
    await page.click('.confirm [data-yes]');
    await page.waitForTimeout(300);
    const added = await page.evaluate(() => internalTeamMembers.find(m => m.email === 'rita@example.com'));
    assert(added && added.team === 'it' && added.securityLevel === 1 && JSON.stringify(added.allowedBranches) === '["it"]', 'Expected the accepted request to add a Level 1 IT member, got: ' + JSON.stringify(added));
    assert(writes.some(w => w.table === 'access_requests' && w.op === 'update' && w.payload && w.payload.status === 'approved' && w.match && w.match.val === 'req1'), 'Expected the request to be marked approved');

    // Approve a VA Dashboard sign-up.
    await page.click('[data-vaq-accept="va1"]');
    await page.waitForTimeout(150);
    await page.click('.confirm [data-yes]');
    await page.waitForTimeout(300);
    assert(writes.some(w => w.table === 'va_accounts' && w.op === 'update' && w.payload && w.payload.status === 'approved' && w.match && w.match.val === 'va1'), 'Expected the VA sign-up to be approved');
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));

  // The Customer Success dashboard no longer has its own Internal Data view.
  const errors2 = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);
    const r = await page.evaluate(() => ({
      option: !!document.querySelector('#viewSelect option[value="internal"]'),
      view: !!document.getElementById('internalDataView'),
      panels: !!document.getElementById('arqPanelHost') || !!document.getElementById('vaqPanelHost'),
      stillConnected: typeof internalTeamMembers !== 'undefined' && typeof loadInternalTeam === 'function' && typeof onInternalTeamRemote === 'function'
    }));
    assert(!r.option && !r.view && !r.panels, 'Expected Internal Data and its approval panels to be gone from the main dashboard, got: ' + JSON.stringify(r));
    assert(r.stillConnected, 'Expected the main dashboard to still load and live-update internalTeamMembers');
  });
  assert(errors2.length === 0, 'Main dashboard threw JS errors: ' + errors2.join('; '));
};
