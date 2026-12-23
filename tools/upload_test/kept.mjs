/* Kept public answers do not outlive the code that made them. A site runs as version A (its build stamp), keeps its
   public answers, then is built again as version B on the same data, as an update does. The data version (ver) does
   not move, so before, B kept serving what A made for up to ten minutes. Here a setting is changed straight in the
   database, without moving ver, so an answer A made can be told from one B makes: B must make its own, once, and keep
   that. A site that is not built again (A restarted as A) keeps what it made, as before.
   node tools/upload_test/kept.mjs */
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startSite, root } from './site.mjs';

const dir = mkdtempSync(join(tmpdir(), 'mycel-kept-'));
let state = join(dir, 'state');
/* the code mark is put back as it was however the run ends; while it runs, no other test should start a site */
const markPath = join(root, 'code-mark.json'), markText = readFileSync(markPath, 'utf8');
let n = 0, bad = 0, site;
const check = (ok, what, more = '') => { n++; if (!ok) bad++; console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : more); };
const A = { built: '2026-12-01T10:00:00.000Z' }, B = { built: '2026-12-02T10:00:00.000Z' };
const PATHS = ['/api/site', '/'];   // the two that carry the artist's name on an empty site
/* what the visitor reads of the artist's name in each answer */
const nameIn = (path, text) => (/Name (One|Two|Three)/.exec(text) || ['(no name) in ' + text.slice(0, 80)])[0];
const get = async (base, path) => { const r = await fetch(base + path); return { status: r.status, text: await r.text() }; };
/* the artist's name changed under the site's feet, and the data version put back where it was (a trigger moves it with
   every change), so a kept answer is still fresh by ver alone */
const rename = name => { const v = ver(); site.sql(`INSERT INTO settings(k, v) VALUES('artist', '${name}') ON CONFLICT(k) DO UPDATE SET v=excluded.v; UPDATE ver SET v=${v} WHERE k='site'`); };
const ver = () => site.sql("SELECT v FROM ver WHERE k='site'")[0]?.v;
try {
  site = await startSite(dir, { state, stamp: A, fresh: true });
  rename('Name One');
  await site.api('POST', '/api/admin/settings', { artist: 'Name One' });   // moves ver once, so A makes fresh copies
  const v0 = ver();
  for (const p of PATHS) { await get(site.base, p); await get(site.base, p); }
  rename('Name Two');   // the database now says Two; what A kept says One
  for (const p of PATHS) check(nameIn(p, (await get(site.base, p)).text).includes('Name One'), `A serves what it kept for ${p}`, nameIn(p, (await get(site.base, p)).text));
  await site.stop();

  /* the same code started again: what it kept is still its answer (nothing changes for a site that did not update) */
  site = await startSite(dir, { state, stamp: A, fresh: true });
  check(ver() === v0, 'the data version did not move', `${v0} → ${ver()}`);
  for (const p of PATHS) { const t = nameIn(p, (await get(site.base, p)).text); check(t.includes('Name One'), `A again: still the kept answer for ${p}`, t); }
  await site.stop();

  /* the update: B on the same data */
  site = await startSite(dir, { state, stamp: B, fresh: true });
  check(ver() === v0, 'the update did not move the data version', `${v0} → ${ver()}`);
  for (const p of PATHS) { const r = await get(site.base, p), t = nameIn(p, r.text); check(r.status === 200 && t.includes('Name Two'), `B makes its own answer for ${p}, not A's`, `${r.status} ${t}`); }
  rename('Name Three');   // B keeps what it made: the next visit is its kept copy, as before
  for (const p of PATHS) { const t = nameIn(p, (await get(site.base, p)).text); check(t.includes('Name Two'), `B keeps its own answer for ${p}`, t); }
  await site.stop();

  /* and back to A (an update undone): A may find what it kept itself, made on the same data; B's copy never reaches it */
  site = await startSite(dir, { state, stamp: A, fresh: true });
  for (const p of PATHS) { const t = nameIn(p, (await get(site.base, p)).text); check(!t.includes('Name Two'), `A never serves B's answer for ${p}`, t); }
  await site.stop(); site = null;

  /* a site Cloudflare builds with a plain `wrangler deploy`: no stamp, so the version and the code mark name its kept
     copies. An update that keeps the version still changes the mark (here written by hand; tools/codemark.mjs writes it) */
  state = join(dir, 'state2');
  site = await startSite(dir, { state, fresh: true });
  rename('Name One');
  await site.api('POST', '/api/admin/settings', { artist: 'Name One' });
  for (const p of PATHS) { await get(site.base, p); await get(site.base, p); }
  rename('Name Two');
  await site.stop();
  site = await startSite(dir, { state, fresh: true });
  for (const p of PATHS) { const t = nameIn(p, (await get(site.base, p)).text); check(t.includes('Name One'), `without a stamp, the same code keeps its answer for ${p}`, t); }
  await site.stop(); site = null;
  writeFileSync(markPath, JSON.stringify({ ...JSON.parse(markText), mark: '0000000000000000' }));
  site = await startSite(dir, { state, fresh: true });
  for (const p of PATHS) { const r = await get(site.base, p), t = nameIn(p, r.text); check(r.status === 200 && t.includes('Name Two'), `without a stamp, new code with the same version makes its own answer for ${p}`, `${r.status} ${t}`); }
} catch (e) { bad++; console.log('  FAIL', e.stack || e); }
finally { if (site) await site.stop(); writeFileSync(markPath, markText); rmSync(dir, { recursive: true, force: true }); }
console.log(`\n${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
