// Regression test for Reports > Email (index.html + api/_mailview.js).
// Verifies:
// - access: an Account Manager opens only her own mailbox; her Executive
//   Assistant (Internal Data designation "Executive Assistant", ea_for =
//   her full name) opens it too; another AM, another AM's EA, an inactive
//   EA and someone not in Internal Data open nothing;
// - agency matching: contact domain + exact address, free-mail domains
//   never widen to a whole domain, company addresses are ignored, and
//   "abc.com" doesn't match "xabc.com";
// - MIME: HTML body preferred over plain text, charset decoded,
//   attachments listed by name/size;
// - the page: mailbox + agency picker, thread list with Load more, the
//   full email rendered in a sandboxed iframe with no scripts allowed and
//   remote images off until "Show images". All with a mocked /api/write.
const path = require('path');
const { withPage, assert, BASE_URL } = require('../helpers');
const mv = require(path.join(__dirname, '..', '..', 'api', '_mailview.js'));
const gmail = require(path.join(__dirname, '..', '..', 'api', '_gmail.js'));

const MEMBERS = [
  { name: 'Alicia Almanza', email: 'alicia@example.com', designation: 'Account Manager (POC)', ea_for: '', status: 'active' },
  { name: 'Karla Jardeloza', email: 'karla@example.com', designation: 'Account Manager (POC)', ea_for: '', status: 'active' },
  { name: 'Andy Sample', email: 'andy@example.com', designation: 'Executive Assistant', ea_for: 'Alicia Almanza', status: 'active' },
  { name: 'Kim Sample', email: 'kim@example.com', designation: 'Executive Assistant', ea_for: 'Karla Jardeloza', status: 'active' },
  { name: 'Old Sample', email: 'old@example.com', designation: 'Executive Assistant', ea_for: 'Alicia Almanza', status: 'inactive' },
  { name: 'Lee Sample', email: 'lee@example.com', designation: 'Team Lead', ea_for: '', status: 'active' }
];

