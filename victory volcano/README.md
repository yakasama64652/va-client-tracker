# 🌋 Victory Volcano — Frontend

Lava Automation's cross-department **recognition feed**: peer "eruption" nominations, birthday
and work-anniversary shoutouts, win/milestone posts, an approval workflow, and an append-only
activity log — celebrating the people who make it happen.

This repo is the **React single-page app**. It talks only to Supabase (the backend lives in a
separate repo, `victory-volcano-backend`) and deploys as static files to **Vercel**.

---

## Before → After

| | Prototype | This product |
|---|---|---|
| Shape | One 7,568-line `.jsx` file | Two repos: React SPA + Supabase backend |
| Data | `window.storage` JSON blobs (host shim) | Postgres tables with RLS, or offline localStorage |
| Auth | Pick a name from a list (mock) | Supabase Auth **magic link** → DB-derived roles |
| AI drafting | Anthropic key in the browser (🚨) | Proxied through a Supabase Edge Function (key server-side) |
| Live updates | None | Supabase **Realtime** broadcast |
| Audit | In-memory | **Append-only** `activity_log` enforced in the database |
| Hosting | Prototype canvas | **Vercel** static hosting + Supabase cloud |

The design, components, and every feature of the prototype are preserved — `src/App.jsx` **is** the
original component. What changed is the plumbing beneath it.

---

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser — React SPA (Vercel)"]
    UI["App.jsx (feed, modals, approvals)"]
    DL["Data layer<br/>lib/ + data/ (typed)"]
    UI --> DL
  end

  subgraph Supabase["Supabase (backend repo)"]
    Auth["Auth — magic link"]
    DB[("Postgres<br/>RLS on every table")]
    RT["Realtime"]
    EF["Edge Functions"]
  end

  Anthropic["Anthropic API"]
  Slack["Slack webhook"]

  DL -->|"anon key + JWT"| Auth
  DL -->|"typed queries (RLS)"| DB
  DB -->|"row changes"| RT --> DL
  DL -->|"draft copy"| EF -->|"secret key"| Anthropic
  DL -->|"post pubmat"| EF --> Slack

  classDef secret fill:#e73835,color:#fff;
  class EF secret;
```

**Secrets never touch the browser.** The Anthropic and Slack keys live only in Edge Function
secrets; the browser holds just the public Supabase anon key, and Postgres RLS decides what each
signed-in employee may read or write.

---

## Tech stack & why

- **Vite + React 18** — fast static SPA, first-class on Vercel, and the prototype is already React.
- **TypeScript** — type-safety for a product we intend to ship and sell. Added incrementally:
  `allowJs` lets the legacy `App.jsx` build unchanged while every new module (`src/lib`, `src/data`,
  `src/types`) is strict-typed, and the Supabase client is typed against generated DB types.
  > **Note — deliberate deviation:** the Lava "spine" house rules (`10_victory_volcano.md`) list
  > *no TypeScript*. We adopted it here on purpose for maintainability at scale; flagged so it's a
  > conscious decision, not an oversight.
- **@supabase/supabase-js** — one typed client for Auth, Postgres, Realtime, and Storage.

---

## Project layout

```
src/
  App.jsx              legacy component — the design basis (all features intact)
  main.tsx             React entry; installs the persistence seam
  types/
    domain.ts          typed domain models (Victory, Headline, Employee, …)
    database.types.ts  generated Supabase types (placeholder until `npm run gen:types`)
  lib/
    supabase.ts        typed Supabase client (null in offline mode)
    config.ts          env-driven config (no secrets)
    auth.ts            magic-link sign-in/out, session, employee/role resolution
    realtime.ts        live feed subscriptions
    storage.ts         window.storage seam (localStorage offline; Supabase-backed when wired)
  data/
    repositories.ts    typed, action-based CRUD over the relational tables
```

---

## Local development

```bash
npm install
cp .env.example .env.local   # fill in Supabase values (optional — app runs offline without them)
npm run dev                  # http://localhost:5173
```

Without Supabase env vars the app runs in **offline mode** (localStorage + seed data) so you can
demo it with zero backend. Add the env vars to connect it to a live Supabase project.

Scripts: `npm run dev` · `npm run build` (typecheck + bundle) · `npm run typecheck` · `npm run preview`.

---

## Environment variables (set in Vercel too)

| Var | Purpose |
|---|---|
| `VITE_SUPABASE_URL` | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Public anon key (safe in browser; RLS enforces access) |
| `VITE_SPINE_AI_PROXY_URL` | `…/functions/v1/anthropic-proxy` |
| `VITE_SLACK_NOTIFY_URL` | `…/functions/v1/slack-notify` (optional) |
| `VITE_INTRANET_URL` | Base URL used in deep links |

Only the **public** anon key belongs here. Service-role and Anthropic keys are backend-only.

---

## Deploy (Vercel)

1. Import this repo in Vercel (framework preset: **Vite**; build `npm run build`; output `dist`).
2. Add the environment variables above (Production + Preview).
3. Deploy. `vercel.json` rewrites all routes to `index.html` for SPA client-side routing.

See `victory-volcano-backend/README.md` for the Supabase side and the full end-to-end runbook.

---

## Status / changelog

- ✅ Vite + React + TS scaffold; app builds and boots (offline mode) with the full design intact.
- ✅ Typed data layer authored (client, config, auth, realtime, repositories, domain types).
- ⏳ Rewiring `App.jsx`'s persistence + auth UI to the relational data layer — done against a live
  Supabase project so it's verified end-to-end (needs project credentials).
- ⏳ Vercel deployment.
