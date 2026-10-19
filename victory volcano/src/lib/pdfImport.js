// PDF import helper — extract text from a PDF and parse "name + date" rows into
// work-anniversary entries. Used by the Work Anniversaries manager so admins can bulk-load
// hire dates instead of typing each one. Parsing is best-effort and always previewed before
// saving, so an imperfect match never writes bad data silently.

import * as pdfjsLib from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

/** Extract text from a PDF File/Blob, reconstructed line-by-line (grouped by y position). */
export async function extractPdfText(file) {
  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  const lines = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const rows = {};
    for (const it of content.items) {
      const str = it.str;
      if (!str) continue;
      const y = Math.round(it.transform[5]);
      (rows[y] ||= []).push({ x: it.transform[4], str });
    }
    Object.keys(rows)
      .sort((a, b) => b - a) // top-to-bottom
      .forEach((y) => {
        const line = rows[y].sort((a, b) => a.x - b.x).map((i) => i.str).join(" ").replace(/\s+/g, " ").trim();
        if (line) lines.push(line);
      });
  }
  return lines.join("\n");
}

const MONTHS = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9,
  september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

function iso(y, m, d) {
  const yy = Number(y), mm = Number(m), dd = Number(d);
  if (!yy || !mm || !dd || mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  return `${yy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}

/** Find the first date in a line; returns { iso, match } or null. */
function findDate(line) {
  let m;
  // 2020-01-05 / 2020/01/05
  if ((m = line.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/))) {
    const d = iso(m[1], m[2], m[3]); if (d) return { iso: d, match: m[0] };
  }
  // 01/05/2020 / 1-5-2020  (assume MM/DD/YYYY)
  if ((m = line.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\b/))) {
    const d = iso(m[3], m[1], m[2]); if (d) return { iso: d, match: m[0] };
  }
  // Jan 5, 2020 / January 5 2020
  if ((m = line.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/))) {
    const mo = MONTHS[m[1].toLowerCase()]; const d = mo && iso(m[3], mo, m[2]); if (d) return { iso: d, match: m[0] };
  }
  // 5 Jan 2020 / 5th January, 2020
  if ((m = line.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})\b/))) {
    const mo = MONTHS[m[2].toLowerCase()]; const d = mo && iso(m[3], mo, m[1]); if (d) return { iso: d, match: m[0] };
  }
  return null;
}

const LABELS = /\b(hire date|start date|start|hired|joined|join date|anniversary|date|employee|name|since)\b/gi;

/**
 * Parse extracted PDF text into anniversary rows: [{ name, startDate, matched }].
 * `rosterNames` is used to normalize/validate names (matched=true when found on the roster).
 */
export function parseAnniversaries(text, rosterNames = []) {
  const roster = rosterNames.filter(Boolean);
  const out = [];
  for (const raw of String(text).split(/\n+/)) {
    const line = raw.trim();
    if (!line) continue;
    const hit = findDate(line);
    if (!hit) continue;
    let name = line
      .replace(hit.match, " ")
      .replace(LABELS, " ")
      .replace(/[|,;:_]+/g, " ")
      .replace(/[-–—]+/g, " ")
      .replace(/\d+/g, " ")
      .replace(/\s{2,}/g, " ")
      .trim();
    if (name.length < 2) continue;
    // Normalize against the roster when we can (exact first, then contains either way).
    const lower = name.toLowerCase();
    const exact = roster.find((n) => n.toLowerCase() === lower);
    const partial = roster.find((n) => n.toLowerCase().includes(lower) || lower.includes(n.toLowerCase()));
    const finalName = exact || partial || name;
    out.push({ name: finalName, startDate: hit.iso, matched: !!(exact || partial) });
  }
  // De-dupe by name (keep the first occurrence).
  const seen = new Set();
  return out.filter((r) => { const k = r.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
}
