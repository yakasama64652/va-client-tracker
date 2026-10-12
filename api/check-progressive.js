/* The Insurance Simulators > Progressive tab embeds a separate app
   (progressive-insurance.vercel.app) in an iframe. A browser silently
   refuses to render that iframe if the target sends X-Frame-Options or a
   CSP frame-ancestors directive that blocks this origin — there's no
   reliable client-side way to detect that block (no error event fires;
   it just renders as an empty/broken frame), so this checks the target's
   response headers server-side instead and tells the client whether to
   even attempt the embed. Same pattern as api/check-sop-portal.js.
   Read-only, no auth needed — this is the same information anyone's
   browser devtools would show for that request. */
const TARGET = 'https://progressive-insurance.vercel.app/';

module.exports = async function handler(req, res) {
  try {
    const r = await fetch(TARGET, { method: 'GET', redirect: 'follow' });
    const xfo = (r.headers.get('x-frame-options') || '').toLowerCase();
    const csp = (r.headers.get('content-security-policy') || '').toLowerCase();
    const blockedByXfo = xfo.includes('deny') || xfo.includes('sameorigin');
    const blockedByCsp = /frame-ancestors[^;]*'none'/.test(csp) ||
      (csp.includes('frame-ancestors') && !csp.includes('lava-automation.vercel.app') && !csp.includes("'self'") && !csp.includes('*'));
    res.status(200).json({ embeddable: !(blockedByXfo || blockedByCsp) });
  } catch (e) {
    // A hiccup checking shouldn't block the embed attempt itself — fail
    // open and let the iframe try (the "Open in a new tab" link is always
    // there regardless of what this returns).
    res.status(200).json({ embeddable: true });
  }
};
