// Regression suite entry point. Spins up a throwaway static server over
// the repo's own files (read-only — this never touches Supabase or any
// deployed environment) and runs every *.test.js file under regression/.
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const PORT = process.env.TEST_PORT || 8177;
const REPO_ROOT = path.join(__dirname, '..');
const TEST_DIR = path.join(__dirname, 'regression');

function waitForServer(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      fetch(url).then(() => resolve()).catch(() => {
        if (Date.now() > deadline) reject(new Error('Local test server did not come up in time'));
        else setTimeout(attempt, 200);
      });
    };
    attempt();
  });
}

async function main() {
  const quote = (s) => `"${String(s).replace(/"/g, '\\"')}"`;
  const server = spawn(
    `npx --yes http-server ${quote(REPO_ROOT)} -p ${PORT} -c-1 -s`,
    { stdio: 'ignore', shell: true }
  );

  process.env.TEST_BASE_URL = `http://127.0.0.1:${PORT}`;

  const cleanup = () => {
    try {
      if (process.platform === 'win32' && server.pid) {
        spawn(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore', shell: true });
      } else {
        server.kill();
      }
    } catch (e) {}
  };
  process.on('exit', cleanup);

  try {
    await waitForServer(`http://127.0.0.1:${PORT}/index.html`, 15000);

    const files = fs.readdirSync(TEST_DIR).filter(f => f.endsWith('.test.js')).sort();
    if (!files.length) {
      console.log('No test files found in ' + TEST_DIR);
      process.exit(1);
    }

    let pass = 0, fail = 0;
    for (const file of files) {
      const testFn = require(path.join(TEST_DIR, file));
      process.stdout.write(`  ${file} ... `);
      try {
        await testFn();
        console.log('PASS');
        pass++;
      } catch (e) {
        console.log('FAIL');
        console.log('    ' + (e && e.message ? e.message : e));
        fail++;
      }
    }

    console.log(`\n${pass} passed, ${fail} failed (${files.length} total)`);
    process.exit(fail > 0 ? 1 : 0);
  } finally {
    cleanup();
  }
}

main().catch(e => { console.error(e); process.exit(1); });
