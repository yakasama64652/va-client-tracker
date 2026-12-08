// Regression test for Scout's four modes beyond Problems:
// - Fixes (Fixer): suggestions built from data already in the app — next
//   check-in stage/date from the check-in ladder + start date when a logged
//   check-in wasn't carried over, an email from the VA's VA Dashboard
//   sign-up, Agency State from the phone area code. Apply changes the
//   record and logs to Activity History; Dismiss hides one until Restore.
// - Insights (Analyst): no-show streak, at-risk VA, account gone quiet.
// - My Day (Planner): the day's checklist; a task ticks itself off once its
//   problem is fixed in the data, and can be ticked by hand.
// - Ask: rule-based answers with record links.
// Plus the once-a-day plan greeting as the first poke.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.route('**/accounts.google.com/**', route => route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => {
      localStorage.removeItem('lava_scout_v1'); localStorage.removeItem('lava_scout_seen_v1');
      document.getElementById('loginOverlay').classList.add('hidden');
      const z = n => { const d = new Date(); d.setDate(d.getDate() + n); return (d.getMonth() + 1) + '/' + d.getDate() + '/' + d.getFullYear(); };
      internalTeamMembers = [];
      store.agency = [
        { id: 'a1', agency: 'Harbor Vale Agency', contact: 'Jane', number: '555-0100', state: 'VA - EST', poc: 'Alicia', projectManager: 'Darek', teamLeader: 'RJ', mustContact: 'j@h.com', salesRep: 'Mike', status: 'Active' },
        { id: 'a2', agency: 'Northbridge Underwriters', contact: 'Sam', number: '(312) 555-0111', state: '', poc: 'Karla', projectManager: 'Victoria', teamLeader: 'RJ', mustContact: 's@n.com', salesRep: 'Celina', status: 'Active' },
        { id: 'a3', agency: 'Sutkay Insurance', contact: 'Paul', number: '312.725.9778', state: 'IL - CST', poc: 'Alicia', projectManager: 'Victoria', teamLeader: 'Martin', mustContact: 'p@s.com', salesRep: 'Johnny', status: 'Active' },
      ];
      store.vas = [
        { id: 'v1', agency_id: 'a1', name: 'Maria Santos', email: 'm@x.com', checkinStatus: 'Week 3', typeOfVa: 'General VA', startDate: z(-25), nextCheckin: z(-4), retention: 'Active', status: 'Zoom' },
        { id: 'v2', agency_id: 'a1', name: 'Paolo Reyes', email: '', checkinStatus: 'Month 3', typeOfVa: 'Combo', startDate: z(-60), nextCheckin: z(20), retention: 'Active', status: 'Email' },
        { id: 'v3', agency_id: 'a2', name: 'Lea Cruz', email: 'l@x.com', checkinStatus: 'Month 4', typeOfVa: 'General VA', startDate: z(-120), nextCheckin: z(9), retention: 'Red Flag', status: 'Email' },
        { id: 'v4', agency_id: 'a3', name: 'Ken Ramos', email: 'k@x.com', checkinStatus: 'Month 3', typeOfVa: 'General VA', startDate: z(-80), nextCheckin: z(12), retention: 'Active', status: 'Zoom' },
      ];
      store.notes = [
        { id: 'n1', date: z(-2), agency: 'Harbor Vale Agency', va: 'Maria Santos', checkinType: 'Week 3 check-in', status: 'Show' },
        { id: 'n3', date: z(-20), agency: 'Northbridge Underwriters', va: 'Lea Cruz', checkinType: 'Month 3 check-in', status: 'No show' },
        { id: 'n4', date: z(-28), agency: 'Northbridge Underwriters', va: 'Lea Cruz', checkinType: 'Week 6 check-in', status: 'No show' },
        { id: 'n6', date: z(-38), agency: 'Sutkay Insurance', va: 'Ken Ramos', checkinType: 'Month 2 check-in', status: 'Show' },
      ];
      store.activity = [];
      scoutIndexVaAccounts([{ name: 'Paolo Reyes', email: 'paolo.reyes@example.com' }, { name: 'Twin Name', email: 'a@x.com' }, { name: 'twin name', email: 'b@x.com' }]);
      tab = 'agency'; refreshUI();
      scoutStart();
    });

    // First poke of the day is the plan greeting.
    await page.waitForFunction(() => document.getElementById('scoutBubble').classList.contains('show'), { timeout: 9000 });
    const greet = await page.evaluate(() => document.getElementById('scoutBubbleMsg').textContent);
    assert(/Your plan for today has/.test(greet) && /Maria Santos/.test(greet), 'Expected the daily plan greeting leading with the overdue check-in, got: ' + greet);

    // Fixer suggestions.
    const fx = await page.evaluate(() => scoutState.result.fixes.map(f => ({ id: f.id, rec: f.rec.id, changes: f.changes, conf: f.conf })));
    const maria = fx.find(f => f.rec === 'v1'), paolo = fx.find(f => f.rec === 'v2' && f.changes.email), nb = fx.find(f => f.rec === 'a2' && f.changes.state);
    assert(maria && maria.changes.checkinStatus === 'Week 4' && maria.conf === 'high', 'Expected Maria\'s logged Week 3 check-in to suggest Week 4, got: ' + JSON.stringify(maria));
    const mariaDateOk = await page.evaluate(d => { const x = parseAnyDate(d); const t = new Date(); t.setHours(0, 0, 0, 0); return !!x && x.getTime() >= t.getTime() && x.getDay() !== 0 && x.getDay() !== 6; }, maria.changes.nextCheckin);
    assert(mariaDateOk, 'Expected Maria\'s suggested next check-in to be a future workday, got: ' + maria.changes.nextCheckin);
    assert(paolo && paolo.changes.email === 'paolo.reyes@example.com', 'Expected Paolo\'s email from his VA Dashboard sign-up, got: ' + JSON.stringify(paolo));
    assert(nb && nb.changes.state === 'IL - CST', 'Expected Northbridge\'s 312 area code to suggest IL - CST, got: ' + JSON.stringify(nb));

    // Apply Paolo's email from the Fixes tab.
    await page.evaluate(() => scoutTogglePanel(true, 'fixes'));
    await page.waitForTimeout(150);
    const idx = await page.evaluate(() => scoutState.result.fixes.findIndex(f => f.rec.id === 'v2' && f.changes.email));
    await page.click(`[data-scout-apply="${idx}"]`);
    await page.waitForTimeout(900);
    const applied = await page.evaluate(() => ({
      email: store.vas.find(v => v.id === 'v2').email,
      log: (store.activity[0] || {}).detail || '',
      still: scoutState.result.fixes.some(f => f.rec.id === 'v2' && f.changes.email),
    }));
    assert(applied.email === 'paolo.reyes@example.com' && /updated by Scout \(approved\)/.test(applied.log) && !applied.still, 'Expected Apply to set the email, log it and drop the suggestion, got: ' + JSON.stringify(applied));

    // Dismiss hides a suggestion; Restore brings it back.
    await page.evaluate(() => scoutTogglePanel(true, 'fixes'));
    const nbIdx = await page.evaluate(() => scoutState.result.fixes.findIndex(f => f.rec.id === 'a2' && f.changes.state));
    await page.click(`[data-scout-skip="${nbIdx}"]`);
    await page.waitForTimeout(150);
    const dismissed = await page.evaluate(() => !scoutState.result.fixes.some(f => f.rec.id === 'a2' && f.changes.state) && !!document.querySelector('[data-scout-restore]'));
    assert(dismissed, 'Expected Dismiss to hide the suggestion and offer Restore');
    await page.click('[data-scout-restore]');
    await page.waitForTimeout(150);
    assert(await page.evaluate(() => scoutState.result.fixes.some(f => f.rec.id === 'a2' && f.changes.state)), 'Expected Restore to bring the dismissed suggestion back');

    // Analyst.
    const ins = await page.evaluate(() => scoutState.result.insights.map(x => x.id + '|' + x.sev));
    assert(ins.includes('streak:v3|bad'), 'Expected Lea\'s 2 no-shows in a row, got: ' + ins.join(','));
    assert(ins.includes('risk|watch'), 'Expected the Red Flag VA in the at-risk insight, got: ' + ins.join(','));
    assert(ins.includes('quiet|watch'), 'Expected Sutkay (nothing logged in 30+ days) as a quiet account, got: ' + ins.join(','));

    // My Day: fixing Maria's check-in in the data ticks her task off (and the
    // "review ready fixes" task with it, since hers was the last confident
    // fix); a hand tick counts too.
    const day = await page.evaluate(() => {
      const z = n => { const d = new Date(); d.setDate(d.getDate() + n); return (d.getMonth() + 1) + '/' + d.getDate() + '/' + d.getFullYear(); };
      const before = scoutPlan(scoutState.result);
      store.vas.find(v => v.id === 'v1').nextCheckin = z(5);
      refreshUI(); scoutRun(false);
      const after = scoutPlan(scoutState.result);
      scoutToggleTask(after.tasks.find(t => !t.done).key);
      const ticked = scoutPlan(scoutState.result);
      return { had: before.tasks.some(t => t.key === 'overdue:v1' && !t.done), autoDone: after.tasks.some(t => t.key === 'overdue:v1' && t.done), b: before.doneN, a: after.doneN, t: ticked.doneN };
    });
    assert(day.had && day.autoDone && day.a >= day.b + 1 && day.t === day.a + 1, 'Expected the plan to tick Maria off once fixed and count a hand tick, got: ' + JSON.stringify(day));

    // Ask.
    const ask = await page.evaluate(() => {
      const a1 = scoutAsk("which of Karla's VAs are at risk?");
      const a2 = scoutAsk('who is missing an email');
      const a3 = scoutAsk('tell me about Sutkay Insurance');
      const a4 = scoutAsk("what's my plan");
      const a5 = scoutAsk('blorp');
      return { a1: a1.refs.map(r => r.v && r.v.name), a2: a2.text, a3: a3.text, a4: a4.tab, a5: !!a5.help };
    });
    assert(ask.a1.includes('Lea Cruz'), 'Expected Karla\'s at-risk VA Lea Cruz, got: ' + JSON.stringify(ask.a1));
    assert(/Nobody active is missing/.test(ask.a2), 'Expected no one missing an email after the fix, got: ' + ask.a2);
    assert(/Sutkay Insurance: status Active, POC Alicia, Team Leader Martin/.test(ask.a3), 'Expected an account summary, got: ' + ask.a3);
    assert(ask.a4 === 'day' && ask.a5, 'Expected "my plan" to open My Day and nonsense to get help text, got: ' + JSON.stringify(ask));
    await page.evaluate(() => { try { localStorage.removeItem('lava_scout_v1'); localStorage.removeItem('lava_scout_seen_v1'); } catch (e) {} });
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
