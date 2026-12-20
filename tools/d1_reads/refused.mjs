/* Measuring only: what a visitor gets when D1 refuses every read. Uses the state measure.mjs left (STATE=<folder>). */
import { mkdtempSync } from 'node:fs'; import { createRequire } from 'node:module'; import { join, resolve } from 'node:path';
import { startSite } from '../upload_test/site.mjs';
const pw = createRequire(import.meta.url)(resolve(process.env.PLAYWRIGHT));
const dir = mkdtempSync(join(process.env.OUT, 'ref-'));
const site = await startSite(dir, { config: 'tools/d1_reads/wrangler.jsonc', state: process.env.STATE });
const b = await pw.chromium.launch(), page = await b.newPage();
await page.goto(site.base + '/p/release-20', { waitUntil: 'networkidle' });   // a page already open in a visitor's browser
await fetch(site.base + '/__refuse?on=1');
for (const p of ['/', '/p/release-20', '/media/s/tr0153?p=release-20', '/api/site', '/static/app.js', '/admin', '/dl/order/ord004001/t/tr0001']) {
  const r = await fetch(site.base + p, { headers: { range: 'bytes=0-' } }); const t = await r.text();
  console.log(r.status, p.padEnd(34), r.headers.get('content-type'), JSON.stringify(t.slice(0, 90)));
}
const played = await page.evaluate(async () => { const a = new Audio('/media/s/tr0153?p=release-20'); try { await a.play(); return 'plays'; } catch (e) { return 'refused: ' + e.message; } });
console.log('a page opened before, pressing play now:', played);
const p2 = await b.newPage(); await p2.goto(site.base + '/p/release-20'); await p2.screenshot({ path: join(process.env.OUT, 'refused-release.png') });
console.log('fresh visit shows:', JSON.stringify((await p2.textContent('body')).slice(0, 120)));
await fetch(site.base + '/__refuse?on=0'); await b.close(); await site.stop(); process.exit(0);
