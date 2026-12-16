/* Show Rate Report — server-side copy of the counting rules, shared by the
   two senders in write.js: the Monday cron (automatic email) and the
   "Email to me" button on Reports > Show Rate Report. Not a route: the
   leading underscore keeps Vercel from deploying it as a function (same
   convention as _session.js / _mail.js), so it doesn't count toward the
   Hobby plan's 12-function cap.

   index.html has its own copy of these rules (showRateAccountBucket /
   showRateReportData / showRateReportText) for the on-page report and the
   Copy button; tests/regression/show-rate-monday-report.test.js runs both
   on the same notes and fails if they ever disagree.

   Rules (confirmed by Andy, Dec 2026):
   - Weekly = Check-in / Meeting starting "Week ", Monthly = "Month ".
   - Only Show and No show count. Skip and Rescheduled are left out.
   - One check-in per ACCOUNT per day: two VAs from the same agency checked
     in on the same date count once (the check-in is with the client, so
     both VAs always share the same status).
   - An account belongs to the Account Manager in its Agency
     Accountability POC field, same as the Show Rate Report's AM filter.
   - Show rate = shows / (shows + no-shows). For one Account Manager that
     is their own rate; for the whole team it's the average of each
     Account Manager's own rate.
   - Weeks run Monday to Friday (a weekend note belongs to the week before
     it), same as weekInfo() in index.html. */

