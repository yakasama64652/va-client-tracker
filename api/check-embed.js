/* Shared embeddability check for every external app this project embeds
   in an iframe (the SOP portal, and the Insurance Simulators' Progressive/
   EZLynx panels) — a browser silently refuses to render an iframe when the
   target sends X-Frame-Options or a CSP frame-ancestors directive that
   blocks this origin, with no error event to react to, so this asks the
   question server-side (reading the same response headers a browser
   would) before the client even attempts the embed.

   One generic ?target=<key> endpoint rather than one file per target:
   Vercel's Hobby plan caps a deployment at 12 Serverless Functions, and
   this project was already sitting at exactly that limit before the two
   simulator panels were added as their own dedicated endpoints, which
   broke the deploy. The three were merged back into the one slot this
   replaces (api/check-sop-portal.js) instead of adding two more. */
const TARGETS = {
  sop: 'https://lava-insurance-sop-portal.vercel.app/',
  progressive: 'https://progressive-insurance.vercel.app/',
  ezlynx: 'https://ez-lynx.vercel.app/',
};

module.exports = async function handler(req, res) {
  const target = TARGETS[(req.query && req.query.target) || ''];
  // No known target (or a network hiccup below) shouldn't block the embed
  // attempt itself — fail open and let the iframe try. "Open in a new
  // tab" is always there regardless of what this returns.
  if (!target) { res.status(200).json({ embeddable: true }); return; }
  try {
    const r = await fetch(target, { method: 'GET', redirect: 'follow' });
    const xfo = (r.headers.get('x-frame-options') || '').toLowerCase();
    const csp = (r.headers.get('content-security-policy') || '').toLowerCase();
    const blockedByXfo = xfo.includes('deny') || xfo.includes('sameorigin');
    const blockedByCsp = /frame-ancestors[^;]*'none'/.test(csp) ||
      (csp.includes('frame-ancestors') && !csp.includes('lava-automation.vercel.app') && !csp.includes("'self'") && !csp.includes('*'));
    res.status(200).json({ embeddable: !(blockedByXfo || blockedByCsp) });
  } catch (e) {
    res.status(200).json({ embeddable: true });
  }
};
