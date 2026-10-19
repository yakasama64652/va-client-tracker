// Data-access layer used by App.jsx. Originally a typed relational CRUD
// layer over a dozen Supabase tables (victories/headlines/comments/…) —
// but App.jsx itself only ever called 3 of those functions (confirmed by a
// full audit before this integration); everything else the UI persists
// goes through the window.storage KV seam instead (see lib/storage.ts).
// The unused relational functions were dropped rather than kept as dead
// code, since they depended on a Supabase client (lib/supabase.ts) that no
// longer exists in this integration (auth/data now come from the parent
// app's own login + /api/va-session.js, not Supabase directly).

import type { Employee } from "../types/domain";

function getPhdToken(): string | null {
  try {
    const raw = localStorage.getItem("lava_vv_identity");
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { token?: string };
    return parsed.token || null;
  } catch {
    return null;
  }
}

// ── Employees ─────────────────────────────────────────────────────────────────
export async function listEmployees(): Promise<Employee[]> {
  const token = getPhdToken();
  if (!token) return [];
  try {
    const r = await fetch("/api/va-session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "vvListEmployees", token }),
    });
    const data = await r.json().catch(() => ({}));
    return (data && data.ok && Array.isArray(data.employees)) ? (data.employees as Employee[]) : [];
  } catch {
    return [];
  }
}

// ── Self-service team edit ────────────────────────────────────────────────────
// Not wired up in this integration (OnboardingScreen/ProfileSettings' own
// team-edit flow is out of scope for v1 — roster fields are set directly
// in Supabase for now). Kept as a safe no-op rather than removed so any
// remaining caller fails quietly instead of throwing.
export async function updateMyTeam(_input: {
  country?: string | null;
  group?: string | null;
  position?: string | null;
  name?: string | null;
  department?: string | null;
}): Promise<Employee | null> {
  return null;
}

// ── Slack notify ──────────────────────────────────────────────────────────────
// Not wired up in this integration (no Edge Function/Slack webhook
// available here) — every call site in App.jsx already treats this as
// best-effort and never depends on it succeeding.
export async function notifySlack(_payload: Record<string, unknown>): Promise<void> {
  /* no-op */
}
