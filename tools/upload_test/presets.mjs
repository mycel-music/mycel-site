/* Presets (the table look_presets, migration 24; Admin → Look): the owner's own, never a visitor's. On a fresh local
   site: the move from the settings they were kept in before, who may list and change them, twelve of each kind, each
   name once in any case, a name of 40 characters at most, a body cleaned before it is kept, rename, delete, and the rows
   each of these reads and writes (D1's own count, through tools/d1_reads).
   node tools/upload_test/presets.mjs */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startSite } from './site.mjs';
import { CFG } from '../d1_reads/run.mjs';

const dir = mkdtempSync(join(tmpdir(), 'mycel-presets-'));
let bad = 0, count = 0;
const check = (ok, name, note = '') => { count++; if (!ok) bad++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${note ? `  (${note})` : ''}`); return !!ok; };
let site = await startSite(dir, { config: CFG });
try {
  /* rows read and written since the last call: by the queries on look_presets, and by the whole request (with its sign-in check) */
  const rows = async () => { const l = await (await fetch(site.base + '/__rows')).json(), sum = (l, k) => l.reduce((a, x) => a + (x[k] || 0), 0), p = l.filter(x => /look_presets/.test(x.sql));
    return [sum(p, 'read'), sum(p, 'written'), sum(l, 'read')]; };
  const me = async (m, p, b) => { const r = await fetch(site.base + p, { method: m, headers: { 'X-Site': '1', cookie: 'site_s=' + site.session, 'content-type': 'application/json' }, body: b && JSON.stringify(b) }); return { status: r.status, ...await r.json() }; };
  const list = async () => (await me('GET', '/api/admin/presets')).presets;

  console.log('\nthe move from the settings (a site from before the table)');
  const themes = [{ name: 'Night shop', preset: 'moss' }, { name: 'Full look', preset: 'clay', accent: 'lagoon', more: { back: 'grain', dim: 20, type: 'editorial', order: 'bio,music', hidden: 'merch' } }, { name: 'night shop', preset: 'slate' }];
  const custom = { preset: 'original', accent: 'ember', mine: { light: { bg: '#101820' } } };
  site.sql(`DROP TABLE look_presets; UPDATE settings SET v='23' WHERE k='schema'; INSERT OR REPLACE INTO settings(k, v) VALUES ('look_themes', '${JSON.stringify(themes)}'), ('look_custom', '${JSON.stringify(custom)}')`);
  await site.stop(); site = await startSite(dir, { config: CFG, state: site.state });   // a new Worker runs migration 24, and only it (23, who wrote a note, ran before)
  let l = await list();
  check(l.map(p => `${p.name}:${p.more ? 'look' : 'palette'}`).join() === 'Night shop:palette,Full look:look,night shop 2:palette,My colours:palette'
    && l[1].more.look_type === 'editorial' && l[1].more.look_back === 'grain' && l[1].more.look_dim === '20' && l[1].accent === 'lagoon' && !('look_order' in l[1].more) && l[3].mine.light.bg === '#101820',
    'the saved themes and the last mix of one’s own move in, in their order; a name twice gets a number; the sections’ order is not part of a look', JSON.stringify(l.map(p => p.name)));
  check(site.sql("SELECT v FROM settings WHERE k='look_themes'")[0]?.v.includes('Night shop') && site.sql("SELECT v FROM settings WHERE k='schema'")[0].v === '24', 'the settings stay as they were');
  /* a site that had run 23 (who wrote a note) runs 24 once: 23's columns are there, and a new Worker moves nothing twice */
  const n1 = (await list()).length; await site.stop(); site = await startSite(dir, { config: CFG, state: site.state });
  check(site.sql('PRAGMA table_info(feedback)').some(c => c.name === 'who_kind') && (await list()).length === n1 && site.sql("SELECT v FROM settings WHERE k='schema'")[0].v === '24',
    'migration 24 runs once on a site at 23, beside 23\'s own columns');

  console.log('\nwho may');
  const anon = (m, p, b) => fetch(site.base + p, { method: m, headers: { 'X-Site': '1', 'content-type': 'application/json' }, body: b && JSON.stringify(b) }).then(r => r.status);
  const st = [await anon('GET', '/api/admin/presets'), await anon('POST', '/api/admin/presets', { kind: 'palette', name: 'x', body: {} }), await anon('POST', `/api/admin/presets/${l[0].id}`, { name: 'y' }), await anon('DELETE', `/api/admin/presets/${l[0].id}`)];
  const home = await (await fetch(site.base + '/')).text(), pub = JSON.stringify(await (await fetch(site.base + '/api/site')).json());
  await rows(); await fetch(site.base + '/'); await fetch(site.base + '/api/site'); const vrows = (await fetch(site.base + '/__rows').then(r => r.json())).filter(x => /look_presets/.test(x.sql || x.q || ''));
  check(st.every(x => x === 401) && (await list()).length === 4 && !/Night shop|My colours/.test(home + pub) && !vrows.length, 'a visitor can list, add, rename or delete none, and a visitor’s page reads none', st.join());

  console.log('\nthe rules');
  for (const p of await list()) await me('DELETE', `/api/admin/presets/${p.id}`);
  for (let i = 0; i < 12; i++) await me('POST', '/api/admin/presets', { kind: 'palette', name: 'P' + i, body: { preset: 'moss' } });
  const p13 = await me('POST', '/api/admin/presets', { kind: 'palette', name: 'P12', body: {} }), look1 = await me('POST', '/api/admin/presets', { kind: 'look', name: 'L0', body: { more: {} } });
  check(p13.status === 400 && /12 palettes already/.test(p13.error) && look1.status === 200 && look1.presets.length === 13, 'twelve palettes, then no more; a whole look still has room of its own', p13.error);
  for (let i = 1; i < 12; i++) await me('POST', '/api/admin/presets', { kind: 'look', name: 'L' + i, body: { more: {} } });
  const l13 = await me('POST', '/api/admin/presets', { kind: 'look', name: 'L12', body: { more: {} } });
  check(l13.status === 400 && /12 saved looks already/.test(l13.error) && (await list()).length === 24, 'twelve whole looks, then no more', l13.error);
  { const all = await list(); for (const p of [...all.slice(0, 4), ...all.slice(-2)]) await me('DELETE', `/api/admin/presets/${p.id}`); }   // four palettes and two looks make room
  const twice = await me('POST', '/api/admin/presets', { kind: 'look', name: 'p5', body: {} }), kinds = await me('POST', '/api/admin/presets', { kind: 'colour', name: 'Z', body: {} }), none = await me('POST', '/api/admin/presets', { kind: 'palette', name: ' <> ', body: {} });
  check(twice.status === 400 && /one with this name/.test(twice.error) && kinds.status === 400 && none.status === 400 && /name/.test(none.error), 'a name once in any case, across both kinds; a preset is a palette or a look; it needs a name', [twice.error, kinds.error, none.error].join(' | '));
  const junk = await me('POST', '/api/admin/presets', { kind: 'look', name: 'x'.repeat(60), body: { preset: 'nope', accent: 'nope', mine: { light: { bg: 'red', fg: '#ABCDEF' } }, more: { look_tex: 'plaid', look_tex_a: '999', look_blur: '8', look_back: 'picture', look_back_v: '12<>', evil: '<script>' } } });
  const j = junk.presets?.find(p => p.name.startsWith('xxx'));
  check(junk.status === 200 && j.name.length === 40 && j.preset === 'original' && j.accent === 'ember' && j.mine.light.fg === '#abcdef' && !j.mine.light.bg && j.more.look_tex === '' && j.more.look_tex_a === '35' && j.more.look_blur === '8' && j.more.look_back_v === '' && !('evil' in j.more)
    && site.sql(`SELECT body FROM look_presets WHERE id=${j.id}`)[0].body.length < 2000, 'a name of 40 characters at most; a body is cleaned before it is kept: what has no rule or breaks one is left out', JSON.stringify(j));
  const ren = await me('POST', `/api/admin/presets/${j.id}`, { name: 'Renamed' }), ren2 = await me('POST', `/api/admin/presets/${j.id}`, { name: 'L5' });
  check(ren.status === 200 && ren.presets.some(p => p.id === j.id && p.name === 'Renamed') && ren2.status === 400, 'a preset is renamed; not to a name that is taken');
  site.sql(`INSERT INTO look_presets(kind, name, body, created) VALUES ('look', 'Broken', 'not json', 1)`);
  check(!(await list()).some(p => p.name === 'Broken'), 'a body that cannot be read is passed over when the list is read');
  site.sql(`DELETE FROM look_presets WHERE name='Broken'`);

  console.log('\nwhat they cost, in rows (D1’s own count)');
  /* full: 24 presets, the most there can be */
  for (let i = 0; (await list()).length < 23; i++) await me('POST', '/api/admin/presets', { kind: (await list()).filter(p => !p.more).length < 12 ? 'palette' : 'look', name: 'Fill ' + i, body: {} });
  await rows(); const n0 = (await list()).length; const [lr, , lq] = await rows();
  const add = await me('POST', '/api/admin/presets', { kind: (await list()).filter(p => !p.more).length < 12 ? 'palette' : 'look', name: 'One more', body: { preset: 'clay' } }); await rows();
  const one = add.presets.find(p => p.name === 'One more'); await rows();
  await me('DELETE', `/api/admin/presets/${one.id}`); await rows();
  const add2 = await me('POST', '/api/admin/presets', { kind: one.more ? 'look' : 'palette', name: 'One more', body: { preset: 'clay' } }); const [ar, aw, aq] = await rows();
  const two = add2.presets.find(p => p.name === 'One more');
  await me('POST', `/api/admin/presets/${two.id}`, { name: 'One more, renamed' }); const [rr, rw, rq] = await rows();
  await me('DELETE', `/api/admin/presets/${two.id}`); const [dr, dw, dq] = await rows();
  console.log(`       ${n0 + 1} presets (24 is the most): list ${lr} read (the request ${lq}); save ${ar} read, ${aw} written (${aq}); rename ${rr} read, ${rw} written (${rq}); delete ${dr} read, ${dw} written (${dq})`);
  check(n0 === 23 && add.status === 200 && lr <= 24 && ar <= 50 && aw <= 4 && rr <= 26 && rw <= 4 && dr <= 26 && dw <= 4, 'with 24 presets, the most: listing reads at most 24 rows of the table; saving one reads at most 48 (the count of its kind and the list) and writes the row and its three indexes; renaming and deleting read the list again', `${lr} ${ar}/${aw} ${rr}/${rw} ${dr}/${dw}`);
} finally { await site.stop(); rmSync(dir, { recursive: true, force: true }); }
console.log(`\n${count - bad} of ${count} checks passed`);
process.exit(bad ? 1 : 0);
