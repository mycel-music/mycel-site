/* The busy site and its requests, for measure.mjs (a table) and tools/upload_test/rows.mjs (budgets). Each step is
   { name, kind, rows, written, log }: kind is the budget it falls under, log every query with its rows read. */
import { mkdtempSync, writeFileSync, readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { startSite, root } from '../upload_test/site.mjs';
import { startPaypal } from '../upload_test/paypal.mjs';

export const CFG = 'tools/d1_reads/wrangler.jsonc';
export async function busySite(out) {
  const dir = mkdtempSync(join(out, 'site-'));
  const pp = await startPaypal((+process.env.TEST_PORT || 8797) + 3);
  const opts = { config: CFG, vars: pp.vars, state: join(dir, 'state') };
  let site = await startSite(dir, opts);
  await site.stop();
  const d1 = join(site.state, 'v3/d1/miniflare-D1DatabaseObject'), file = join(d1, readdirSync(d1).find(f => f.endsWith('.sqlite') && f !== 'metadata.sqlite'));
  const seeded = spawnSync('sqlite3', [file], { input: readFileSync(join(root, 'tools/d1_reads/seed.sql')), encoding: 'utf8' });
  if (seeded.status) throw new Error(seeded.stderr);
  const count = q => spawnSync('sqlite3', [file, q], { encoding: 'utf8' }).stdout.trim();
  const sizes = Object.fromEntries(['settings', 'tracks', 'playlists', 'listens', 'orders', 'subscribers', 'downloads', 'users', 'scans', 'throttle', 'feedback'].map(t => [t, +count(`SELECT COUNT(*) FROM ${t}`)]));
  site = await startSite(dir, opts);
  const wr = (...a) => spawnSync('npx', ['wrangler', ...a, '--local', '--persist-to', site.state, '-c', CFG], { cwd: root, encoding: 'utf8' });
  writeFileSync(join(dir, 'a.mp3'), Buffer.alloc(300000, 1));
  for (const id of ['tr0153', 'tr0001']) wr('r2', 'object', 'put', `my-music-site/audio/${id}.mp3`, '--file', join(dir, 'a.mp3'));
  await site.api('POST', '/api/admin/settings', { shop: 'on' });
  return { site, pp, sizes, file, count, stop: async () => { await site.stop(); await pp.stop?.(); } };
}

export async function measure(busy, pw, say = () => {}) {
  const { site } = busy, base = site.base;
  const rows = async () => (await fetch(base + '/__rows')).json();
  const settle = () => new Promise(r => setTimeout(r, 700));
  const steps = [];
  async function step(name, kind, fn) {
    await rows(); await fn(); await settle();
    const log = await rows(), st = { name, kind, rows: log.reduce((a, x) => a + (x.read || 0), 0), written: log.reduce((a, x) => a + (x.written || 0), 0), log };
    steps.push(st); say(st);
  }
  const H = { 'X-Site': '1', 'content-type': 'application/json' }, A = { ...H, cookie: 'site_s=' + site.session };
  const get = (p, h = {}) => fetch(base + p, { headers: h }).then(r => r.arrayBuffer().then(() => r.status));
  const post = (p, b, h = H) => fetch(base + p, { method: 'POST', headers: h, body: JSON.stringify(b) }).then(r => r.text().then(t => r.status + ' ' + t.slice(0, 80)));

  await step('first request after the update (makes the indexes)', 'once', async () => { await get('/api/site'); await new Promise(r => setTimeout(r, 3000)); });
  const browser = await pw.chromium.launch(), page = await browser.newPage();
  const visit = async p => { await page.goto(base + p, { waitUntil: 'networkidle' }); await page.waitForTimeout(500); };
  for (const [name, p] of [['home page', '/'], ['release page', '/p/release-20'], ['track on a release page', '/p/release-20?t=tr0153'], ['cart page', '/cart'], ['shows page', '/shows']]) {
    await step(`visitor: ${name}, first after a change`, 'page-cold', () => visit(p));
    await step(`visitor: ${name}`, 'page', () => visit(p));
  }
  await browser.close();
  await step('stream start: one range request', 'count', () => get('/media/s/tr0153?p=release-20', { range: 'bytes=0-' }));
  await step('play report, first', 'count', () => post('/api/listen?', { id: 'measure-listen-0001', slug: 'release-20', track: 'tr0153', sec: 20, max: 20, dur: 240, done: 0 }));
  await step('play report, later', 'count', () => post('/api/listen?', { id: 'measure-listen-0001', slug: 'release-20', track: 'tr0153', sec: 80, max: 80, dur: 240, done: 0 }));
  await step('play count (/api/play)', 'count', () => post('/api/play/tr0153', {}));
  await step('QR scan', 'count', () => get('/q/tag1'));
  await step('cart price', 'form', () => post('/api/shop/cart/price', { items: [{ id: 'pl20', tier: 'mp3' }, { id: 'pl21', track: 'tr0165', tier: 'mp3' }] }));
  await step('checkout (cart)', 'form', () => post('/api/shop/cart', { items: [{ id: 'pl20', tier: 'mp3' }], waiver: 1, seen: 700 }));
  await step('subscribe', 'form', () => post('/api/subscribe', { email: 'new.person@example.test' }));
  await step('order page', 'form', () => get('/api/order/ord004001'));
  await step('paid download', 'form', () => get('/dl/order/ord004001/t/tr0001'));
  for (const p of ['/api/admin/all', '/api/admin/shop', '/api/admin/team']) await step('admin: ' + p, 'admin', () => get(p, A));
  await step('admin: /api/admin/subscribers, first look of the day', 'admin-day', () => get('/api/admin/subscribers', A));   // counted once a day, then kept
  await step('admin: /api/admin/subscribers', 'admin', () => get('/api/admin/subscribers', A));
  await step('admin: /api/admin/scans, first look after the update (keeps the totals)', 'once', () => get('/api/admin/scans', A));
  await step('admin: /api/admin/scans', 'admin', () => get('/api/admin/scans', A));
  await step('admin: plays of one release (every play of it, for its chart)', 'release-plays', () => get('/api/admin/plays/release-20', A));
  await step('statistics, first look after the update', 'once', () => get('/api/admin/stats', A));
  await step('statistics, again', 'stats', () => get('/api/admin/stats', A));
  /* the next morning: yesterday is not kept yet, the totals and the mailing list are a day old */
  const sql = q => { const r = spawnSync('sqlite3', [busy.file, q], { encoding: 'utf8' }); if (r.status) throw new Error(r.stderr); };
  sql("DELETE FROM stat_days WHERE k='plays' AND day=(SELECT MAX(day) FROM stat_days WHERE k='plays'); UPDATE stat_days SET day=date(day, '-1 day') WHERE k IN ('total', 'scans'); DELETE FROM stat_days WHERE k='subs'");
  await step('statistics, first look of a day', 'stats-day', () => get('/api/admin/stats', A));
  const link = (await (await fetch(base + '/api/admin/statslink', { headers: A })).json()).url.replace(/^https?:\/\/[^/]+/, '');
  await step('stats connector call', 'stats', () => post(link, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'site_stats' } }, { 'content-type': 'application/json' }));
  const ab = await pw.chromium.launch(), ctx = await ab.newContext(); await ctx.addCookies([{ name: 'site_s', value: site.session, url: base }]);
  const ap = await ctx.newPage();
  for (const p of ['/admin', '/admin/releases', '/admin/sales', '/admin/subscribers', '/admin/team', '/admin/look'])
    await step('admin page: ' + p, 'admin-page', async () => { await ap.goto(base + p, { waitUntil: 'networkidle' }); await ap.waitForTimeout(800); });
  await ab.close();
  await step('admin: backup (all data, on request)', 'backup', () => get('/api/admin/backup', A));
  return steps;
}
export const loadPw = () => createRequire(import.meta.url)(resolve(process.env.PLAYWRIGHT || 'playwright-core'));
