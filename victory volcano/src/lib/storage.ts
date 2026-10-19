// Persistence seam.
//
// The legacy component (src/App.jsx) reads and writes all its state through a
// host-injected `window.storage` KV API:
//     await window.storage.get(key)   -> { value: "<json string>" } | null
//     await window.storage.set(key, jsonString)
//     await window.storage.delete(key)
//
// Backend: this app's own /api/va-session.js (vvKvGet/vvKvSet/vvKvDelete
// actions), authenticated with the phd token minted at sign-in — not
// Supabase directly. That's a deliberate departure from the original
// design (which called Supabase's app_kv table straight from the browser
// with the anon key + RLS): this repo's own established pattern for
// anything worth protecting is a server endpoint using the service-role
// key (see internal_team_members / va_home_posts elsewhere in this app),
// which is also what "use my own webapp's security features" meant in
// practice. Falls back to localStorage if there's no phd identity yet
// (shouldn't normally happen — phd.html is only ever reached after
// index.html's login already minted one) so the app never hard-crashes.

const PREFIX = "vv:"; // namespace localStorage keys

const localBackend = {
  async get(key: string): Promise<{ value: string } | null> {
    try {
      const raw = localStorage.getItem(PREFIX + key);
      return raw === null ? null : { value: raw };
    } catch {
      return null;
    }
  },
  async set(key: string, value: string): Promise<void> {
    try {
      localStorage.setItem(PREFIX + key, value);
    } catch {
      /* quota / private mode — best effort */
    }
  },
  async delete(key: string): Promise<void> {
    try {
      localStorage.removeItem(PREFIX + key);
    } catch {
      /* best effort */
    }
  },
};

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

async function vvCall<T = unknown>(action: string, extra: Record<string, unknown> = {}): Promise<T | null> {
  const token = getPhdToken();
  if (!token) return null;
  try {
    const r = await fetch("/api/va-session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, token, ...extra }),
    });
    const data = await r.json().catch(() => ({}));
    return (data && data.ok) ? (data as T) : null;
  } catch {
    return null;
  }
}

// Server-backed KV; falls back to localStorage when there's no phd
// identity stashed yet (see getPhdToken) or a call fails outright.
const serverBackend = {
  async get(key: string): Promise<{ value: string } | null> {
    const data = await vvCall<{ value: unknown }>("vvKvGet", { key });
    if (data === null) return localBackend.get(key);
    if (data.value == null) return null;
    return { value: JSON.stringify(data.value) };
  },
  async set(key: string, value: string): Promise<void> {
    let parsed: unknown = value;
    try { parsed = JSON.parse(value); } catch { /* store as a raw string */ }
    const data = await vvCall("vvKvSet", { key, value: parsed });
    if (data === null) await localBackend.set(key, value);
  },
  async delete(key: string): Promise<void> {
    const data = await vvCall("vvKvDelete", { key });
    if (data === null) await localBackend.delete(key);
  },
};

/**
 * Install `window.storage`. Call once, before the React app mounts.
 * Idempotent: if a host already provided `window.storage`, it is left in place.
 */
export function installStorage(): void {
  if (typeof window === "undefined") return;
  if (window.storage) return;
  window.storage = serverBackend;
}

export const storage = serverBackend;
