// "Check-in desk" layout (Batch C part 1), opt-in via Layout in the avatar menu.
// 1. Off by default: the classic menu and Today tiles show.
// 2. Turned on: the grouped menu replaces the classic one, and every item
//    lands on the same page the classic menu reaches (checked by the view,
//    sub-view and Accounts Hub tab it sets, and the highlighted item).
// 3. Today: the week strip filters the run sheet; Mark done moves a row to
//    "Marked done" and lowers the bell count (same store as the bell);
//    Undo brings it back; Log check-in still opens scorecard + note.
//    Part 2: that pair shows the step bar with the note's identity folded;
//    a VA name opens the VA home with one action bar, and its retention pill
//    opens Edit VA on Retention and comes back to the VA home.
// 4. Turning it off again restores the classic layout without a reload.
const { withPage, assert, BASE_URL } = require('../helpers');

module.exports = async function run() {
  const errors = await withPage(async (page) => {
    await page.route('**/api/write', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: null, error: null }) }));
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => { localStorage.removeItem('lava_layout'); localStorage.removeItem('lava_alert_reads_v1'); });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => {
      const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none';
      const iso = d => { const x = new Date(TODAY + d * 864e5); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
      store.agency = [{ id: 'ag1', agency: 'Sample Insurance Co', status: 'Active', poc: 'Alicia', teamLeader: 'Tess' }];
      store.vas = [
        { id: 'v1', agency_id: 'ag1', name: 'Olive Overdue', retention: 'Active', startDate: iso(-200), nextCheckin: iso(-2) },
        { id: 'v2', agency_id: 'ag1', name: 'Tina Today', retention: 'Active', startDate: iso(-20), nextCheckin: iso(0) },
        { id: 'v3', agency_id: 'ag1', name: 'Tom Tomorrow', retention: 'Active', startDate: iso(-200), nextCheckin: iso(1) },
      ];
      store.notes = [{ date: iso(-1), agency: 'Sample Insurance Co', va: 'Olive Overdue', isConcern: 'Yes', resolved: 'No', severity: 'High', concernDetails: 'Missed two check-ins.' }];
      store.scorecards = []; store.activity = [];
      myAccess = { loaded: true, enforced: true, admin: true, amNames: [] };
      refreshUI(); goToday();
    });

    // 1. classic by default
    const c0 = await page.evaluate(() => ({ attr: document.documentElement.getAttribute('data-layout'), tiles: !!document.querySelector('#todayView .td-tiles'), desk: !!document.querySelector('#todayView .dk-run') }));
    assert(c0.attr === null && c0.tiles && !c0.desk, 'Classic layout should be the default, got: ' + JSON.stringify(c0));

    // 2. turn it on from the avatar menu
    await page.click('#lbAvatar');
    await page.selectOption('#layoutSelect', 'desk');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const c1 = await page.evaluate(() => ({ attr: document.documentElement.getAttribute('data-layout'), saved: localStorage.getItem('lava_layout'),
      oldNav: getComputedStyle(document.getElementById('mainNav')).display, deskNav: getComputedStyle(document.getElementById('deskNav')).display,
      run: !!document.querySelector('#todayView .dk-run'), concerns: (document.getElementById('dkConcernCount') || {}).textContent }));
    assert(c1.attr === 'desk' && c1.saved === 'desk' && c1.oldNav === 'none' && c1.deskNav !== 'none' && c1.run && c1.concerns === '1',
      'Desk layout should replace the menu and Today, got: ' + JSON.stringify(c1));

    const expect = {
      accounts: 'dashboard|agency', log: 'dashboard|notes', activity: 'dashboard|activity',
      concerns: 'reports|accounts|concerns', quality: 'reports|accounts|quality', cancelled: 'reports|accounts|cancelled', hub: 'reports|accounts|accounts',
      mail: 'reports|email', office: 'reports|office', showrate: 'reports|showrate', kpi: 'reports|kpi', scorecards: 'reports|scorecard', overview: 'reports|overview',
      sop: 'sop|tracker', teamleads: 'team-lead|overview', allvas: 'team-lead|raw', today: 'today',
    };
    for (const [key, want] of Object.entries(expect)) {
      await page.evaluate(k => {
        const t = document.querySelector('#deskNav .dk-nav-toggle');
        if (['activity', 'quality', 'cancelled'].includes(k) && t.getAttribute('aria-expanded') !== 'true') t.click();
        document.querySelector(`#deskNav [data-dk-nav="${k}"]`).click();
      }, key);
      await page.waitForTimeout(450);
      const got = await page.evaluate(() => {
        const v = appView;
        const parts = [v];
        if (v === 'dashboard') parts.push(tab);
        if (v === 'reports') { parts.push(reportsSubView); if (reportsSubView === 'accounts') parts.push(amHubMode); }
        if (v === 'sop') parts.push(sopSubView);
        if (v === 'team-lead') parts.push(teamLeadSubView);
        const a = document.querySelector('#deskNav .dk-nav-item.active');
        return { where: parts.join('|'), active: a ? a.dataset.dkNav : '' };
      });
      assert(got.where === want && got.active === key, `Desk menu "${key}" should open ${want} and highlight itself, got: ` + JSON.stringify(got));
    }

    // 3. Today interactions
    const rows = () => page.locator('#todayView .dk-run > .dk-row').count();
    assert(await rows() === 3, 'Run sheet should list the 3 check-ins');
    await page.click('#todayView [data-dk-day="over"]');
    await page.waitForTimeout(150);
    assert(await rows() === 1, 'Overdue day filter should leave 1 row');
    await page.click('#todayView [data-dk-clear]');
    await page.waitForTimeout(150);
    const bell0 = await page.evaluate(() => document.getElementById('bellDot').textContent);
    await page.click('#todayView [data-dk-done="va:v1@' + await page.evaluate(() => toISO(store.vas[0].nextCheckin)) + '"]');
    await page.waitForTimeout(150);
    const c3 = await page.evaluate(() => ({ open: document.querySelectorAll('#todayView .dk-run > .dk-row').length, done: document.querySelectorAll('#todayView .dk-donebox .dk-row').length, bell: document.getElementById('bellDot').textContent }));
    assert(c3.open === 2 && c3.done === 1 && +c3.bell === +bell0 - 1, 'Mark done should move the row and lower the bell count, got: ' + JSON.stringify(c3) + ' bell before ' + bell0);
    await page.click('#todayView .dk-donebox summary');
    await page.click('#todayView [data-dk-undo]');
    await page.waitForTimeout(150);
    assert(await rows() === 3, 'Undo should bring the row back');
    await page.click('#todayView .dk-run [data-log-checkin="v2"]');
    await page.waitForTimeout(400);
    const c4 = await page.evaluate(() => [document.getElementById('scOverlay').classList.contains('open'), document.getElementById('drawer').classList.contains('open')]);
    assert(c4[0] && c4[1], 'Log check-in from the run sheet should open scorecard + note, got: ' + JSON.stringify(c4));
    // part 2: the pair is one workspace (step bar, folded identity, no duplicate add button)
    const p1 = await page.evaluate(() => ({ bar: !document.getElementById('dkPair').hidden, who: document.querySelector('.dk-pair-who').textContent,
      folded: document.querySelectorAll('#drawerBody .dk-pf-hide').length, addBtn: !!document.getElementById('scAddNoteBtn').offsetParent }));
    assert(p1.bar && /Tina Today/.test(p1.who) && p1.folded >= 3 && !p1.addBtn, 'Desk Log check-in should show the step bar and fold the note identity, got: ' + JSON.stringify(p1));
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    const p2 = await page.evaluate(() => ({ bar: !document.getElementById('dkPair').hidden, paired: document.body.classList.contains('dk-paired'), folded: document.querySelectorAll('.dk-pf-hide').length }));
    assert(!p2.bar && !p2.paired && p2.folded === 0, 'Closing the pair should clear the step bar, got: ' + JSON.stringify(p2));

    // part 2: the VA home, one action bar, retention pill into the Edit VA drawer and back
    await page.click('#todayView [data-dk-va="v1"]');
    await page.waitForTimeout(400);
    const h1 = await page.evaluate(() => ({ open: document.getElementById('vaProfileOverlay').classList.contains('open'),
      bar: [...document.querySelectorAll('.dkv-bar > .btn')].map(b => b.textContent.trim()), ret: !!document.getElementById('dkvRet') }));
    assert(h1.open && h1.bar.join('|') === 'Log check-in|+ Weekly|+ Monthly|Edit VA' && h1.ret, 'VA home should open with the action bar, got: ' + JSON.stringify(h1));
    await page.click('#dkvRet');
    await page.waitForTimeout(400);
    const h2 = await page.evaluate(() => ({ drawer: document.getElementById('drawer').classList.contains('open'), focus: document.activeElement && document.activeElement.dataset.k }));
    assert(h2.drawer && h2.focus === 'retention', 'Retention pill should open Edit VA focused on Retention, got: ' + JSON.stringify(h2));
    await page.click('#drawerCancel');
    await page.waitForTimeout(300);
    assert(await page.evaluate(() => document.getElementById('vaProfileOverlay').classList.contains('open')), 'Closing Edit VA should return to the VA home');
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);

    // 4. back to classic without a reload
    await page.click('#lbAvatar');
    await page.selectOption('#layoutSelect', '');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const c5 = await page.evaluate(() => ({ attr: document.documentElement.getAttribute('data-layout'), saved: localStorage.getItem('lava_layout'), oldNav: getComputedStyle(document.getElementById('mainNav')).display, tiles: !!document.querySelector('#todayView .td-tiles') }));
    assert(c5.attr === null && c5.saved === null && c5.oldNav !== 'none' && c5.tiles, 'Classic should come back, got: ' + JSON.stringify(c5));
  });
  assert(errors.length === 0, 'Page threw JS errors: ' + errors.join('; '));
};
