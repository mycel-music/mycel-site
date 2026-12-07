/* The zip made in the visitor's browser (zipInPage() in app.js, zipList() in the worker), in WebKit, Chromium and Firefox:
     PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/zippage.mjs
   Starts an empty local site and puts tracks on it the way the laptop tool does (old tags and a picture inside, one MP3 only,
   one whose layout is not known yet). Then, per browser, a release zip (FLAC and MP3), a bought zip, and on a phone (WebKit as
   an iPhone) the "Save file" step: each zip passes Python's zipfile.testzip(), has the names and order of the site's own zip,
   each file equals its single download, cover.jpg is the release cover. Counting: a zip counts once (downloads, and an order's
   'zip:' count), its files not again; a pass for another release, a made-up one, or none counts as always. Too big for the
   device: the site's own zip. Needs wrangler, ffmpeg, python3 and playwright-core with its browsers. */
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { startSite, root } from './site.mjs';
import { tone } from './files.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const dir = mkdtempSync(join(tmpdir(), 'mycel-zippage-'));
let bad = 0, count = 0;
const check = (ok, name, note = '') => { count++; if (!ok) bad++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${note ? `  (${note})` : ''}`); return !!ok; };
const ff = (...a) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...a]); if (r.status) throw new Error(String(r.stderr)); };
const md5 = b => createHash('md5').update(b).digest('hex');
const unzip = p => JSON.parse(spawnSync('python3', ['-c', `import sys,zipfile,json,hashlib,base64
z=zipfile.ZipFile(sys.argv[1]); t=z.testzip()
print(json.dumps({"test": t or "good", "files": [[i.filename, base64.b64encode(z.read(i)).decode()] for i in z.infolist()]}))`, p], { encoding: 'utf8', maxBuffer: 2 ** 30 }).stdout);

/* ---------------------------------------------------------------- files and the site */
const cover = join(dir, 'cover.jpg'), old = join(dir, 'old.jpg'), base = join(dir, 'base.wav');
ff('-f', 'lavfi', '-i', 'testsrc=s=900x900:d=1', '-frames:v', '1', cover);
ff('-f', 'lavfi', '-i', 'mandelbrot=s=300x300', '-frames:v', '1', old);
tone(base, 6, 44100, 'pcm_s16le');
const site = await startSite(dir);
const sql = q => {
  const r = spawnSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--persist-to', site.state, '-c', 'wrangler.example.jsonc', '--json', '--command', q], { cwd: root, encoding: 'utf8' });
  if (r.status) throw new Error(r.stdout + r.stderr);
  return JSON.parse(r.stdout)[0].results;
};
const tool = async (method, path, body, ct) => {
  const r = await fetch(site.base + path, { method, headers: { authorization: 'Bearer ' + site.secrets.ADMIN_TOKEN, 'content-type': ct || 'application/json' }, body: Buffer.isBuffer(body) ? body : JSON.stringify(body) });
  if (!r.ok) throw new Error(path + ' ' + await r.text());
  return r.json();
};
const get = async path => { const r = await fetch(site.base + path); return { status: r.status, headers: r.headers, buf: Buffer.from(await r.arrayBuffer()) }; };
const json = async path => (await fetch(site.base + path)).json();

const TITLES = ['Ärger im Paradies', 'Second One', 'Third (MP3 only)', 'Fourth – Night Mix', 'Fifth'];
const ids = [];
for (const [i, title] of TITLES.entries()) {
  const id = 'zp' + i + 'track', w = join(dir, `t${i}.wav`), mp3 = join(dir, `t${i}.mp3`), flac = join(dir, `t${i}.flac`);
  ff('-i', base, '-af', `volume=${(0.9 - i * 0.1).toFixed(1)}`, w);
  const pic = ['-i', old, '-map', '0:a', '-map', '1:v', '-c:v', 'copy', '-disposition:v', 'attached_pic', '-metadata', 'title=Old Title', '-metadata', 'artist=Someone Else'];
  ff('-i', w, ...pic, '-c:a', 'libmp3lame', '-b:a', '320k', '-id3v2_version', '3', mp3);
  const m = readFileSync(mp3);
  await tool('PUT', `/api/tool/put?key=audio/${id}.mp3`, m, 'audio/mpeg');
  let flac_crc = 0;
  if (i !== 2) { ff('-i', w, ...pic, flac); const f = readFileSync(flac); flac_crc = crc32(f); await tool('PUT', `/api/tool/put?key=audio/${id}.flac`, f, 'audio/flac'); }
  await tool('POST', '/api/tool/track', { id, path: `zp/t${i}.wav`, fingerprint: 'zp' + i, title, artist: i === 3 ? 'Guest' : null, bpm: 120 + i, duration: 6, mp3_crc: crc32(m), flac_crc });
  ids.push(id);
}
sql(`UPDATE tracks SET flac_at=NULL, flac_acrc=NULL, flac_info=NULL, mp3_at=NULL, mp3_acrc=NULL WHERE id='${ids[4]}'`);   // like a file from before tags at download
for (const s of ['', '_s']) await fetch(`${site.base}/api/admin/img/zipcover01${s}.jpg`, { method: 'PUT', headers: { 'X-Site': '1', cookie: 'site_s=' + site.session, 'content-type': 'image/jpeg' }, body: readFileSync(cover) });
const newRel = async (title, tracks, extra = {}) => {
  const p = await site.api('POST', '/api/admin/playlist', { kind: 'release', title });
  await site.api('POST', `/api/admin/playlist/${p.id}`, { visibility: 'public', download: 'free', title, date: '2026-11-01', label: 'Zip Label', tracks, ...extra });
  return p;
};
const rel = await newRel('Zip Release', ids);
await site.api('POST', '/api/admin/cover', { kind: 'playlist', id: rel.id, name: 'zipcover01' });
const other = await newRel('Other Release', [ids[0]]);
sql(`UPDATE tracks SET sale=1`);
sql(`INSERT INTO orders(token, status, env, kind, playlist_id, title, tier, cents, currency, email, created, paid, expires) VALUES('zippageorder1', 'paid', 'sandbox', 'release', '${rel.id}', 'x', 'lossless', 100, 'EUR', 'buyer@example.com', 0, 0, 9e9)`);
const dls = () => sql(`SELECT COUNT(*) AS n FROM downloads WHERE playlist_id='${rel.id}'`)[0].n;
const dlsOther = () => sql(`SELECT COUNT(*) AS n FROM downloads WHERE playlist_id='${other.id}'`)[0].n;
const orderDl = () => JSON.parse(sql(`SELECT dl FROM orders WHERE token='zippageorder1'`)[0].dl || '{}');

/* what each zip should hold: the site's own zip gives names and order, the single downloads the bytes */
const siteZip = async path => { const r = await get(path), p = join(dir, 'site.zip'); writeFileSync(p, r.buf); return unzip(p); };
const want = {};
const zipPaths = { 'release FLAC': `/dl/zip?p=${rel.slug}&fmt=flac`, 'release MP3': `/dl/zip?p=${rel.slug}&fmt=mp3`, 'bought (FLAC + MP3)': '/dl/order/zippageorder1/zip?fmt=flac' };

function compare(label, zipFile, w) {
  const z = unzip(zipFile);
  check(z.test === 'good', `${label}: zipfile.testzip()`, z.test);
  const names = z.files.map(f => f[0]);
  check(JSON.stringify(names) === JSON.stringify(w.names), `${label}: names and order as the site's zip`, names.join(' | '));
  const diff = z.files.filter(([n, b]) => md5(Buffer.from(b, 'base64')) !== w.md5[n]).map(f => f[0]);
  check(!diff.length, `${label}: each file equals its single download (cover.jpg the release cover)`, diff.join('; '));
}

