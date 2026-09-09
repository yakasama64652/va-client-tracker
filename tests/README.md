# Regression suite

Local-only. Not deployed — the repo root has no `package.json`, so Vercel's
build never sees this folder. Runs against a throwaway static server over
the repo's own files with every Supabase call mocked; nothing here ever
touches the real database or a deployed environment.

## Setup (one time)

```
cd tests
npm install
```

## Run

```
cd tests
npm test
```

This starts a local server on port 8177 (override with `TEST_PORT`), runs
every `*.test.js` file under `regression/`, and prints a pass/fail summary.
Exit code is non-zero if anything failed.

## Adding a test

Drop a new file in `regression/`, name it `*.test.js`, and export an async
function that throws on failure (see `helpers.js` for `withPage`/`assert`).
It's picked up automatically — no registration needed.

## Gotcha worth knowing

`appView`, `reportsSubView`, and `tab` are `let` globals in `index.html`'s
classic (non-module) script. `let`/`const` globals are **not** own
properties of `window`, so `window.appView = 'reports'` silently creates
an unrelated shadow property instead of reaching the binding the app's
code actually reads. Set them as bare identifiers inside `page.evaluate()`
instead (see `regression/csv-export-scope.test.js`).
