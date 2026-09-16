/* Called on page load to check a session token stored from a previous
   Google sign-in is still genuine and its email is still on the
   allowlist — index.html used to just check "does this look like a
   64-char hex string" on reload, which nothing could actually forge
   *before* this token scheme replaced passcodes, but would have let
   anyone bypass login entirely by hand-typing a fake value into
   localStorage. This re-runs the real signature check every reload
   instead of trusting the stored value's shape. */
const { verifyToken } = require('./_session');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const token = req.body && req.body.token;
  const email = await verifyToken(token);
  res.status(200).json({ ok: !!email, email: email || null });
};
