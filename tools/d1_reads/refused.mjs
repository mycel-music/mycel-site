/* Measuring only: what a visitor, a buyer and the artist get when D1 refuses every read (as past the free plan's daily
   rows). Uses the data a measure.mjs run left: STATE=<its site-…/state folder> OUT=<folder> PLAYWRIGHT=… node tools/d1_reads/refused.mjs */
import { mkdtempSync } from 'node:fs'; import { join } from 'node:path';
import { startSite } from '../upload_test/site.mjs';
import { CFG, loadPw } from './run.mjs';
const dir = mkdtempSync(join(process.env.OUT, 'ref-'));
const site = await startSite(dir, { config: CFG, state: process.env.STATE });
const b = await loadPw().chromium.launch(), page = await b.newPage();
for (const p of ['/', '/p/release-20']) { await page.goto(site.base + p, { waitUntil: 'networkidle' }); await page.waitForTimeout(1500); }   // visitors came by before: kept copies exist
await fetch(site.base + '/__refuse?on=1');
const A = { cookie: 'site_s=' + site.session };
for (const [p, h] of [['/', {}], ['/p/release-20', {}], ['/api/site', {}], ['/api/p/release-20', {}], ['/p/release-21', {}], ['/media/s/tr0153?p=release-20', { range: 'bytes=0-9' }],
  ['/dl/order/ord004001/t/tr0001', {}], ['/admin', A], ['/api/admin/all', A]]) {
  const r = await fetch(site.base + p, { headers: h }); const t = await r.text();
  console.log(r.status, p.padEnd(30), (r.headers.get('content-type') || '').padEnd(32), JSON.stringify(t.replace(/\s+/g, ' ').slice(0, 110)));
}
const l = await fetch(site.base + '/api/listen?', { method: 'POST', headers: { 'X-Site': '1', 'content-type': 'application/json' }, body: JSON.stringify({ id: 'refused-listen-01', slug: 'release-20', track: 'tr0153', sec: 30 }) });
console.log(l.status, 'POST /api/listen (play counting)');
const played = await page.evaluate(async () => (await fetch('/media/s/tr0153?p=release-20', { headers: { range: 'bytes=0-' } })).status);   // the test file is not real audio, so the answer is what counts
console.log('the open release page asks for the track:', played);
const p2 = await b.newPage(); await p2.goto(site.base + '/p/release-20', { waitUntil: 'networkidle' }); await p2.screenshot({ path: join(process.env.OUT, 'refused-release.png') });
console.log('a new visit to the release page shows:', JSON.stringify((await p2.locator('h1, h2').first().textContent().catch(() => '')).trim().slice(0, 80)), '/ errors on the page:', await p2.locator('text=server error').count());
const p3 = await b.newPage(); await p3.goto(site.base + '/p/release-21'); await p3.screenshot({ path: join(process.env.OUT, 'refused-uncached.png') });
await fetch(site.base + '/__refuse?on=0'); await b.close(); await site.stop(); process.exit(0);
