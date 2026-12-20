/* Rows read: every artist's site runs on Cloudflare's free plan, 5,000,000 rows read and 100,000 written a day, and
   past that the database refuses until 00:00 UTC. On a busy local site (tools/d1_reads/seed.sql: 300 tracks, 40
   releases, 100,000 plays, 20,000 downloads, 5,000 orders, 5,000 subscribers, 500 superfans, 59 settings) every kind
   of request is held to a budget of rows read, summed from D1's own meta.rows_read. A request over its budget fails
   the check, and the table shows what each one read and wrote. tools/d1_reads/measure.mjs prints the same table.
   PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/rows.mjs */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { busySite, measure, loadPw } from '../d1_reads/run.mjs';

/* kind: budget in rows read, and what it is */
export const BUDGETS = {
  page: [150, "a visitor's whole page load (the page, its data, its pictures' requests)"],
  'page-cold': [3000, 'the same, the first time after a change in the admin'],
  count: [20, 'a play starting or reported, a scan'],
  form: [150, 'a checkout step, a sign-up, an order page, a paid download'],
  admin: [5000, 'one admin request'],
  'admin-page': [6000, 'a whole admin page load'],
  'admin-day': [6000, 'an admin list counted once a day, at its first look'],
  stats: [2000, 'the statistics (and the stats connector) after the first look of a day'],
  'release-plays': [10000, "one release's plays for its chart: every play, so it grows with them"],
  'stats-day': [10000, 'the statistics at the first look of a day'],
  once: [Infinity, 'once per site: the first request after an update, the first statistics ever'],
  backup: [Infinity, 'the backup, which is everything, on request'],
};
const dir = mkdtempSync(join(tmpdir(), 'mycel-rows-'));
let busy, n = 0, bad = 0;
const check = (ok, what, more = '') => { n++; if (!ok) bad++; console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : more); };
try {
  busy = await busySite(dir);
  console.log('busy site:', Object.entries(busy.sizes).map(([k, v]) => `${v} ${k}`).join(', '), '\n');
  console.log('     read  written  budget  request');
  const steps = await measure(busy, loadPw(), st => {
    const b = BUDGETS[st.kind][0];
    console.log(String(st.rows).padStart(9), String(st.written).padStart(8), String(b === Infinity ? '—' : b).padStart(7), ' ', st.name, st.rows > b ? '  ← OVER' : '');
  });
  console.log('');
  for (const st of steps) {
    const b = BUDGETS[st.kind][0];
    check(st.rows <= b, `${st.name}: ${st.rows} rows read${b === Infinity ? '' : ` (budget ${b})`}`,
      '\n' + st.log.filter(x => x.read > 50).sort((a, b) => b.read - a.read).slice(0, 5).map(x => `        ${x.read} read, ${x.rows} returned: ${x.sql.slice(0, 160)}`).join('\n'));
  }
  const a = steps.filter(s => s.kind === 'page'), visit = Math.max(...a.map(s => s.rows)) + 3 * steps.find(s => s.name === 'play report, later').rows;
  console.log(`\n  a visit (the heaviest page and a play) reads ${visit} rows: ${Math.floor(5e6 / visit).toLocaleString('en')} visits a day fit in 5,000,000`);
} catch (e) { bad++; console.error(e); if (busy) console.log(busy.site.log().split('\n').filter(l => !l.includes('[wrangler:info]')).slice(-15).join('\n')); }
finally { if (busy) await busy.stop(); rmSync(dir, { recursive: true, force: true }); }
console.log(`\n${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
