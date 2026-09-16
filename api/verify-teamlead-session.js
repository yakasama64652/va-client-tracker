/* Called by TeamLead.html on load to check a stored Team Lead session
   token is still genuine and its email is still granted the
   'team-leaders' branch in Internal Data. Replaces the old check against
   a single shared passcode row in app_access — that had no identity to
   re-verify at all, just a hash comparison anyone with the passcode
   passed identically. */
const { verifyTeamLeadToken } = require('./_session');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const token = req.body && req.body.token;
  const email = await verifyTeamLeadToken(token);
  res.status(200).json({ ok: !!email, email: email || null });
};
