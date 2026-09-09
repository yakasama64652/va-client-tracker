/* Rule-based SOP completeness check. Fetches a linked SOP document
   server-side (avoids the browser's CORS restriction on cross-origin
   fetches) and scores it against structural signals only — no AI call,
   no external cost, just facts about the document: how long it is, and
   whether it looks like it has real step-by-step instructions rather
   than just a list of headings. This can't judge whether the content is
   actually GOOD, only whether it's present — same honest limitation
   discussed with the user up front.

   Deliberately does NOT check for images, even though that was part of
   the original rubric: Google's HTML export embeds every image as
   inline base64 data in one giant response, and for an image-heavy SOP
   (tested against a real 545-image doc) that meant 62+ seconds just for
   the first byte to arrive — server-side rendering time, not something
   a faster client-side read can fix. That would time out any serverless
   function. The plain-text export (?format=txt) skips images entirely
   and returns in ~4-5 seconds even for that same huge document, so this
   only checks what it can check fast: length and step structure.

   Currently only understands Google Docs links (the format every SOP
   link in this app has been, so far); any other URL is reported as
   unsupported rather than guessed at.
   Requires the same session credential as api/write.js so this endpoint
   can't be used as an anonymous URL-fetch proxy by anyone else. */
const { verifyToken } = require('./_session');

const WRITER_ROLE = 'account-directors';
const MIN_WORDS_COMPLETE = 300;
const MIN_WORDS_EMPTY = 50;

function extractGoogleDocId(link) {
  const m = /\/document\/d\/([a-zA-Z0-9_-]+)/.exec(link || '');
  return m ? m[1] : null;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const { role, credentialHash, link } = req.body || {};
  if (role !== WRITER_ROLE) { res.status(403).json({ error: 'This role cannot run this check.' }); return; }
  const email = verifyToken(credentialHash);
  if (!email) { res.status(403).json({ error: 'Invalid credential.' }); return; }

  const docId = extractGoogleDocId(link);
  if (!docId) {
    res.status(200).json({ ok: false, error: 'Only Google Docs links can be auto-checked right now.' });
    return;
  }

  try {
    const r = await fetch(`https://docs.google.com/document/d/${docId}/export?format=txt`, { redirect: 'follow' });
    if (!r.ok) {
      res.status(200).json({ ok: false, error: 'Could not open this document — make sure it\'s shared as "Anyone with the link can view".' });
      return;
    }
    const text = await r.text();
    const wordCount = text ? text.split(/\s+/).filter(Boolean).length : 0;
    // Three or more numbered markers ("1.", "2)", "Step 3") is a reasonable
    // signal of real sequential steps rather than one stray number.
    const stepMarkers = (text.match(/(?:^|[\s.])(?:step\s*\d+|\d{1,2}[.)])\s/gi) || []).length;
    const hasSteps = stepMarkers >= 3;

    const gaps = [];
    if (wordCount < MIN_WORDS_EMPTY) gaps.push('Document is nearly empty (' + wordCount + ' words).');
    else if (wordCount < MIN_WORDS_COMPLETE) gaps.push('Fairly short (' + wordCount + ' words) — may be missing real detail.');
    if (!hasSteps) gaps.push('No numbered step-by-step structure detected.');
    gaps.push('Screenshots/images are not checked automatically — review that part yourself.');

    const verdict = wordCount < MIN_WORDS_EMPTY ? 'empty' : (wordCount < MIN_WORDS_COMPLETE || !hasSteps) ? 'thin' : 'complete';

    res.status(200).json({ ok: true, wordCount, hasSteps, verdict, gaps, checkedAt: Date.now() });
  } catch (e) {
    console.error('check-sop failed', e);
    res.status(200).json({ ok: false, error: 'Could not reach that document right now.' });
  }
};