// Date-only parse, timezone independent (built from Y/M/D parts in UTC).
function parseDay(s) {
  if (!s) return null;
  s = String(s).trim(); if (!s) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]);
  m = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/.exec(s);
  if (m) { let y = +m[3]; if (y < 100) y += 2000; return Date.UTC(y, +m[1] - 1, +m[2]); }
  const d = new Date(s);
  return isNaN(d) ? null : Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
}
const z = n => ('0' + n).slice(-2);
const isoOf = t => { const d = new Date(t); return d.getUTCFullYear() + '-' + z(d.getUTCMonth() + 1) + '-' + z(d.getUTCDate()); };
function mondayOf(t) { const day = new Date(t).getUTCDay(); return t + (day === 0 ? -6 : 1 - day) * 864e5; }
function weekKeyOf(s) { const t = parseDay(s); return t == null ? null : isoOf(mondayOf(t)); }
function weekLabelOf(key) {
  const mon = parseDay(key), fri = mon + 4 * 864e5, a = new Date(mon), b = new Date(fri);
  return a.getUTCMonth() === b.getUTCMonth()
    ? z(a.getUTCMonth() + 1) + '/' + z(a.getUTCDate()) + '-' + z(b.getUTCDate()) + '/' + a.getUTCFullYear()
    : z(a.getUTCMonth() + 1) + '/' + z(a.getUTCDate()) + '-' + z(b.getUTCMonth() + 1) + '/' + z(b.getUTCDate()) + '/' + b.getUTCFullYear();
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function isMonthKey(k) { return /^\d{4}-\d{2}$/.test(String(k || '')); }
function monthKeyOf(s) { const t = parseDay(s); return t == null ? null : isoOf(t).slice(0, 7); }
function monthLabelOf(key) { const p = String(key).split('-'); return MONTHS[+p[1] - 1] + ' ' + p[0]; }
// "Last week" as seen in the Philippines (UTC+8, no daylight saving).
function lastWeekKeyPH(nowMs) {
  const ph = nowMs + 8 * 3600e3, d = new Date(ph);
  const today = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return isoOf(mondayOf(today) - 7 * 864e5);
}

function bucket(notes, re) {
  const byAccount = new Map();
  notes.forEach(n => {
    if (!re.test(String(n.checkinType || '').trim())) return;
    const st = String(n.status || '').trim();
    if (st !== 'Show' && st !== 'No show') return;
    const t = parseDay(n.date); if (t == null) return;
    const k = String(n.agency || '').trim().toLowerCase() + '|' + isoOf(t);
    if (byAccount.get(k) !== 'Show') byAccount.set(k, st);
  });
  let show = 0, noShow = 0;
  byAccount.forEach(st => { if (st === 'Show') show++; else noShow++; });
  const total = show + noShow;
  return { total, show, noShow, rate: total ? Math.round(show / total * 100) : null };
}
function cadences(notes) { return { weekly: bucket(notes, /^week\s/i), monthly: bucket(notes, /^month\s/i) }; }

/* notes: client_notes rows; agencies: agency_accountability rows;
   am: an Account Manager name, or '' for the whole team. */
function buildReport(notes, agencies, weekKey, am, amNames) {
  const pocByName = new Map();
  (agencies || []).forEach(a => { const nm = String(a.agency || '').trim(); if (nm) pocByName.set(nm, String(a.poc || '').trim()); });
  // weekKey is a week's Monday (YYYY-MM-DD) or, for the page's
  // "View: By month", a calendar month (YYYY-MM) — same as index.html's
  // srInPeriod()/srPeriodLabel().
  const isMonth = isMonthKey(weekKey);
  const inWeek = (notes || []).filter(n => isMonth ? monthKeyOf(n.date) === weekKey : weekKeyOf(n.date) === weekKey);
  const amOf = n => pocByName.get(String(n.agency || '').trim()) || '';
  const base = { weekKey, weekLabel: isMonth ? monthLabelOf(weekKey) : weekLabelOf(weekKey), isMonth, am: am || '' };
  if (am) return Object.assign(base, cadences(inWeek.filter(n => amOf(n) === am)));
  const names = (amNames && amNames.length) ? amNames : [...new Set(inWeek.map(amOf).filter(Boolean))].sort();
  const perAm = names.map(name => Object.assign({ am: name }, cadences(inWeek.filter(n => amOf(n) === name))));
  const team = c => {
    const t = { total: 0, show: 0, noShow: 0 };
    const rates = perAm.map(p => p[c]).filter(b => b.total > 0).map(b => b.rate);
    perAm.forEach(p => { t.total += p[c].total; t.show += p[c].show; t.noShow += p[c].noShow; });
    t.rate = rates.length ? Math.round(rates.reduce((s, r) => s + r, 0) / rates.length) : null;
    return t;
  };
  return Object.assign(base, { weekly: team('weekly'), monthly: team('monthly'), perAm });
}

function reportText(r) {
  const pct = v => v == null ? 'n/a (no check-ins)' : v + '%';
  const block = (title, b) => [title, 'Total check-ins: ' + b.total, 'Showed: ' + b.show, 'No show: ' + b.noShow, 'Average show rate: ' + pct(b.rate)].join('\n');
  const lines = ['Show Rate Report: ' + (r.am || 'All Account Managers'), (r.isMonth ? 'Month: ' : 'Week: ') + r.weekLabel, '',
    block('WEEKLY CHECK-INS', r.weekly), '', block('MONTHLY CHECK-INS', r.monthly)];
  if (!r.am && r.perAm && r.perAm.length) {
    lines.push('', 'BY ACCOUNT MANAGER (weekly / monthly show rate)');
    r.perAm.forEach(p => lines.push(p.am + ': ' + pct(p.weekly.rate) + ' / ' + pct(p.monthly.rate)));
  }
  lines.push('', 'Counted once per account per day. Skip and Rescheduled are not included.');
  return lines.join('\n');
}

/* Reads every row of a table with the service-role key, paging past
   PostgREST's 1000-row default. */
async function selectAll(supabaseUrl, serviceKey, table, columns) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const r = await fetch(`${supabaseUrl}/rest/v1/${table}?select=${columns}`, {
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Range: `${from}-${from + 999}`, 'Range-Unit': 'items' }
    });
    if (!r.ok) throw new Error(table + ' read failed: HTTP ' + r.status);
    const rows = await r.json();
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}
async function loadReportData(supabaseUrl, serviceKey) {
  const [notes, agencies] = await Promise.all([
    selectAll(supabaseUrl, serviceKey, 'client_notes', 'date,agency,checkinType,status'),
    selectAll(supabaseUrl, serviceKey, 'agency_accountability', 'agency,poc')
  ]);
  return { notes, agencies };
}

module.exports = { parseDay, weekKeyOf, weekLabelOf, isMonthKey, monthKeyOf, monthLabelOf, lastWeekKeyPH, buildReport, reportText, loadReportData };
