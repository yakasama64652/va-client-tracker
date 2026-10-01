/* Shared mail-relay helper — require()'d only, not a route itself (Vercel
   excludes anything under api/ that starts with "_" from routing, same
   convention as _session.js).

   Wraps the SAME Google Apps Script relay TrainingDept.html already calls
   directly from the browser for trainer task-assignment emails (see that
   file's MAIL_ENDPOINT/MAIL_SECRET constants) — identical
   {token,to,subject,body} contract, already proven in production. The only
   change here is keeping the endpoint URL and shared secret server-side in
   env vars (MAIL_RELAY_URL, MAIL_RELAY_SECRET) instead of embedded in
   shipped HTML, for new server-side callers like request-access.js. Set
   both env vars in Vercel to the exact same values already hardcoded in
   TrainingDept.html — this does not require touching or redeploying the
   Apps Script itself. */
async function sendMail(to, subject, body) {
  const endpoint = process.env.MAIL_RELAY_URL;
  const secret = process.env.MAIL_RELAY_SECRET;
  if (!endpoint || !secret) {
    console.warn('MAIL_RELAY_URL/MAIL_RELAY_SECRET not configured — email not sent.');
    return false;
  }
  try {
    await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // avoids a CORS preflight to Apps Script
      body: JSON.stringify({ token: secret, to, subject, body })
    });
    return true;
  } catch (e) {
    console.error('mail relay failed', e);
    return false;
  }
}

module.exports = { sendMail };
