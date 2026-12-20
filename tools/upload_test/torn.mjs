/* The first request of a new Worker makes the tables (init()). When that request ends before the work is done (the
   visitor leaves), nothing it started may be awaited by later requests: Cloudflare can never settle a promise whose
   request has ended, and every request that waited on it would answer 500 until the Worker is replaced. Local wrangler
   finishes a request's work even when the client leaves, so torn/entry.js plays Cloudflare's part: the first request of
   a fresh site gets a database that never answers and is itself answered at once. The requests after it must answer. */
import net from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { root } from './site.mjs';

const PORT = +process.env.TEST_PORT || 8797;
let passed = 0, failed = 0;
const check = (ok, what, more = '') => { ok ? passed++ : failed++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}${ok || !more ? '' : ' ' + more}`); };
const open = () => new Promise(ok => { const s = net.connect(PORT, 'localhost'); s.on('connect', () => { s.destroy(); ok(true); }); s.on('error', () => ok(false)); });

async function fresh(config) {
  const dir = mkdtempSync(join(tmpdir(), 'mycel-torn-'));
  writeFileSync(join(dir, 'test.env'), 'ADMIN_PASSWORD=torn-test-only\n', { mode: 0o600 });
  const dev = spawn('npx', ['wrangler', 'dev', '-c', config, '--persist-to', join(dir, 'state'), '--port', String(PORT), '--env-file', join(dir, 'test.env'), '--show-interactive-dev-session=false'],
    { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
  let log = ''; for (const s of [dev.stdout, dev.stderr]) s.on('data', b => { log += b; });
  for (let i = 0; !(await open()); i++) { if (i > 240 || dev.exitCode !== null) throw new Error('the local site did not start:\n' + log); await new Promise(r => setTimeout(r, 250)); }
  await new Promise(r => setTimeout(r, 300));
  return { base: `http://localhost:${PORT}`, stop: async () => { try { process.kill(-dev.pid); } catch {} await new Promise(r => setTimeout(r, 500)); rmSync(dir, { recursive: true, force: true }); } };
}
/* a brand-new site whose first visitors come at once: each of them makes the tables, and all answer (seed.json is empty
   here; that its rows would go in once, the batch's NOT EXISTS, was tried by hand) */
async function twoAtOnce() {
  const site = await fresh('wrangler.example.jsonc');
  try {
    const st = await Promise.all([...Array(6)].map((_, i) => fetch(site.base + (i % 2 ? '/' : '/api/site')).then(r => r.status)));
    const again = await Promise.all([...Array(6)].map(() => fetch(site.base + '/api/site').then(r => r.status)));
    check(again.every(s => s === 200), `six first requests at once on a new site: then every request answers (first six: ${st.join(' ')})`, again.join(' '));
  } finally { await site.stop(); }
}

async function tryCut(ms) {
  const dir = mkdtempSync(join(tmpdir(), 'mycel-torn-'));
  writeFileSync(join(dir, 'test.env'), 'ADMIN_PASSWORD=torn-test-only\n', { mode: 0o600 });
  const dev = spawn('npx', ['wrangler', 'dev', '-c', 'tools/upload_test/torn/wrangler.jsonc', '--persist-to', join(dir, 'state'), '--port', String(PORT), '--env-file', join(dir, 'test.env'), '--show-interactive-dev-session=false'],
    { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
  let log = ''; for (const s of [dev.stdout, dev.stderr]) s.on('data', b => { log += b; });
  try {
    for (let i = 0; !(await open()); i++) { if (i > 240 || dev.exitCode !== null) throw new Error('the local site did not start:\n' + log); await new Promise(r => setTimeout(r, 250)); }
    await new Promise(r => setTimeout(r, 300));   // the port opens a moment before the Worker is loaded
    const base = `http://localhost:${PORT}`;
    const was = await fetch(base + '/api/site', { headers: { 'x-torn': '1' } }).then(r => r.status, e => String(e));
    await new Promise(r => setTimeout(r, ms));
    const after = [];
    for (let i = 0; i < 4; i++) {
      const t = Date.now(), c = new AbortController(), timer = setTimeout(() => c.abort(), 15000);
      after.push(await fetch(base + (i % 2 ? '/' : '/api/site'), { signal: c.signal }).then(r => r.status, () => 'no answer in 15 s').finally(() => clearTimeout(timer)) + ` (${Date.now() - t} ms)`);
    }
    check(was === 499 && after.every(s => /^200 /.test(s)), `the first request left its database work unsettled (${was}); ${ms} ms later the next requests answer`, after.join(', '));
    const said = log.replace(/\x1b\[[0-9;]*m/g, '').split('\n').find(l => /promise|settle|another request|different request/i.test(l));
    if (said) console.log('    the Worker logged: ' + said.trim().slice(0, 220));
  } finally {
    try { process.kill(-dev.pid); } catch {}
    await new Promise(r => setTimeout(r, 500));
    rmSync(dir, { recursive: true, force: true });
  }
}

for (const ms of [0, 50]) await tryCut(ms);
await twoAtOnce();
console.log(`\n${failed ? `RESULT: ${failed} of ${passed + failed} checks FAILED` : `${passed} of ${passed} checks passed`}`);
process.exit(failed ? 1 : 0);
