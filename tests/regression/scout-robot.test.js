// Regression test for Scout, the robot helper (bottom-right) that pokes the
// user about data gaps: overdue / due-today check-ins, 90+ days with no
// next check-in, and ACTIVE accounts/VAs missing info (same fields as the
// Missing Info filters). Cancelled accounts and Terminated/Resigned VAs are
// never flagged. Also checks: the speech-bubble poke, the Account Manager
// scope picker, Snooze, and that clicking an item opens that record's edit
// drawer, plus that it stays hidden behind the login screen.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.route('**/accounts.google.com/**', route => route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => { try { localStorage.removeItem('lava_scout_v1'); } catch (e) {} });

    const r = await page.evaluate(() => {
      const z = n => { const d = new Date(); d.setDate(d.getDate() + n); return (d.getMonth() + 1) + '/' + d.getDate() + '/' + d.getFullYear(); };
      const full = { contact: 'C', number: '1', state: 'IL - CST', projectManager: 'Darek', teamLeader: '', mustContact: 'a@b.c', salesRep: 'Mike', status: 'Active' };
      internalTeamMembers = [];
      store.agency = [
        Object.assign({}, full, { id: 'a1', agency: 'Complete Agency', poc: 'Alicia', teamLeader: 'RJ' }),
        Object.assign({}, full, { id: 'a2', agency: 'Gappy Agency', poc: 'Karla', teamLeader: 'RJ', contact: '', state: '' }),
        { id: 'a3', agency: 'Cancelled Agency', poc: 'Alicia', status: 'Cancelled' },
      ];
      const va = { email: 'v@x.c', checkinStatus: 'Done', typeOfVa: 'General VA', startDate: '01/05/2026', retention: 'Active', status: 'Zoom' };
      store.vas = [
        Object.assign({}, va, { id: 'v1', agency_id: 'a1', name: 'Overdue VA', nextCheckin: z(-5) }),
        Object.assign({}, va, { id: 'v2', agency_id: 'a1', name: 'Today VA', nextCheckin: z(0) }),
        Object.assign({}, va, { id: 'v3', agency_id: 'a2', name: 'Missing VA', nextCheckin: z(10), email: '', typeOfVa: '' }),
        Object.assign({}, va, { id: 'v4', agency_id: 'a1', name: 'Resigned VA', nextCheckin: z(-30), email: '', retention: 'Resigned' }),
        Object.assign({}, va, { id: 'v5', agency_id: 'a3', name: 'Cancelled-acct VA', nextCheckin: z(-30), email: '' }),
      ];
      const scan = scoutScan('all');
      const n = id => scan.sections.find(s => s.id === id).items.length;
      const names = id => scan.sections.find(s => s.id === id).items.map(i => i.kind === 'agency' ? i.ag.agency : i.v.name);
      const karla = scoutScan('Karla');
      return {
        overdue: names('overdue'), today: names('today'), agmiss: names('agmiss'), vamiss: names('vamiss'),
        agMissFields: scan.sections.find(s => s.id === 'agmiss').items[0].miss,
        total: scan.total, karlaTotal: karla.total, karlaOverdue: karla.sections.find(s => s.id === 'overdue').items.length,
      };
    });
    assert(r.overdue.length === 1 && r.overdue[0] === 'Overdue VA', 'Expected only the active overdue VA flagged, got: ' + r.overdue.join(','));
    assert(r.today.length === 1 && r.today[0] === 'Today VA', 'Expected the due-today VA flagged, got: ' + r.today.join(','));
    // Gappy Agency is missing Contact + State; the Cancelled one is ignored.
    assert(r.agmiss.length === 1 && r.agmiss[0] === 'Gappy Agency', 'Expected only the active account with gaps flagged (not the Cancelled one), got: ' + r.agmiss.join(','));
    assert(r.agMissFields.includes('Agency Contact') && r.agMissFields.includes('Agency State'), 'Expected the missing field names listed, got: ' + r.agMissFields.join(','));
    assert(r.vamiss.length === 1 && r.vamiss[0] === 'Missing VA', 'Expected only the active VA with gaps (not Resigned or on a Cancelled account), got: ' + r.vamiss.join(','));
    assert(r.karlaOverdue === 0 && r.karlaTotal === 2, 'Expected Karla\'s scope to only see her account (Gappy Agency + its VA), got total ' + r.karlaTotal);

    // Hidden while the login screen is up.
    // Skip the once-a-day plan greeting here (scout-agents.test.js covers it)
    // so the first poke is the regular problems summary.
    await page.evaluate(() => { localStorage.setItem('lava_scout_v1', JSON.stringify({ lastMorning: scoutDayKey() })); scoutStart(); });
    await page.waitForTimeout(200);
    const hiddenAtLogin = await page.evaluate(() => getComputedStyle(document.getElementById('scoutBot')).display === 'none');
    assert(hiddenAtLogin, 'Expected Scout hidden while the login overlay is showing');
    await page.evaluate(() => { document.getElementById('loginOverlay').classList.add('hidden'); tab = 'agency'; refreshUI(); });

    // The first poke shows the bubble, and the badge/state reflect the count.
    await page.waitForFunction(() => document.getElementById('scoutBubble').classList.contains('show'), { timeout: 9000 });
    const st = await page.evaluate(() => ({
      msg: document.getElementById('scoutBubbleMsg').textContent,
      count: document.getElementById('scoutCount').textContent,
      urgent: document.getElementById('scoutBot').classList.contains('has-urgent'),
    }));
    assert(/overdue/.test(st.msg), 'Expected the poke to lead with the overdue check-in, got: ' + st.msg);
    assert(st.count === '4' && st.urgent, 'Expected a badge of 4 and the urgent state, got: ' + JSON.stringify(st));

    // "Show me" opens the panel with the overdue section listed first and open.
    await page.click('#scoutBubble .scout-primary');
    await page.waitForTimeout(200);
    const panel = await page.evaluate(() => ({
      open: document.getElementById('scoutPanel').classList.contains('open'),
      first: (document.querySelector('#scoutList details[open] summary') || {}).textContent || '',
      items: document.querySelectorAll('#scoutList .scout-item').length,
    }));
    assert(panel.open && /Overdue check-ins/.test(panel.first) && panel.items === 4, 'Expected the panel open with Overdue first and 4 items, got: ' + JSON.stringify(panel));

    // Clicking a missing-info account opens that account's edit drawer.
    await page.evaluate(() => { document.querySelector('#scoutList details:nth-of-type(3)').open = true; });
    await page.click('#scoutList [data-scout-sec="agmiss"]');
    await page.waitForTimeout(500);
    const drawer = await page.evaluate(() => ({
      open: document.getElementById('drawer') ? document.getElementById('drawer').classList.contains('open') : null,
      contact: (document.querySelector('#drawerBody #acList .ac-name') || {}).value, // Primary contact row
      agency: (document.querySelector('#drawerBody [data-k="agency"]') || {}).value,
      panelOpen: document.getElementById('scoutPanel').classList.contains('open'),
    }));
    assert(drawer.agency === 'Gappy Agency' && drawer.contact === '' && !drawer.panelOpen, 'Expected clicking the item to open Gappy Agency\'s edit drawer, got: ' + JSON.stringify(drawer));
    await page.evaluate(() => { try { closeDrawer(); } catch (e) {} });

    // Picking an Account Manager narrows the list and is remembered.
    await page.evaluate(() => { scoutTogglePanel(true); const s = document.getElementById('scoutScopeSel'); s.value = 'Karla'; s.dispatchEvent(new Event('change')); });
    await page.waitForTimeout(100);
    const scoped = await page.evaluate(() => ({ count: document.getElementById('scoutCount').textContent, saved: JSON.parse(localStorage.getItem('lava_scout_v1')).scope }));
    assert(scoped.count === '2' && scoped.saved === 'Karla', 'Expected the Karla scope to show 2 and be saved, got: ' + JSON.stringify(scoped));

    // Snooze: no pokes, and the footer says so.
    await page.click('#scoutFoot [data-scout-snooze="hour"]');
    await page.waitForTimeout(100);
    const snoozed = await page.evaluate(() => { scoutState.lastPokeAt = 0; scoutRun(true); return { until: scoutSnoozedUntil() > Date.now(), bubble: document.getElementById('scoutBubble').classList.contains('show'), foot: document.getElementById('scoutFoot').textContent }; });
    assert(snoozed.until && !snoozed.bubble && /Snoozed until/.test(snoozed.foot), 'Expected snooze to stop pokes, got: ' + JSON.stringify(snoozed));
    await page.evaluate(() => { try { localStorage.removeItem('lava_scout_v1'); } catch (e) {} });
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
