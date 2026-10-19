/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SPINE_AI_PROXY_URL: string;
  readonly VITE_SLACK_NOTIFY_URL: string;
  readonly VITE_INTRANET_URL: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

// The legacy component persists through a host-injected `window.storage` KV API.
// Backed by this app's own /api/va-session.js (see src/lib/storage.ts), not
// Supabase directly; the shape is declared here so TypeScript modules can
// reference it.
interface Window {
  storage: {
    get(key: string): Promise<{ value: string } | null>;
    set(key: string, value: string): Promise<void>;
    delete(key: string): Promise<void>;
  };
}
