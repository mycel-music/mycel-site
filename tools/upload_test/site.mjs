/* A fresh, empty site on this computer, with a proxy in front of it that counts requests and can break them on purpose. */
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CONFIG = 'wrangler.example.jsonc', PORT = +process.env.TEST_PORT || 8797, FRONT = PORT + 1;   // TEST_PORT=<number>: two test runs at once need two ports

/* o.config: another config than the test site's; o.secrets: which of the three secrets the site gets (all, unless said:
   a site made with the button has only ADMIN_PASSWORD); o.vars: more lines for its environment; o.state: its data folder;
   o.stamp: what a build on Cloudflare would tell the site about itself (MYCEL_STAMP, see tools/update/deploy.mjs) */
/* A click on a Playwright locator. In WebKit a real click is now and then caught by <html> for the whole wait, on a page
   where the same click works the next run (seen on Admin → Team's ticks; not reproduced alone). Then the click is made
   from inside the page, and a line says so, so that it shows if it starts to happen often. */
export async function press(loc, ms = 5000) {
  try { await loc.click({ timeout: ms }); }
  catch (e) { if (!/intercepts pointer events/.test(String(e))) throw e; console.log('  (a click was caught by the page; clicked from inside it)'); await loc.evaluate(b => b.click()); }
}

export async function startSite(dir, o = {}) {
  // made up for this run only; .dev.vars is not used
  const all = { ADMIN_PASSWORD: randomBytes(9).toString('hex'), ADMIN_TOKEN: randomBytes(12).toString('hex'), SECRET: randomBytes(12).toString('hex') };
  const secrets = Object.fromEntries(Object.entries(all).filter(([k]) => !o.secrets || o.secrets.includes(k)));
  writeFileSync(join(dir, 'test.env'), Object.entries({ ...secrets, ...o.vars }).map(([k, v]) => `${k}=${v}`).join('\n') + '\n', { mode: 0o600 });
  const state = o.state || join(dir, 'state'), config = o.config || CONFIG;
  const dev = spawn('npx', ['wrangler', 'dev', '-c', config, '--persist-to', state, '--port', String(PORT), '--env-file', join(dir, 'test.env'), '--show-interactive-dev-session=false',
    ...(o.stamp ? ['--define', 'MYCEL_STAMP:' + JSON.stringify(o.stamp)] : [])],
    { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
  let log = '';
  for (const s of [dev.stdout, dev.stderr]) s.on('data', b => { log += b; });
  const base = `http://localhost:${PORT}`;
  for (let i = 0; ; i++) {
    if (i > 120 || dev.exitCode !== null) throw new Error('the local site did not start:\n' + log);
    try { if ((await fetch(base + '/api/site')).ok) break; } catch {}
    await new Promise(r => setTimeout(r, 500));
  }
  let session = '';
  if (secrets.ADMIN_PASSWORD) {
    const login = await fetch(base + '/api/login', { method: 'POST', headers: { 'X-Site': '1', 'content-type': 'application/json' }, body: JSON.stringify({ password: secrets.ADMIN_PASSWORD }) });
    if (!login.ok) throw new Error(`could not sign in to the local site (${login.status})`);
    session = login.headers.get('set-cookie').split('site_s=')[1].split(';')[0];
    /* a new site starts with the first steps, a folded admin menu and the extra features off (firststeps.mjs and
       simple.mjs test those, with o.fresh). The other tests are about the pages themselves: for them the first steps are
       put away, every page is open and every feature on, as on a site that has been running a while */
    if (!o.fresh) await fetch(base + '/api/admin/settings', { method: 'POST', headers: { 'X-Site': '1', cookie: 'site_s=' + session, 'content-type': 'application/json' },
      body: JSON.stringify({ first_steps: 'off', adm_menu: 'open', mod_superfan: 'on', mod_team: 'on', mod_promo: 'on', mod_chat: 'on', mod_qr: 'on' }) });
  }

  /* rules: functions (req, body) → undefined to pass, 'drop' to cut the connection before the site sees it, 'mute' to
     let the site answer but cut the connection, or { status } to answer instead of the site */
  const seen = [], proxy = { rules: [], seen };
  const server = http.createServer((q, r) => {
    const parts = [];
    q.on('error', () => {});
    q.on('data', b => parts.push(b));
    q.on('end', () => {
      const body = Buffer.concat(parts), u = new URL(q.url, base);
      const entry = { method: q.method, path: u.pathname, key: u.searchParams.get('key'), n: +u.searchParams.get('n') || 0, uploadId: u.searchParams.get('uploadId'), up: u.searchParams.get('up'), size: body.length };
      if (u.pathname.startsWith('/api/admin/upload/')) seen.push(entry);
      const what = proxy.rules.map(f => f(entry)).find(Boolean);
      entry.what = what;
      if (what === 'drop') return q.socket.destroy();
      if (what && what.status) { r.writeHead(what.status, { 'content-type': 'application/json' }); return r.end(JSON.stringify({ error: 'test' })); }
      const out = http.request({ host: 'localhost', port: PORT, method: q.method, path: q.url, headers: { ...q.headers, 'content-length': body.length } }, a => {
        if (what === 'mute') { a.resume(); a.on('end', () => q.socket.destroy()); return; }
        entry.status = a.statusCode;
        r.writeHead(a.statusCode, a.headers);
        a.pipe(r);
      });
      out.on('error', () => q.socket.destroy());
      out.end(body);
    });
  });
  await new Promise(ok => server.listen(FRONT, 'localhost', ok));
  return {
    base, front: `http://localhost:${FRONT}`, port: PORT, session, secrets, proxy, state, config,
    log: () => log,
    api: async (method, path, body) => {
      const r = await fetch(base + path, { method, headers: { 'X-Site': '1', cookie: 'site_s=' + session, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
      return r.headers.get('content-type')?.includes('json') ? r.json() : Buffer.from(await r.arrayBuffer());
    },
    /* a stored file, read from the local R2 */
    object(key, to) {
      const r = spawnSync('npx', ['wrangler', 'r2', 'object', 'get', `my-music-site/${key}`, '--file', to, '--local', '--persist-to', state, '-c', config], { cwd: root, encoding: 'utf8' });
      return r.status === 0;
    },
    /* a question to the local database */
    sql(q) {
      const r = spawnSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--persist-to', state, '-c', config, '--json', '--command', q], { cwd: root, encoding: 'utf8' });
      if (r.status) throw new Error(r.stdout + r.stderr);
      return JSON.parse(r.stdout)[0].results;
    },
    stop() { server.close(); server.closeAllConnections(); try { process.kill(-dev.pid, 'SIGTERM'); } catch {}
      return new Promise(ok => dev.exitCode !== null ? ok() : (dev.once('exit', ok), setTimeout(ok, 8000))); },
  };
}
