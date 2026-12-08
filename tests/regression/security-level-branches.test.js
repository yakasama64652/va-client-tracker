// Regression test for Internal Data's (Fulfillment Team portal, ft.html) "Allowed branch(es)" checklist
// (Add/Edit Team Member drawer, Security Level field) matching the login
// screen's actual branch list: the 11 department branches added there
// (see PLACEHOLDER_BRANCHES) must also be selectable here, and Team
// Leaders — removed from the login screen and no longer selectable
// anywhere — must not be offered as a checkbox, even though a
// previously-saved member with it still shows a real label instead of
// the raw key. Also verifies Level 3 ("all branches") actually grants
// every branch except team-leaders, and Level 1/2's validation still
// works against the larger list.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    // Internal Data lives in the Fulfillment Team portal (ft.html) now.
    await page.addInitScript(() => { try { localStorage.setItem('lava_auth_ft', 'fake-ft-token'); } catch (e) {} });
    await page.route('**/api/write', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { email: 'qa@example.com', members: [], accessRequests: [], vaAccounts: [] }, error: null }) }));
    await page.goto(`${BASE_URL}/ft.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    await page.evaluate(() => { openInternalMemberDrawer('customerSuccess', null); });
    await page.evaluate(() => { document.getElementById('imSecurityLevel').value = '2'; refreshSecurityLevelFields(); wireSecurityBranchCheckboxes(); });
    await page.waitForTimeout(150);

    const branches = await page.evaluate(() => Array.from(document.querySelectorAll('#imBranchOpts input[data-branch]')).map(cb => cb.dataset.branch));
    const expectedNew = ['fst', 'accounting', 'rd', 'sales', 'it', 'phd', 'ft', 'hr', 'marketing', 'aatd', 'dd'];
    expectedNew.forEach(b => assert(branches.includes(b), `Expected the new department branch "${b}" to be a selectable checkbox, got: ` + branches.join(',')));
    assert(!branches.includes('team-leaders'), 'Expected "team-leaders" to no longer be a selectable checkbox, got: ' + branches.join(','));
    assert(branches.includes('account-directors') && branches.includes('training'), 'Expected the two real, already-enforced branches to still be present');
    assert(branches.length === 13, 'Expected 13 total selectable branches (2 real + 11 new departments), got: ' + branches.length);

    // A previously-saved member with the now-removed 'team-leaders' still
    // shows a real label on the Internal Data card, not the raw key.
    const legacyLabel = await page.evaluate(() => {
      internalTeamMembers = [{ id: 'legacy1', team: 'customerSuccess', name: 'Legacy TL', email: 'legacy@x.com', securityLevel: 1, allowedBranches: ['team-leaders'], pos: 0 }];
      return securityLevelBadgeHTML(internalTeamMembers[0]);
    });
    assert(legacyLabel.includes('Team Lead'), 'Expected a legacy team-leaders assignment to still render a real label, got: ' + legacyLabel);
    assert(!legacyLabel.includes('team-leaders'), 'Expected the raw key to never leak into the badge, got: ' + legacyLabel);

    // Level 3 ("all branches") grants every current branch except team-leaders.
    await page.evaluate(() => {
      document.getElementById('imName').value = 'All Access Person';
      document.getElementById('imEmail').value = 'allaccess@lavaautomation.com';
      document.getElementById('imSecurityLevel').value = '3';
      refreshSecurityLevelFields();
    });
    const savedAllowed = await page.evaluate(() => {
      let saved = null;
      window.__origAdd = internalMemberAdd;
      internalMemberAdd = (rec) => { saved = rec; };
      saveInternalMemberDrawer();
      internalMemberAdd = window.__origAdd;
      return saved ? saved.allowedBranches : null;
    });
    assert(savedAllowed && savedAllowed.length === 13, 'Expected Level 3 to grant all 13 current branches, got: ' + JSON.stringify(savedAllowed));
    assert(!savedAllowed.includes('team-leaders'), 'Expected Level 3 to NOT include the removed team-leaders branch, got: ' + JSON.stringify(savedAllowed));
    expectedNew.forEach(b => assert(savedAllowed.includes(b), `Expected Level 3 to include the new department branch "${b}", got: ` + JSON.stringify(savedAllowed)));

    // Level 2 validation still works against the larger list (still
    // requires 2+, still rejects exactly 1).
    await page.evaluate(() => { openInternalMemberDrawer('customerSuccess', null); });
    const level2Reject = await page.evaluate(() => {
      document.getElementById('imName').value = 'Two Branch Person';
      document.getElementById('imEmail').value = 'twobranch@lavaautomation.com';
      document.getElementById('imSecurityLevel').value = '2';
      refreshSecurityLevelFields(); wireSecurityBranchCheckboxes();
      setCheckedSecurityBranches(['fst']); // only one — must be rejected
      window.__origAlert = window.alert; let alertMsg = null;
      window.alert = (m) => { alertMsg = m; };
      let addCalled = false;
      window.__origAdd2 = internalMemberAdd;
      internalMemberAdd = () => { addCalled = true; };
      saveInternalMemberDrawer();
      window.alert = window.__origAlert; internalMemberAdd = window.__origAdd2;
      return { alertMsg, addCalled };
    });
    assert(!level2Reject.addCalled, 'Expected Level 2 with only 1 branch checked to be rejected, not saved');
    assert(/at least two/i.test(level2Reject.alertMsg || ''), 'Expected a clear "at least two branches" validation message, got: ' + level2Reject.alertMsg);
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
