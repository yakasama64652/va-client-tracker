// Centralised, typed access to build-time configuration.
// Secrets never live here — only public values. Auth/data persistence no
// longer go through Supabase directly (see lib/storage.ts) — identity comes
// from the parent app's own login (phd.html's localStorage handoff), and
// all data access is proxied through /api/va-session.js.

const env = import.meta.env;

// AI drafting is proxied through a Supabase Edge Function (never the browser).
// Not wired up yet in this integration — every call site already degrades
// gracefully (disabled button / fallback message) when this is empty.
export const SPINE_AI_PROXY_URL = env.VITE_SPINE_AI_PROXY_URL ?? "";
export const SPINE_AI_READY = !!SPINE_AI_PROXY_URL;

// Slack notifications — also not wired up yet; notifySlack() in
// data/repositories.ts is a no-op stub until this has somewhere to point.
export const SLACK_NOTIFY_URL = env.VITE_SLACK_NOTIFY_URL ?? "";

export const INTRANET_URL = env.VITE_INTRANET_URL || "https://lava-automation.vercel.app";
