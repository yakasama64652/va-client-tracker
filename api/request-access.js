/* Public, unauthenticated endpoint — anyone can hit this, by design: it's
   what the login page's "Request for an Access" panel calls BEFORE the
   requester has any credential at all (closest existing precedent is
   google-login.js, also reachable with no prior session). Writes exactly
   one row to access_requests with the service-role key (RLS gives anon no
   INSERT policy at all — see the migration SQL — so this is the only way
   in) and emails andy@lavaautomation.com so the request doesn't go
   unnoticed. Accepting/denying it is a separate, authenticated step done
   from inside the app (Internal Data > Access Requests), which goes
   through the normal api/write.js proxy like every other write — this
   endpoint only ever creates a 'pending' row, nothing more. */
const { sendMail } = require('./_mail');

const SUPABASE_URL = 'https://esjxzcmfxtestkettdyp.supabase.co';
const ANDY_EMAIL = 'andy@lavaautomation.com';

// Same 13 portal/branch keys as index.html's #loginRole select and
// api/_session.js's SECURITY_BRANCHES — an allowlist, not a passthrough, so
// a crafted request body can't smuggle an arbitrary string into `team`.
const TEAM_LABELS = {
  'account-directors': 'For account director/managers',
  'training': 'Training department',
  'fst': 'Fulfillment Service Team',
  'accounting': 'Accounting and Finance',
  'rd': 'R&D',
  'sales': 'Sales',
  'it': 'IT',
  'phd': 'PH Director',
  'ft': 'Fulfillment Team',
  'hr': 'HR',
  'marketing': 'Marketing Team',
  'aatd': 'Agency Automate/TD',
  'dd': 'Department Directors'
};

function clean(s, max) {
  return String(s == null ? '' : s).trim().slice(0, max || 200);
}
function escHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const serviceKey = process.env.SUPABASE_SERVICE_KEY;
  if (!serviceKey) {
    res.status(500).json({ error: 'Server is not configured yet.' });
    return;
  }

  const body = req.body || {};
  const firstName = clean(body.firstName, 80);
  const lastName = clean(body.lastName, 80);
  const suffix = clean(body.suffix, 20);
  const team = clean(body.team, 40);
  const designation = clean(body.designation, 100);
  const email = clean(body.email, 150).toLowerCase();

  if (!firstName || !lastName || !team || !designation || !email) {
    res.status(400).json({ error: 'Please fill in all required fields.' });
    return;
  }
  if (!Object.prototype.hasOwnProperty.call(TEAM_LABELS, team)) {
    res.status(400).json({ error: 'Please choose a team from the list.' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }

  const id = require('crypto').randomUUID();

  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/access_requests`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation'
      },
      body: JSON.stringify([{
        id, first_name: firstName, last_name: lastName, suffix, team, designation, email, status: 'pending'
      }])
    });
    const text = await r.text();
    const data = text ? JSON.parse(text) : null;
    if (!r.ok) {
      res.status(500).json({ error: (data && (data.message || JSON.stringify(data))) || 'Could not submit your request.' });
      return;
    }

    const fullName = [firstName, lastName, suffix].filter(Boolean).join(' ');
    const teamLabel = TEAM_LABELS[team] || team;
    const emailBody = '<div style="font-family:Arial,sans-serif;font-size:14px;color:#222">'
      + '<p>Someone is requesting access to the LAVA Automation Tracker Console.</p>'
      + '<p style="margin:6px 0"><b>Name:</b> ' + escHtml(fullName) + '<br>'
      + '<b>Team:</b> ' + escHtml(teamLabel) + '<br>'
      + '<b>Designation:</b> ' + escHtml(designation) + '<br>'
      + '<b>Email:</b> ' + escHtml(email) + '</p>'
      + '<p>Review and accept or deny this request in the Fulfillment Team portal (Internal Data &gt; Access Requests): '
      + '<a href="https://lava-automation.vercel.app/ft.html">open the Fulfillment Team portal</a>.</p>'
      + '<p style="color:#888;font-size:12px">Sent automatically from the LAVA Automation Tracker Console.</p></div>';
    await sendMail(ANDY_EMAIL, 'New access request: ' + fullName, emailBody);

    res.status(200).json({ ok: true });
  } catch (e) {
    console.error('request-access failed', e);
    res.status(500).json({ error: 'Could not submit your request right now.' });
  }
};
