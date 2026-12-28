/* Scheduled leaving dates for VAs.

   When a VA is set to Terminated or Resigned with a date in the future,
   index.html (commitVaRetention) leaves Retention as it is and saves the
   change as agency_vas.pendingRetention ('Terminated' | 'Resigned') with
   the date in retentionDate. Everything that reads Retention (check-in
   alerts, reports, the VA Dashboard sign-in check in _session.js) keeps
   treating the VA as still working until then.

   applyDue() makes the change on the day: Retention becomes the pending
   value, pendingRetention is cleared, and the profile photo is cleared
   (the same rule api/write.js applies to any Terminated/Resigned save).
   Each change is written to Activity History. The PATCH is conditional on
   pendingRetention still holding the same value, so two runs at once (the
   daily cron and someone opening the dashboard) change and log a VA once.

   "Today" is the date in the Philippines (UTC+8, no daylight saving),
   where the team works. Called from api/write.js: the daily cron, and the
   'applyDueRetention' action the dashboard calls when it loads.

   A Floating start date is scheduled the same way (pendingRetention
   'Floating'). A Floating VA hasn't left, so their photo is kept.

   Needs the pendingRetention column (scripts/sql/va_pending_retention.sql).
   Until it exists, applyDue() returns { setup:false } and does nothing. */
const crypto = require('crypto');

const SUPABASE_URL = 'https://esjxzcmfxtestkettdyp.supabase.co';
const LEAVING = new Set(['Terminated', 'Resigned', 'Buyout']);
const SCHEDULABLE = new Set([...LEAVING, 'Floating']);

function phNow() { return new Date(Date.now() + 8 * 3600e3); }
function phToday() { return phNow().toISOString().slice(0, 10); }

// retentionDate is saved as MM/DD/YYYY; older rows may be YYYY-MM-DD.
function toIso(s) {
  s = String(s || '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  return '';
}

function isDue(v, today) {
  if (!v || !SCHEDULABLE.has(v.pendingRetention)) return false;
  const d = toIso(v.retentionDate);
  return !!d && d <= today;
}

function stamp() {
  const n = phNow(), z = (x) => String(x).padStart(2, '0');
  return `${z(n.getUTCMonth() + 1)}/${z(n.getUTCDate())}/${n.getUTCFullYear()} ${z(n.getUTCHours())}:${z(n.getUTCMinutes())}`;
}

async function applyDue(serviceKey, today) {
  today = today || phToday();
  const h = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' };
  const r = await fetch(`${SUPABASE_URL}/rest/v1/agency_vas?select=id,name,agency_id,retention,pendingRetention,retentionDate&pendingRetention=not.is.null`, { headers: h });
  if (!r.ok) {
    const t = await r.text();
    if (/pendingRetention/i.test(t)) return { setup: false, vas: [], activity: [] };
    throw new Error('agency_vas read failed: HTTP ' + r.status);
  }
  const due = (await r.json()).filter((v) => isDue(v, today));
  if (!due.length) return { setup: true, vas: [], activity: [] };

  const agIds = [...new Set(due.map((v) => v.agency_id).filter(Boolean))];
  const agName = new Map();
  if (agIds.length) {
    const ar = await fetch(`${SUPABASE_URL}/rest/v1/agency_accountability?select=id,agency&id=in.(${agIds.map((x) => encodeURIComponent(x)).join(',')})`, { headers: h });
    if (ar.ok) (await ar.json()).forEach((a) => agName.set(String(a.id), a.agency || ''));
  }

  const vas = [], activity = [];
  for (const v of due) {
    const next = v.pendingRetention;
    const pr = await fetch(`${SUPABASE_URL}/rest/v1/agency_vas?id=eq.${encodeURIComponent(v.id)}&pendingRetention=eq.${encodeURIComponent(next)}`, {
      method: 'PATCH',
      headers: { ...h, Prefer: 'return=representation' },
      body: JSON.stringify(LEAVING.has(next) ? { retention: next, pendingRetention: null, photoUrl: '' } : { retention: next, pendingRetention: null })
    });
    if (!pr.ok) { console.error('scheduled retention update failed for', v.id, pr.status); continue; }
    const rows = await pr.json();
    if (!Array.isArray(rows) || rows.length !== 1) continue; // someone else got there first
    vas.push(rows[0]);
    const nm = v.name || '(unnamed VA)', ag = agName.get(String(v.agency_id));
    const prev = v.retention || '(none)';
    activity.push({
      id: crypto.randomUUID(), ts: Date.now(), date: stamp(), type: 'va-retention',
      entity: nm, prev, next, pos: 0,
      detail: `VA \u201C${nm}\u201D${ag ? ` (${ag})` : ''} updated \u2014 Retention: ${prev} \u2192 ${next} (scheduled for ${v.retentionDate})`
    });
  }
  if (activity.length) {
    const lr = await fetch(`${SUPABASE_URL}/rest/v1/activity_log`, { method: 'POST', headers: h, body: JSON.stringify(activity) });
    if (!lr.ok) console.error('scheduled retention: activity log insert failed', lr.status);
  }
  return { setup: true, vas, activity };
}

module.exports = { applyDue, isDue, toIso, phToday };
