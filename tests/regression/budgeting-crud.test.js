// Regression test for the Budget nav tab in VADashboard.html (Overview /
// Transactions / Categories / Goals). There's no real backend reachable
// from this static-file test harness, so /api/va-session is intercepted:
// `budgetLoad` is faked (first a brand-new user with state:null, later the
// exact payload this test itself captured from a `budgetSave` call, to
// prove a load->render->mutate->save->load round trip is shape-consistent
// without ever touching real Supabase), and every `budgetSave` POST body
// is captured so the test can assert the client always sends the
// COMPLETE state object, never a partial patch — see the wholesale-replace
// guardrail documented on persistBudgetState() in VADashboard.html and on
// saveBudgetState() in api/va-session.js.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    let budgetLoadResponse = { ok: true, state: null };
    let lastSavedState = null;

    await page.route('**/api/va-session', async (route) => {
      let body = {};
      try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) {}
      if (body.action === 'budgetLoad') {
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(budgetLoadResponse) });
        return;
      }
      if (body.action === 'budgetSave') {
        lastSavedState = body.state;
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
        return;
      }
      // Every other action this file's own boot sequence fires
      // (profile/homeFeed/notifications/eventPosters/...) — a harmless
      // {ok:false} so showDashboard()'s loaders settle without throwing.
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: false }) });
    });

    await page.goto(`${BASE_URL}/VADashboard.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(300);

    // Skip the real login flow entirely — showDashboard() is the exact
    // function the real login success handler calls, so this exercises
    // the same post-login state (currentVaToken set, dashboard visible)
    // without needing a real session.
    await page.evaluate(() => { showDashboard('va@example.com', 'test-token'); });
    await page.waitForTimeout(200);

    // Open the Budget tab.
    await page.click('[data-nav="budgeting"]');
    await page.waitForTimeout(200);

    const panelVisible = await page.evaluate(() => getComputedStyle(document.getElementById('budgetingPanel')).display !== 'none');
    assert(panelVisible, 'Expected #budgetingPanel to be visible after clicking the Budget nav item');
    const comingSoonHidden = await page.evaluate(() => getComputedStyle(document.getElementById('comingSoonPanel')).display === 'none');
    assert(comingSoonHidden, 'Expected #comingSoonPanel to stay hidden when Budget is the active tab');

    // Brand-new user (state:null) should have seeded the default categories.
    await page.click('[data-budget-tab="categories"]');
    await page.waitForTimeout(100);
    const catText = await page.evaluate(() => document.getElementById('budgetCategoriesView').textContent);
    assert(catText.includes('Salary'), 'Expected seeded default category "Salary", got: ' + catText);
    assert(catText.includes('Food'), 'Expected seeded default category "Food", got: ' + catText);

    // Give the Food category a monthly budget so Overview has something to show.
    await page.evaluate(() => {
      const food = budgetState.categories.find(c => c.name === 'Food');
      food.monthlyBudget = 5000;
    });

    // Add an expense transaction via the real form.
    await page.click('[data-budget-tab="transactions"]');
    await page.waitForTimeout(100);
    await page.selectOption('#budgetTxnCategory', { label: 'Food' });
    await page.fill('#budgetTxnAmount', '450');
    const today = await page.evaluate(() => new Date().toISOString().slice(0, 10));
    await page.fill('#budgetTxnDate', today);
    await page.fill('#budgetTxnNote', 'Lunch with client');
    await page.click('#budgetTxnForm button[type="submit"]');
    await page.waitForTimeout(100);

    const txnListText = await page.evaluate(() => document.getElementById('budgetTransactionsView').textContent);
    assert(txnListText.includes('Lunch with client'), 'Expected the new transaction to appear in the list, got: ' + txnListText);

    // Overview math: expense total and the Food category's progress bar.
    await page.click('[data-budget-tab="overview"]');
    await page.waitForTimeout(100);
    const overviewText = await page.evaluate(() => document.getElementById('budgetOverviewView').textContent);
    assert(overviewText.includes('450.00'), 'Expected Overview to show the ₱450.00 expense, got: ' + overviewText);
    const fillWidth = await page.evaluate(() => {
      const row = [...document.querySelectorAll('#budgetOverviewView .budget-row')].find(r => r.textContent.includes('Food'));
      return row ? row.querySelector('.budget-progress-fill').style.width : null;
    });
    assert(fillWidth === '9%', 'Expected Food\'s progress bar at 450/5000 = 9%, got: ' + fillWidth);

    // The captured budgetSave payload must be the COMPLETE state — not a
    // partial patch — and must contain the new transaction.
    assert(lastSavedState && Array.isArray(lastSavedState.transactions), 'Expected budgetSave to have been called with a transactions array');
    assert(lastSavedState.transactions.some(t => t.note === 'Lunch with client'), 'Expected the captured budgetSave payload to include the new transaction');
    assert(Array.isArray(lastSavedState.categories) && lastSavedState.categories.length === 10, 'Expected the captured budgetSave payload to still include all 10 categories (full-state guardrail), got ' + (lastSavedState.categories || []).length);
    assert(Array.isArray(lastSavedState.goals), 'Expected the captured budgetSave payload to include a goals array even though none were added');

    // Simulate "reload confirms persistence": budgetLoad now returns
    // exactly what was captured from budgetSave, and a fresh load should
    // render the same data back out.
    budgetLoadResponse = { ok: true, state: lastSavedState };
    await page.evaluate(() => { budgetStateLoaded = false; ensureBudgetStateLoaded(); });
    await page.waitForTimeout(200);
    const reloadedCatText = await page.evaluate(() => { renderBudgetActiveTab(); return document.getElementById('budgetOverviewView').textContent; });
    assert(reloadedCatText.includes('450.00'), 'Expected the reloaded state to still show the ₱450.00 expense, got: ' + reloadedCatText);

    // Goals: add one and bump its contribution.
    await page.click('[data-budget-tab="goals"]');
    await page.waitForTimeout(100);
    await page.fill('#budgetGoalName', 'Emergency Fund');
    await page.fill('#budgetGoalTarget', '50000');
    await page.click('#budgetGoalForm button[type="submit"]');
    await page.waitForTimeout(100);
    const goalId = await page.evaluate(() => budgetState.goals[0].id);
    await page.fill('#budgetGoalContrib_' + goalId, '1000');
    await page.click(`[data-budget-action="contribute-goal"][data-id="${goalId}"]`);
    await page.waitForTimeout(100);
    const goalCurrent = await page.evaluate(() => budgetState.goals[0].currentAmount);
    assert(goalCurrent === 1000, 'Expected the goal contribution to bump currentAmount to 1000, got: ' + goalCurrent);

    // Delete the transaction and confirm it's gone from both the list and the in-memory state.
    page.on('dialog', d => d.accept());
    await page.click('[data-budget-tab="transactions"]');
    await page.waitForTimeout(100);
    await page.click('[data-budget-action="delete-txn"]');
    await page.waitForTimeout(100);
    const txnCountAfterDelete = await page.evaluate(() => budgetState.transactions.length);
    assert(txnCountAfterDelete === 0, 'Expected the transaction to be removed after delete, got length ' + txnCountAfterDelete);
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
