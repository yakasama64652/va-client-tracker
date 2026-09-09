const { chromium } = require('playwright');

const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:8155';

// Every test hits a fully mocked backend — no real Supabase project, no
// real credentials, nothing that could touch production data. Tests only
// ever read the local static files this repo already serves.
async function withPage(fn) {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push('console.error: ' + msg.text()); });
  await page.route('**/*.supabase.co/**', route => {
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  });
  try {
    await fn(page, errors);
  } finally {
    await browser.close();
  }
  return errors;
}

function assert(cond, message) {
  if (!cond) throw new Error('Assertion failed: ' + message);
}

module.exports = { withPage, assert, BASE_URL };
