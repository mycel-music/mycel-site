/* Alerts for notes on a track: one per person and release in half an hour (apiFeedback() in the worker). A person is a
   name or an email; visitors who give neither (a private link without a name) are told apart by visitorKey().
   A local site, no browser: notes are sent as three visitors, and the marks the site keeps for the half hour are read back.
   It does not check that an email or a push is really sent; no test sends those.
     node tools/upload_test/alerts.mjs */
import { mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startSite, root } from './site.mjs';

const dir = mkdtempSync(join(tmpdir(), 'mycel-alerts-'));
let n = 0, bad = 0;
const check = (ok, what, more = '') => { n++; if (!ok) bad++; console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : more); };
const site = await startSite(dir);
const sql = q => { const r = spawnSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--json', '--persist-to', site.state, '-c', 'wrangler.example.jsonc', '--command', q], { cwd: root, encoding: 'utf8' });
  if (r.status) throw new Error(r.stderr || r.stdout); return JSON.parse(r.stdout)[0].results; };
try {
  sql(`INSERT INTO playlists(id,slug,title,kind,visibility,download,links,created,updated) VALUES ('rel','rel','Night Garden','release','private','off','[]',1,1),('two','two','Glass Hours','release','private','off','[]',1,1);
    INSERT INTO tracks(id,title,links,duration,lossless,flac_size,mp3_size,created,updated) VALUES ('t1','One','[]',200,1,9,9,1,1),('t2','Two','[]',200,1,9,9,1,1);
    INSERT INTO playlist_tracks(playlist_id,track_id,pos) VALUES ('rel','t1',1),('rel','t2',2),('two','t1',1);`);
  const link = async (playlist, label = '') => (await site.api('POST', '/api/admin/share', { playlist, label })).token;
  const plain = await link('rel'), named = await link('rel', 'Lena'), other = await link('two');
  const note = async (slug, k, ip, body) => { const r = await fetch(`${site.front}/api/feedback?k=${k}&d=${ip.replace(/\D/g, '')}`, { method: 'POST', headers: { 'X-Site': '1', 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify({ slug, at: 12, text: 'Nice bass here', ...body }) }); return { http: r.status, ...(await r.json().catch(() => ({}))) }; };
  const marks = () => sql("SELECT k, COUNT(*) AS n FROM throttle WHERE k LIKE 'note|%' GROUP BY k ORDER BY k");
  const wait = () => new Promise(r => setTimeout(r, 400));

  const a1 = await note('rel', plain, '203.0.113.5', { track: 't1' }); await wait();
  let m = marks();
  check(a1.http === 200 && a1.id && m.length === 1 && m[0].n === 1 && m[0].k.startsWith('note|rel|') && !m[0].k.includes('203.0.113'), 'a note from someone without a name is stored, and marked by a key that does not show the address', JSON.stringify([a1, m]));
  await note('rel', plain, '203.0.113.5', { track: 't2' }); await wait();
  m = marks();
  check(m.length === 1 && m[0].n === 2, 'the same visitor on another track of the release: the same person', JSON.stringify(m));
  await note('rel', plain, '198.51.100.7', { track: 't1' }); await wait();
  m = marks();
  check(m.length === 2, 'another visitor without a name is another person, so their first note alerts', JSON.stringify(m));
  await note('two', other, '203.0.113.5', { track: 't1' }); await wait();
  m = marks();
  check(m.length === 3 && m.some(x => x.k.startsWith('note|two|')), 'the first visitor on another release counts anew', JSON.stringify(m));
  await note('rel', named, '192.0.2.9', { track: 't1' }); await note('rel', plain, '192.0.2.10', { track: 't1', name: 'Sam' }); await wait();
  const rows = sql("SELECT name FROM feedback ORDER BY id");
  check(marks().length === 3 && rows.map(r => r.name).join() === ',,,,Lena,Sam', 'someone with a name (from the link, or typed) is known by it, as before', JSON.stringify(rows));
} finally { site.stop(); rmSync(dir, { recursive: true, force: true }); }
console.log(`\n${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
