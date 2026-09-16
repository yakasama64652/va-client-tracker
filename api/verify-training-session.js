/* Called by TrainingDept.html on load to check a stored Training
   Manager/Team session token is still genuine and its email is still on
   that role's allowlist. Before this endpoint existed, arriving at
   TrainingDept.html?role=manager granted full manager access with no
   check at all — the passcode/Google check only ever happened back on
   index.html, and nothing about the redirect itself proved the visitor
   had actually passed it. This re-runs the real signature + allowlist
   check every load instead of trusting the URL or a stored value's shape. */
const { verifyTrainingToken } = require('./_session');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const token = req.body && req.body.token;
  const result = await verifyTrainingToken(token);
  res.status(200).json({ ok: !!result, email: result ? result.email : null, role: result ? result.role : null });
};