try {
  /* ---------------------------------------------------------------- the worker's list */
  console.log('the list');
  const before = dls(), l1 = await json(`/dl/zip?p=${rel.slug}&fmt=flac&list=1`);
  check(l1.files?.length === 5 && !l1.files.some(f => f.url) && l1.cover === '/media/c/zipcover01.jpg' && dls() === before, 'list=1: names, sizes and cover, no addresses, nothing counted', JSON.stringify(l1).slice(0, 200));
  const l2 = await json(`/dl/zip?p=${rel.slug}&fmt=flac&list=2`);
  check(l2.files.every(f => /z=\d+\./.test(f.url)) && dls() === before + 1, 'list=2: an address with a pass for each file, counted once');
  const z = new URL(l2.files[0].url, site.base).searchParams.get('z');
  await get(l2.files[0].url);
  check(dls() === before + 1, 'a file with its pass is not counted again');
  await get(`/dl/${ids[0]}?p=${rel.slug}&fmt=flac`);
  check(dls() === before + 2, 'a file without a pass counts as always');
  await get(`/dl/${ids[0]}?p=${rel.slug}&fmt=flac&z=9999999999.0123456789abcdef0123456789abcdef01234567`);
  check(dls() === before + 3, 'a made-up pass counts as always');
  const o0 = dlsOther(); await get(`/dl/${ids[0]}?p=${other.slug}&fmt=flac&z=${z}`);
  check(dlsOther() === o0 + 1, "another release's pass counts as always");
  const d0 = orderDl(), lo = await json('/dl/order/zippageorder1/zip?fmt=flac&list=2'), d1 = orderDl();
  check(lo.files.length === 10 && d1['zip:flac'] === (d0['zip:flac'] || 0) + 1, 'bought: list=2 counts the zip once (FLAC + MP3, 10 files)', JSON.stringify(d1));
  await get(lo.files[0].url);
  check(JSON.stringify(orderDl()) === JSON.stringify(d1), 'bought: a file with its pass is not counted again');
  const t0 = lo.files[0].url.split('/t/')[1].split('?')[0];
  await get(`/dl/order/zippageorder1/t/${t0}?fmt=flac&z=${z}`);
  check((orderDl()[`${t0}:flac`] || 0) === (d1[`${t0}:flac`] || 0) + 1, "bought: the release's pass does not work for the order");

  /* the expected zips: first download of every single file (that also finds the layout of the file from before) */
  for (const [label, path] of Object.entries(zipPaths)) {
    const list = await json(path.replace('?', '?list=2&').replace('&list=2&', '?list=2&'));
    const w = { names: [...list.files.map(f => f.name), 'cover.jpg'], md5: {} };
    for (const f of list.files) w.md5[f.name] = md5((await get(f.url)).buf);
    w.md5['cover.jpg'] = md5(readFileSync(cover));
    const s = await siteZip(path);
    check(JSON.stringify(s.files.map(f => f[0])) === JSON.stringify(w.names), `${label}: the list has the site zip's names and order`);
    want[label] = w;
  }

  /* ---------------------------------------------------------------- in the browsers */
  for (const engine of ['webkit', 'chromium', 'firefox']) {
    console.log(`\n${engine}`);
    const br = engine === 'chromium' ? await pw.chromium.launch({ channel: 'chromium' }) : await pw[engine].launch();
    const cx = await br.newContext({ acceptDownloads: true }), pg = await cx.newPage();
    const errors = []; pg.on('pageerror', e => errors.push(e.message));
    await pg.goto(site.base + '/legal'); await pg.waitForSelector('#app');
    const click = href => pg.evaluate(u => { const a = document.createElement('a'); a.href = u; document.body.append(a); a.click(); a.remove(); }, href);
    for (const [label, path] of Object.entries(zipPaths)) {
      const c0 = dls(), o1 = orderDl();
      const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 60000 }), click(path)]);
      const p = join(dir, `${engine}-${label.replace(/\W+/g, '-')}.zip`); await dl.saveAs(p);
      check(dl.suggestedFilename().endsWith('.zip') && dl.url().startsWith('blob:'), `${label}: made in the page, saved as "${dl.suggestedFilename()}"`, dl.url().slice(0, 40));
      compare(label, p, want[label]);
      if (label.startsWith('bought')) { const o2 = orderDl(); check(o2['zip:flac'] === o1['zip:flac'] + 1 && Object.keys(o2).length === Object.keys(o1).length, 'bought: counted once, its files not', JSON.stringify(o2)); }
      else check(dls() === c0 + 1, 'counted once, its files not', `${dls() - c0}`);
    }
    if (engine === 'chromium') {   // too big for this device: the site's own zip
      await pg.route(/\/dl\/zip\?.*list=1/, r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ file: 'x.zip', cover: null, files: [{ name: 'a.flac', size: 5e9 }] }) }));
      const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 60000 }), click(zipPaths['release MP3'])]);
      const p = join(dir, 'fallback.zip'); await dl.saveAs(p);
      check(!dl.url().startsWith('blob:') && /\/dl\/zip\?/.test(dl.url()), "too big for the device: the site's own zip", dl.url());
      check(unzip(p).test === 'good', "the site's zip: zipfile.testzip()");
      await pg.unroute(/\/dl\/zip\?.*list=1/);
    }
    check(!errors.length, 'no script errors', errors.join('; '));
    await br.close();
  }

  /* ---------------------------------------------------------------- an iPhone: the file waits for a tap */
  console.log('\nWebKit as an iPhone');
  {
    const br = await pw.webkit.launch(), cx = await br.newContext({ ...pw.devices['iPhone 13 Mini'], acceptDownloads: true }), pg = await cx.newPage();
    await pg.goto(site.base + '/legal'); await pg.waitForSelector('#app');
    await pg.evaluate(u => { const a = document.createElement('a'); a.href = u; document.body.append(a); a.click(); a.remove(); }, zipPaths['release FLAC']);
    const save = pg.locator('a.btn.solid', { hasText: 'Save file' });
    await save.waitFor({ timeout: 60000 });
    const [dl] = await Promise.all([pg.waitForEvent('download'), save.tap()]);
    const p = join(dir, 'iphone.zip'); await dl.saveAs(p);
    check(true, `"Zip ready" with a Save file button, saved as "${dl.suggestedFilename()}"`);
    compare('release FLAC on the iPhone', p, want['release FLAC']);
    await br.close();
  }
} catch (e) { bad++; console.log('  FAIL', e.stack); }
site.stop();
console.log(`\nRESULT: ${bad ? `${bad} of ${count} checks FAILED` : `all ${count} checks as expected`}`);
process.exit(bad ? 1 : 0);
