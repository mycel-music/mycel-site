/* Measuring only: how many rows D1 reads for each request on a busy site (seed.sql), summed from meta.rows_read.
   PLAYWRIGHT=<folder of playwright-core> TEST_PORT=<n> OUT=<folder> node tools/d1_reads/measure.mjs */
import { mkdtempSync, writeFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { startSite, root } from '../upload_test/site.mjs';
import { startPaypal } from '../upload_test/paypal.mjs';

const pw = createRequire(import.meta.url)(resolve(process.env.PLAYWRIGHT));
const out = process.env.OUT, dir = mkdtempSync(join(out, 'site-'));
const pp = await startPaypal((+process.env.TEST_PORT || 8797) + 3);
const CFG = 'tools/d1_reads/wrangler.jsonc', opts = { config: CFG, vars: pp.vars, state: join(dir, 'state') };
let site = await startSite(dir, opts);
await site.stop();
const d1 = join(site.state, 'v3/d1/miniflare-D1DatabaseObject'), file = join(d1, readdirSync(d1).find(f => f.endsWith('.sqlite') && f !== 'metadata.sqlite'));
const seeded = spawnSync('sqlite3', [file], { input: require_('fs').readFileSync(join(root, 'tools/d1_reads/seed.sql')), encoding: 'utf8' });
function require_(m) { return createRequire(import.meta.url)(m); }
if (seeded.status) throw new Error(seeded.stderr);
const count = q => spawnSync('sqlite3', [file, q], { encoding: 'utf8' }).stdout.trim();
const sizes = Object.fromEntries(['tracks', 'playlists', 'listens', 'orders', 'subscribers', 'downloads', 'users', 'sessions', 'scans', 'throttle', 'feedback', 'votes', 'fan_msgs', 'supporters', 'share_devs', 'shares'].map(t => [t, +count(`SELECT COUNT(*) FROM ${t}`)]));
site = await startSite(dir, opts);
const wr = (...a) => spawnSync('npx', ['wrangler', ...a, '--local', '--persist-to', site.state, '-c', CFG], { cwd: root, encoding: 'utf8' });
writeFileSync(join(dir, 'a.mp3'), Buffer.alloc(300000, 1));
wr('r2', 'object', 'put', 'my-music-site/audio/tr0153.mp3', '--file', join(dir, 'a.mp3'));
wr('r2', 'object', 'put', 'my-music-site/audio/tr0001.mp3', '--file', join(dir, 'a.mp3'));
await site.api('POST', '/api/admin/settings', { shop: 'on' });

const rows = async () => (await fetch(site.base + '/__rows')).json();
const settle = () => new Promise(r => setTimeout(r, 700));
const results = [];
async function step(name, fn) { await rows(); await fn(); await settle(); const log = await rows(); results.push({ name, log }); const s = log.reduce((a, x) => a + (x.read || 0), 0); console.log(String(s).padStart(9), ' ', name, `(${log.length} queries)`); }
const H = { 'X-Site': '1', 'content-type': 'application/json' }, A = { ...H, cookie: 'site_s=' + site.session };
const get = (p, h = {}) => fetch(site.base + p, { headers: h }).then(r => r.arrayBuffer().then(() => r.status));
const post = (p, b, h = H) => fetch(site.base + p, { method: 'POST', headers: h, body: JSON.stringify(b) }).then(r => r.text().then(t => r.status + ' ' + t.slice(0, 80)));

console.log('sizes', JSON.stringify(sizes));
const browser = await pw.chromium.launch(), page = await browser.newPage();
const visit = async p => { await page.goto(site.base + p, { waitUntil: 'networkidle' }); await page.waitForTimeout(500); };
await step('visitor: home page, whole load', () => visit('/'));
await step('visitor: release page, whole load', () => visit('/p/release-20'));
await step('visitor: track on a release page, whole load', () => visit('/p/release-20?t=tr0153'));
await step('visitor: cart page, whole load', () => visit('/cart'));
await step('visitor: shows page, whole load', () => visit('/shows'));
await browser.close();
await step('GET /api/site', () => get('/api/site'));
await step('GET /api/p/release-20', () => get('/api/p/release-20'));
await step('stream start: GET /media/s/tr0153 (one range request)', () => get('/media/s/tr0153', { range: 'bytes=0-' }));
await step('play report, first: POST /api/listen', () => post('/api/listen?', { id: 'measure-listen-0001', slug: 'release-20', track: 'tr0153', sec: 20, max: 20, dur: 240, done: 0 }));
await step('play report, update: POST /api/listen', () => post('/api/listen?', { id: 'measure-listen-0001', slug: 'release-20', track: 'tr0153', sec: 80, max: 80, dur: 240, done: 0 }));
await step('play count: POST /api/play/tr0153', () => post('/api/play/tr0153', {}));
await step('cart price: POST /api/shop/cart/price', () => post('/api/shop/cart/price', { items: [{ id: 'pl20', tier: 'mp3' }, { id: 'pl21', track: 'tr0165', tier: 'mp3' }] }));
await step('checkout: POST /api/shop/order', () => post('/api/shop/order', { id: 'pl20', tier: 'mp3', waiver: 1 }).then(s => console.log('           ', s)));
await step('checkout: POST /api/shop/cart', () => post('/api/shop/cart', { items: [{ id: 'pl20', tier: 'mp3' }], waiver: 1, seen: 700 }).then(s => console.log('           ', s)));
await step('order page: GET /api/order/ord004001', () => get('/api/order/ord004001'));
await step('download: GET /dl/order/ord004001/t/tr0001', () => get('/dl/order/ord004001/t/tr0001'));
await step('subscribe: POST /api/subscribe', () => post('/api/subscribe', { email: 'new.person@example.test' }));
await step('sitemap.xml', () => get('/sitemap.xml'));
await step('QR scan /q/tag1', () => get('/q/tag1'));
for (const p of ['/api/admin/all', '/api/admin/stats', '/api/admin/shop', '/api/admin/plays/release-20', '/api/admin/subscribers', '/api/admin/team', '/api/admin/scans', '/api/admin/backup'])
  await step('admin: GET ' + p, () => get(p, A));
const ab = await pw.chromium.launch(), ctx = await ab.newContext(); await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.base }]);
const ap = await ctx.newPage();
for (const p of ['/admin', '/admin/releases', '/admin/sales', '/admin/subscribers', '/admin/team'])
  await step('admin page, whole load: ' + p, async () => { await ap.goto(site.base + p, { waitUntil: 'networkidle' }); await ap.waitForTimeout(800); });
await ab.close();
writeFileSync(join(out, 'results.json'), JSON.stringify({ sizes, results }, null, 1));
await site.stop(); await pp.stop?.();
process.exit(0);