module.exports = async function run() {
  // ---- access rule ----
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  assert(eq(mv.allowedAmNames('alicia@example.com', MEMBERS), ['Alicia Almanza']), 'Alicia should open only her own mailbox');
  assert(eq(mv.allowedAmNames('ANDY@example.com ', MEMBERS), ['Alicia Almanza']), "Alicia's EA should open Alicia's mailbox");
  assert(eq(mv.allowedAmNames('kim@example.com', MEMBERS), ['Karla Jardeloza']), "Karla's EA should open only Karla's mailbox");
  assert(eq(mv.allowedAmNames('karla@example.com', MEMBERS), ['Karla Jardeloza']), 'Karla should not open Alicia');
  assert(eq(mv.allowedAmNames('old@example.com', MEMBERS), []), 'An inactive EA opens nothing');
  assert(eq(mv.allowedAmNames('lee@example.com', MEMBERS), []), 'A Team Lead (not AM/EA) opens nothing');
  assert(eq(mv.allowedAmNames('stranger@example.com', MEMBERS), []), 'Someone not in Internal Data opens nothing');
  assert(eq(mv.allowedAmNames('x@example.com', [{ name: 'X', email: 'x@example.com', designation: 'Executive Assistant', ea_for: 'Nobody Real', status: 'active' }]), []), 'An EA whose ea_for is not a real AM opens nothing');
  assert(mv.amMatchesName('Alicia', 'Alicia Almanza') && mv.amMatchesName('alicia almanza', 'Alicia Almanza') && !mv.amMatchesName('Ali', 'Alicia Almanza'), 'gmail_links short AM name should map to the full name');

  // ---- agency matching ----
  const isCompany = gmail.companyTest('alicia@lavaautomation.com');
  const t = mv.agencyTargets({ mustContact: 'Paul <paul@sutkayinsurance.com>; owner@gmail.com, help@lavaautomation.com' }, isCompany);
  assert(eq(t.domains, ['sutkayinsurance.com']), 'Company domain should be searchable, free-mail not: ' + JSON.stringify(t));
  assert(t.emails.includes('owner@gmail.com') && !t.emails.some(e => /lavaautomation/.test(e)), 'Exact free-mail address kept, company address dropped: ' + JSON.stringify(t));
  const match = mv.targetMatcher(t);
  assert(match('jane@sutkayinsurance.com') && match('owner@gmail.com'), 'Same-domain colleague and exact contact should match');
  assert(!match('other@gmail.com') && !match('a@xsutkayinsurance.com'), 'Other gmail users and look-alike domains must not match');
  const q = mv.agencyQuery(t);
  assert(/from:sutkayinsurance\.com/.test(q) && /to:owner@gmail\.com/.test(q) && /^\{.*\}$/.test(q), 'Gmail query should OR from/to/cc/bcc for each target: ' + q);

  // ---- MIME ----
  const b64 = s => Buffer.from(s).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
  const body = mv.extractBody({ mimeType: 'multipart/mixed', parts: [
    { mimeType: 'multipart/alternative', parts: [
      { mimeType: 'text/plain', headers: [{ name: 'Content-Type', value: 'text/plain; charset=UTF-8' }], body: { data: b64('Hi Alicia') } },
      { mimeType: 'text/html', headers: [{ name: 'Content-Type', value: 'text/html; charset="windows-1252"' }], body: { data: Buffer.from('<p>Caf\xe9 policy</p>', 'latin1').toString('base64') } }
    ] },
    { mimeType: 'application/pdf', filename: 'Dec-COI.pdf', headers: [{ name: 'Content-Disposition', value: 'attachment; filename="Dec-COI.pdf"' }], body: { attachmentId: 'att1', size: 52000 } }
  ] });
  assert(body.html === '<p>Café policy</p>', 'HTML part should win and windows-1252 should decode: ' + JSON.stringify(body.html));
  assert(body.text === 'Hi Alicia', 'Plain text should still be kept');
  assert(body.attachments.length === 1 && body.attachments[0].name === 'Dec-COI.pdf' && body.attachments[0].size === 52000, 'Attachment listed: ' + JSON.stringify(body.attachments));
  assert(mv.displayName('"Paul Sutkay" <paul@sutkayinsurance.com>') === 'Paul Sutkay', 'Display name parsed');

  // ---- page ----
  const errors = await withPage(async (page) => {
    const calls = [];
    await page.route('**/api/write', async route => {
      const b = JSON.parse(route.request().postData() || '{}');
      calls.push(b);
      let data = null;
      if (b.op === 'mailBoxes') data = { configured: true, boxes: [{ amName: 'Alicia Almanza', am: 'Alicia', email: 'alicia@example.com', connected: true, error: null }] };
      if (b.op === 'mailList') data = b.pageToken
        ? { threads: [{ id: 't3', subject: 'Older thread', snippet: 'old', from: ['Paul Sutkay'], count: 1, date: Date.UTC(2026, 0, 5), unread: false }], nextPageToken: null }
        : { threads: [
            { id: 't1', subject: 'Renewal docs', snippet: 'Please see attached', from: ['Paul Sutkay', 'me'], count: 2, date: Date.UTC(2026, 11, 20), unread: true },
            { id: 't2', subject: 'VA schedule', snippet: 'Can we move', from: ['Jane'], count: 1, date: Date.UTC(2026, 11, 18), unread: false }
          ], nextPageToken: 'p2' };
      if (b.op === 'mailThread') data = { id: 't1', subject: 'Renewal docs', mailbox: 'alicia@example.com', messages: [
        { id: 'm1', from: 'Alicia <alicia@example.com>', to: 'paul@sutkayinsurance.com', cc: '', date: Date.UTC(2026, 11, 19), snippet: 'Sending over', html: null, text: 'Sending over the renewal docs.', attachments: [] },
        { id: 'm2', from: 'Paul Sutkay <paul@sutkayinsurance.com>', to: 'alicia@example.com', cc: '', date: Date.UTC(2026, 11, 20), snippet: 'Please see attached',
          html: '<p id="hello">Please see attached</p><img src="https://tracker.example/p.gif"><script>parent.__pwned=1</script><img src=x onerror="parent.__pwned=2">', text: null, truncated: false, attachments: [{ name: 'Dec-COI.pdf', size: 52000, type: 'application/pdf' }] }
      ] };
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data, error: null }) });
    });
    await page.goto(`${BASE_URL}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.evaluate(() => {
      const ov = document.getElementById('loginOverlay'); if (ov) ov.style.display = 'none';
      store.agency = [
        { id: 'ag1', agency: 'Sutkay Insurance', poc: 'Alicia', mustContact: 'paul@sutkayinsurance.com', status: 'Active' },
        { id: 'ag2', agency: 'Harbor Mutual', poc: 'Karla', mustContact: '', status: 'Active' }
      ];
      appView = 'reports'; reportsSubView = 'email';
      document.getElementById('reportsView').style.display = 'block';
      renderReportsArea();
    });
    await page.waitForSelector('#emAgencySel');
    const groups = await page.$$eval('#emAgencySel optgroup', gs => gs.map(g => g.label + ':' + Array.from(g.querySelectorAll('option')).map(o => o.textContent).join('|')));
    assert(groups[0] === "Alicia's accounts:Sutkay Insurance" && /Harbor Mutual \(no contact email\)/.test(groups[1] || ''), "Alicia's accounts should be listed first: " + JSON.stringify(groups));
    await page.selectOption('#emAgencySel', 'ag1');
    await page.waitForSelector('[data-emthread="t1"]');
    const listCall = calls.find(c => c.op === 'mailList');
    assert(listCall && listCall.am === 'Alicia' && listCall.agencyId === 'ag1' && listCall.role === 'account-directors', 'mailList should ask for Alicia + the agency: ' + JSON.stringify(listCall));
    assert(await page.$eval('[data-emthread="t1"]', e => e.classList.contains('unread')), 'Unread thread should be marked');
    await page.click('#emMore');
    await page.waitForSelector('[data-emthread="t3"]');
    assert(/every email with this agency/.test(await page.textContent('#emList')), 'Last page should say the list is complete');
    await page.click('[data-emthread="t1"]');
    await page.waitForSelector('iframe.em-frame');
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => {
      const f = document.querySelector('iframe.em-frame');
      const d = f.contentDocument;
      return {
        frames: document.querySelectorAll('iframe.em-frame').length,
        sandbox: f.getAttribute('sandbox'),
        text: d && d.getElementById('hello') ? d.getElementById('hello').textContent : null,
        csp: d && d.querySelector('meta[http-equiv="Content-Security-Policy"]') ? d.querySelector('meta[http-equiv="Content-Security-Policy"]').content : '',
        pwned: window.__pwned || 0,
        folded: document.querySelectorAll('.em-msg-head[aria-expanded="false"]').length,
        atts: document.querySelector('.em-atts') ? document.querySelector('.em-atts').textContent : '',
        showImg: !!document.querySelector('[data-emimg]'),
        gmailLink: !!Array.from(document.querySelectorAll('#emRead a')).find(a => /Open in Gmail/.test(a.textContent))
      };
    });
    assert(r.frames === 1 && r.folded === 1, 'Newest message open, older folded: ' + JSON.stringify(r));
    assert(r.text === 'Please see attached', 'Email HTML should render in the frame: ' + JSON.stringify(r));
    assert(!/allow-scripts/.test(r.sandbox) && !/allow-forms/.test(r.sandbox), 'Frame must not allow scripts or forms: ' + r.sandbox);
    assert(r.pwned === 0, 'Scripts inside an email must never run');
    assert(/img-src data:;/.test(r.csp) && r.showImg, 'Remote images blocked until Show images: ' + r.csp);
    assert(/Dec-COI\.pdf/.test(r.atts), 'Attachment name shown');
    assert(!r.gmailLink, '"Open in Gmail" only shows for the mailbox owner, not an EA');
    await page.click('[data-emimg]');
    await page.waitForTimeout(300);
    const csp2 = await page.evaluate(() => document.querySelector('iframe.em-frame').contentDocument.querySelector('meta[http-equiv="Content-Security-Policy"]').content);
    assert(/img-src data: https: http:/.test(csp2), 'Show images should allow remote images: ' + csp2);
    // open the older (folded) message
    await page.click('.em-msg-head[aria-expanded="false"]');
    await page.waitForTimeout(300);
    assert(await page.evaluate(() => document.querySelectorAll('iframe.em-frame').length) === 2, 'Clicking a folded message should open it');
  });
  // the browser logs every blocked script / image inside the email frame:
  // those are the sandbox and CSP doing their job, not page errors
  const real = errors.filter(e => !/Blocked script execution in 'about:srcdoc'|Content Security Policy|Failed to load resource/.test(e));
  assert(real.length === 0, 'Unexpected page errors: ' + real.join(' | '));
};
