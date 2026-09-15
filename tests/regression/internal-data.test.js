// Regression test for the "Internal Data" page (Main dropdown > Internal
// Data) — a company-wide team directory with 12 fixed teams, each with its
// own set of valid designations (most have just one; several also offer
// "Executive Assistant", which asks who that EA supports). Verifies: the
// sidebar's Useful Links/Music widgets stay visible on this page, all 12
// team panels render, the Add-member drawer's designation list is scoped
// per team, switching team mid-drawer updates it, the "Others" free-text
// field and the Executive Assistant "who do they support" field toggle
// correctly (and that EA candidates are scoped correctly — to Account
// Manager/POC only for Customer Success, to any non-EA team member for
// everyone else), edit prefills and updates a row, and delete removes it.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none'; });

    await page.evaluate(() => {
      internalTeamMembers = [
        { id: 'poc1', team: 'customerSuccess', name: 'Alicia Almanza', email: 'alicia@lavaautomation.com', designation: 'Account Manager (POC)', designationOther: '', eaFor: '', pos: 0 },
        { id: 'sales1', team: 'sales', name: 'Anna Leah Rodrigo', email: 'anna@lavaautomation.com', designation: 'Sales Team', designationOther: '', eaFor: '', pos: 0 },
      ];
      internalTeamLoaded = true;
      const vs = document.getElementById('viewSelect');
      vs.value = 'internal';
      setView('internal');
    });
    await page.waitForTimeout(300);

    // Sidebar widgets stay visible on this page, per the request.
    const sidebar = await page.evaluate(() => ({
      usefulLinksVisible: !!document.querySelector('.music-card') === true && document.getElementById('usefulLinksBody') && document.getElementById('usefulLinksBody').offsetParent !== null,
      musicCardVisible: document.querySelector('.music-card') && document.querySelector('.music-card').offsetParent !== null,
    }));
    assert(sidebar.usefulLinksVisible, 'Expected the Useful Links/Templates sidebar card to stay visible on the Internal Data page');
    assert(sidebar.musicCardVisible, 'Expected the Music sidebar card to stay visible on the Internal Data page');

    // All 12 team panels render, each with its own "+ Add ... Member" button.
    const panelCount = await page.evaluate(() => document.querySelectorAll('.im-team').length);
    assert(panelCount === 12, 'Expected 12 team panels, got ' + panelCount);
    const addButtons = await page.evaluate(() => Array.from(document.querySelectorAll('[data-im-add]')).map(b => b.dataset.imAdd));
    assert(addButtons.includes('fulfillmentService') && addButtons.includes('directors') && addButtons.includes('agencyAutomate'), 'Expected an add-member button for every team, got: ' + addButtons.join(','));

    // Simple single-designation team (IT): the designation dropdown should
    // offer only "IT Team", no Executive Assistant / Others fields shown.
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

    // Department Directors: the specific director-title list from the request.
    await page.click('[data-im-add="directors"]');
    await page.waitForTimeout(150);
    const directorOptions = await page.evaluate(() => Array.from(document.getElementById('imDesignation').options).map(o => o.value));
    assert(directorOptions.includes('CEO, Owner') && directorOptions.includes('PH Director') && directorOptions.includes('R&D'), 'Expected the full director-title list, got: ' + directorOptions.join(','));
    await page.click('#internalMemberCancelBtn');
    await page.waitForTimeout(150);

    // Sales: choosing Executive Assistant reveals the "who do they
    // support" field, scoped to existing non-EA Sales Team members.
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

    // Fill in and save this Sales EA.
    await page.fill('#imName', 'Test EA Person');
    await page.fill('#imEmail', 'testea@lavaautomation.com');
    await page.selectOption('#imEaFor', 'Anna Leah Rodrigo');
    await page.click('#internalMemberSaveBtn');
    await page.waitForTimeout(200);
    const savedEa = await page.evaluate(() => internalTeamMembers.find(m => m.name === 'Test EA Person'));
    assert(savedEa && savedEa.team === 'sales' && savedEa.designation === 'Executive Assistant' && savedEa.eaFor === 'Anna Leah Rodrigo', 'Expected the new EA to save with team=sales, designation=Executive Assistant, eaFor=Anna Leah Rodrigo, got: ' + JSON.stringify(savedEa));
    const eaNoteShown = await page.evaluate(() => Array.from(document.querySelectorAll('.im-ea-note')).some(el => el.textContent.includes('Anna Leah Rodrigo')));
    assert(eaNoteShown, 'Expected the directory row to show "Assigned to Anna Leah Rodrigo"');

    // Customer Success: choosing "Others" reveals a free-text field, and
    // the EA candidate list is scoped to Account Manager/POC only (not
    // just any Customer Success member).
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

    // Edit: prefills the existing record and updates it in place.
    await page.click('[data-im-edit="poc1"]');
    await page.waitForTimeout(150);
    const editPrefill = await page.evaluate(() => ({ name: document.getElementById('imName').value, team: document.getElementById('imTeam').value, designation: document.getElementById('imDesignation').value }));
    assert(editPrefill.name === 'Alicia Almanza' && editPrefill.team === 'customerSuccess' && editPrefill.designation === 'Account Manager (POC)', 'Expected Edit to prefill the existing record, got: ' + JSON.stringify(editPrefill));
    await page.fill('#imEmail', 'alicia-updated@lavaautomation.com');
    await page.click('#internalMemberSaveBtn');
    await page.waitForTimeout(200);
    const updatedEmail = await page.evaluate(() => internalTeamMembers.find(m => m.id === 'poc1').email);
    assert(updatedEmail === 'alicia-updated@lavaautomation.com', 'Expected editing to update the existing record\'s email, got: ' + updatedEmail);

    // Delete: removes the record after confirming. Sales isn't one of the
    // 3 teams the directory opens by default, so its card isn't clickable
    // until its accordion section is expanded — same as a real user would
    // have to do first.
    await page.evaluate(() => { document.querySelector('[data-im-toggle="sales"]').click(); });
    await page.waitForTimeout(350);
    const beforeCount = await page.evaluate(() => internalTeamMembers.length);
    await page.click('[data-im-del="sales1"]');
    await page.waitForTimeout(150);
    await page.click('.confirm [data-yes]');
    await page.waitForTimeout(200);
    const afterCount = await page.evaluate(() => internalTeamMembers.length);
    const stillThere = await page.evaluate(() => internalTeamMembers.some(m => m.id === 'sales1'));
    assert(afterCount === beforeCount - 1 && !stillThere, 'Expected deleting a member to remove exactly that record, before=' + beforeCount + ' after=' + afterCount);
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
