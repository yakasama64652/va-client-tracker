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

   Called from two different portals that share this same SOP data (see
   the 'sops' table doc comment in both index.html and TrainingDept.html):
   the main account-directors session (verifyToken, a plain-email token)
   and the Training Department session (verifyTrainingToken, a role|email
   token minted for training-manager/training-team) — accepting either
   mirrors how api/training-write.js already accepts both roles for this
   same table, and neither portal sends a `role` field for this endpoint,
   so a valid credential of either shape is all that's checked. */
const { verifyToken, verifyTrainingToken } = require('./_session');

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
  const { credentialHash, link } = req.body || {};
  const identity = (await verifyToken(credentialHash)) || (await verifyTrainingToken(credentialHash));
  if (!identity) { res.status(403).json({ error: 'Invalid or expired session — please sign in again.' }); return; }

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
    const stepMarkerRegex = /(?:^|[\s.])(?:step\s*\d+|\d{1,2}[.)])\s/gi;
    const stepMarkers = (text.match(stepMarkerRegex) || []).length;
    const STEP_MARKER_MIN = 3;
    const hasSteps = stepMarkers >= STEP_MARKER_MIN;

    // Each gap explains what was measured, the number found, and the
    // threshold it was measured against — not just a pass/fail label —
    // so a manager can see exactly why a doc landed on a given verdict.
    const gaps = [];
    if (wordCount < MIN_WORDS_EMPTY) {
      gaps.push(`Document is nearly empty — only ${wordCount} word${wordCount===1?'':'s'} found (docs under ${MIN_WORDS_EMPTY} are treated as empty).`);
    } else if (wordCount < MIN_WORDS_COMPLETE) {
      gaps.push(`Fairly short — ${wordCount} words found, ${MIN_WORDS_COMPLETE}+ expected for a thorough SOP.`);
    }
    if (!hasSteps) {
      gaps.push(`No real step-by-step structure detected — found ${stepMarkers} numbered marker${stepMarkers===1?'':'s'} (like "1." or "Step 2"), ${STEP_MARKER_MIN}+ expected for a real sequence.`);
    }
    gaps.push('Screenshots/images are not checked automatically — review that part yourself.');

    const verdict = wordCount < MIN_WORDS_EMPTY ? 'empty' : (wordCount < MIN_WORDS_COMPLETE || !hasSteps) ? 'thin' : 'complete';

    res.status(200).json({
      ok: true, wordCount, hasSteps, stepMarkers, verdict, gaps, checkedAt: Date.now(),
      thresholds: { minWordsEmpty: MIN_WORDS_EMPTY, minWordsComplete: MIN_WORDS_COMPLETE, minStepMarkers: STEP_MARKER_MIN }
    });
  } catch (e) {
    console.error('check-sop failed', e);
    res.status(200).json({ ok: false, error: 'Could not reach that document right now.' });
  }
};
