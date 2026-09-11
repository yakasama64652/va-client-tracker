/* Intentionally does no caching at all. This app's whole value is live,
   shared data (Supabase reads/writes, realtime sync) — a service worker
   that cached responses could serve a teammate stale agency/VA/scorecard
   data instead of the current record, which is worse than having no
   offline support at all. This file exists only so the browser considers
   the site an installable PWA (a registered service worker is part of
   that checklist); every request still goes straight to the network,
   completely unchanged. */
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (event) => { event.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', () => { /* no-op: let the browser handle every request normally */ });
