/* Keep my originals (A8): the uploaded WAV or AIFF, stored as it is, offered as a download with fresh tags at its end.
     PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/originals.mjs
   Starts an empty local site and uploads with the browser engine (Chromium): a WAV album kept with originals (24-bit, 32-bit
   float with old tags inside, an odd-sized file), an AIFF album, and a mixed release (one original, one compact). Then:
   - the database: format, size and CRC-32 of each original, where its part after the first 8 bytes starts, Storage's count;
   - each single download: byte for byte the upload apart from the size in bytes 4–7 and the tags after the end, tags read
     back by ffprobe, the same samples, range requests, HEAD; a file whose layout is not known goes out as stored;
   - the zips (the site's own, and in the page): WAV and AIFF zips whose files are the uploads apart from the tags, a mixed
     release, a bought lossless zip in WAV; every zip through Python's zipfile.testzip();
   - zip64: the site's zip code taken from worker/index.js and run with its 4 GB limit set to 0, read by Python and unzip;
   - per browser (WebKit, Chromium, Firefox): the release page offers WAV .zip / AIFF .zip only where every track has its
     original, the page's zip equals the site's, a single original comes straight from the site, the order page;
   - Admin → Storage: the switch is the site setting the popup starts from.
   Needs wrangler, ffmpeg, ffprobe, python3, unzip and playwright-core with its browsers. */
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { startSite, root } from './site.mjs';
import { tone, wav } from './files.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const dir = mkdtempSync(join(tmpdir(), 'mycel-originals-'));
let bad = 0, count = 0;
const check = (ok, name, note = '') => { count++; if (!ok) bad++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${note ? `  (${note})` : ''}`); return !!ok; };
const ff = (...a) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...a]); if (r.status) throw new Error(String(r.stderr)); };
const md5 = b => createHash('md5').update(b).digest('hex');
const probe = p => JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format_tags:stream=sample_fmt,sample_rate,channels,bits_per_raw_sample', '-of', 'json', p], { encoding: 'utf8' }).stdout || '{}');
const tagsOf = p => Object.fromEntries(Object.entries(probe(p).format?.tags || {}).map(([k, v]) => [k.toLowerCase(), v]));
const pcmMd5 = p => spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-i', p, '-map', '0:a', '-f', 'md5', '-'], { encoding: 'utf8' }).stdout.trim();
const unzip = p => JSON.parse(spawnSync('python3', ['-c', `import sys,zipfile,json,base64
z=zipfile.ZipFile(sys.argv[1]); t=z.testzip()
print(json.dumps({"test": t or "good", "files": [[i.filename, base64.b64encode(z.read(i)).decode()] for i in z.infolist()]}))`, p], { encoding: 'utf8', maxBuffer: 2 ** 30 }).stdout);
const save = (name, b) => { const p = join(dir, name); writeFileSync(p, b); return p; };

/* the download is the upload apart from the tags: the same bytes up to the upload's end, except the size in bytes 4–7, which
   counts the tags after it (as big-endian for AIFF), and the names of tag chunks the file came with, now "JUNK"; after the
   end only chunks: a pad byte, then LIST and/or id3 / ID3. renamed: how many old tag chunks must have been renamed */
const OLD = ['LIST', 'id3 ', 'ID3 ', 'NAME', 'AUTH', 'ANNO', '(c) '];
function sameApartFromTags(dl, up, aiff, renamed = 0) {
  if (dl.length <= up.length) return 'not longer than the upload';
  const fixed = Buffer.from(dl.subarray(0, up.length)); up.copy(fixed, 4, 4, 8);
  let n = 0;
  for (let o = fixed.indexOf('JUNK'); o >= 0; o = fixed.indexOf('JUNK', o + 4)) if (OLD.includes(up.toString('latin1', o, o + 4))) { up.copy(fixed, o, o, o + 4); n++; }
  if (!fixed.equals(up)) return 'other bytes inside the upload';
  if (n !== renamed) return `${n} old tag chunks renamed, not ${renamed}`;
  if ((aiff ? dl.readUInt32BE(4) : dl.readUInt32LE(4)) !== dl.length - 8) return 'size field ' + (aiff ? dl.readUInt32BE(4) : dl.readUInt32LE(4));
  let o = up.length + (up.length % 2);
  const ids = [];
  while (o + 8 <= dl.length) { const id = dl.toString('latin1', o, o + 4), n = aiff ? dl.readUInt32BE(o + 4) : dl.readUInt32LE(o + 4); ids.push(id); o += 8 + n + (n % 2); }
  if (o !== dl.length) return 'chunks after the end do not add up: ' + ids.join(',');
  const want = aiff ? ['ID3 '] : ['LIST', 'id3 '];
  return JSON.stringify(ids) === JSON.stringify(want) ? '' : 'chunks after the end: ' + ids.join(',');
}

/* ---------------------------------------------------------------- files and the site */
const cover = join(dir, 'cover.jpg');
ff('-f', 'lavfi', '-i', 'testsrc=s=800x800:d=1', '-frames:v', '1', cover);
const F = {
  w24: tone(join(dir, 'One.wav'), 7, 48000, 'pcm_s24le', '-fflags', '+bitexact'),
  // old tags inside: LIST/INFO before the audio (ffmpeg writes one into every WAV, with its own name), ID3 in the AIFF
  wf32: tone(join(dir, 'Two float.wav'), 6, 44100, 'pcm_f32le', '-metadata', 'title=Old Title', '-metadata', 'artist=Old Artist'),
  // 24-bit mono with an odd number of samples and no pad byte: the file ends on an odd byte
  wodd: wav(join(dir, 'Three odd.wav'), 24, 48000, 1, Array.from({ length: 48000 * 3 + 1 }, (_, i) => Math.round(3e6 * Math.sin(i / 40)))),
  a1: tone(join(dir, 'Four.aiff'), 6, 44100, 'pcm_s24be'),
  a2: tone(join(dir, 'Five.aiff'), 5, 48000, 'pcm_s16be', '-write_id3v2', '1', '-metadata', 'title=Old Aiff', '-metadata', 'artist=Old Artist'),
  mixO: tone(join(dir, 'Six kept.wav'), 5, 44100, 'pcm_s16le'),
  mixC: tone(join(dir, 'Seven compact.wav'), 4, 48000, 'pcm_s16le'),
};
const site = await startSite(dir);
const sql = q => {
  const r = spawnSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--persist-to', site.state, '-c', 'wrangler.example.jsonc', '--json', '--command', q], { cwd: root, encoding: 'utf8' });
  if (r.status) throw new Error(r.stdout + r.stderr);
  return JSON.parse(r.stdout)[0].results;
};
const get = async (path, headers = {}, method = 'GET') => { const r = await fetch(site.base + path, { headers, method }); return { status: r.status, headers: r.headers, buf: Buffer.from(await r.arrayBuffer()) }; };
const json = async path => (await fetch(site.base + path)).json();
const newRel = async (title, extra = {}) => {
  const p = await site.api('POST', '/api/admin/playlist', { kind: 'release', title });
  await site.api('POST', `/api/admin/playlist/${p.id}`, { visibility: 'public', download: 'free', title, date: '2026-11-01', label: 'Orig Label', ...extra });
  return p;
};
for (const s of ['', '_s']) await fetch(`${site.base}/api/admin/img/origcover01${s}.jpg`, { method: 'PUT', headers: { 'X-Site': '1', cookie: 'site_s=' + site.session, 'content-type': 'image/jpeg' }, body: readFileSync(cover) });
const relW = await newRel('Wave Album'), relA = await newRel('Aiff Album'), relM = await newRel('Mixed Single');
for (const r of [relW, relA, relM]) await site.api('POST', '/api/admin/cover', { kind: 'playlist', id: r.id, name: 'origcover01' });

let browser;
try {
  /* ---------------------------------------------------------------- upload with the browser engine */
  console.log('upload (Chromium, the engine)');
  browser = await pw.chromium.launch({ channel: 'chromium' });
  {
    const cx = await browser.newContext();
    await cx.addCookies([{ name: 'site_s', value: site.session, url: site.base, httpOnly: true, sameSite: 'Lax' }]);
    const pg = await cx.newPage();
    await pg.goto(site.base + '/legal');
    await pg.evaluate(async () => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.id = 'f'; document.body.append(i); window.up = await import('/static/upload.js'); });
    const one = async (path, opts) => {
      await pg.setInputFiles('#f', [path]);
      return pg.evaluate(async opts => {
        const q = new window.up.Queue(), j = q.add(document.getElementById('f').files[0], opts), seen = [];
        j.on = e => { if (e.type === 'progress') seen.push([e.read, e.sent, e.made, e.copy]); };
        await j.finished;
        const stored = Object.values(j.result?.files || {}).reduce((n, x) => n + x.size, 0), last = seen.at(-1) || [];
        return { state: j.state, error: j.error, id: j.result?.id, copies: [...new Set(seen.map(x => x[3]))], first: seen[0], last, stored };
      }, opts);
    };
    const plan = [['w24', relW, true], ['wf32', relW, true], ['wodd', relW, true], ['a1', relA, true], ['a2', relA, true], ['mixO', relM, true], ['mixC', relM, false]];
    for (const [k, rel, original] of plan) {
      const r = await one(F[k], { release: rel.slug, original, known: 'new', path: 'orig/' + F[k].split('/').pop() });
      F[k + 'Id'] = r.id;
      check(r.state === 'done', `${k}: uploaded${original ? ' with its original' : ' compact'}`, r.error || '');
      /* the progress counts the original from the start (Eric's 90-minute test sat at 99% while it went up) */
      const size = readFileSync(F[k]).length, [, sent, made, copy] = r.last;
      // (sent is not checked: a file under 10 MB goes up in one piece when it is finished, after the last message)
      check(r.copies.length === 1 && r.copies[0] === (original ? size : 0) && made + copy === r.stored,
        `${k}: progress counts ${original ? 'the original from the first message' : 'no original'}; made + original = what is stored`, JSON.stringify({ copies: r.copies, made, copy, sent, stored: r.stored }));
    }
    // the popup's size of a file: what is made, projected while it converts, plus the original
    const sz = await pg.evaluate(() => [upSize({}, { state: 'up', keep: true, c: 1, made: 300, copy: 1000 }), upSize({}, { state: 'conv', keep: true, c: .5, made: 150, copy: 1000 }), upSize({}, { state: 'up', keep: false, c: 1, made: 300, copy: 0 })]);
    check(sz.join() === '1300,1300,300', 'the popup counts the original in a file\'s size, while converting and after', sz.join());
    await cx.close();
  }
  const id = k => F[k + 'Id'], up = k => readFileSync(F[k]);
  await site.api('POST', `/api/admin/track/${id('w24')}`, { title: 'Ünïcode Opener', artist: 'Orig Artist' });
  for (const k of ['wf32', 'a2']) await site.api('POST', `/api/admin/track/${id(k)}`, { title: k + ' Fresh', artist: 'New Artist' });
  const RENAMED = { wf32: 1, mixO: 1, a2: 2 };   // the old tag chunks each file came with (ffmpeg's LIST with its name counts; its AIFF has ID3 twice)

  /* ---------------------------------------------------------------- what the site knows */
  console.log('\nthe database and Storage');
  const rows = Object.fromEntries(sql('SELECT id, orig_ext, orig_size, orig_crc, orig_at, orig_acrc, orig_old FROM tracks').map(r => [r.id, r]));
  for (const k of ['w24', 'wf32', 'wodd', 'a1', 'a2', 'mixO']) {
    const r = rows[id(k)], b = up(k), ext = k[0] === 'a' ? 'aiff' : 'wav';
    check(r && r.orig_ext === ext && r.orig_size === b.length && r.orig_crc >>> 0 === crc32(b) && r.orig_at === 8 && JSON.parse(r.orig_old || '[]').length === (RENAMED[k] || 0),
      `${k}: ${ext}, size, CRC-32, the part after byte 8 and ${RENAMED[k] || 0} old tag chunk(s) found at registration`, JSON.stringify(r));
  }
  check(!rows[id('mixC')].orig_ext && !rows[id('mixC')].orig_size, 'the compact upload has no original');
  const all = await site.api('GET', '/api/admin/all'), stored = sql('SELECT SUM(COALESCE(flac_size,0) + COALESCE(mp3_size,0) + COALESCE(orig_size,0)) AS n FROM tracks')[0].n;
  const origSum = ['w24', 'wf32', 'wodd', 'a1', 'a2', 'mixO'].reduce((n, k) => n + up(k).length, 0);
  check(all.storage_bytes === stored && sql('SELECT SUM(orig_size) AS n FROM tracks')[0].n === origSum, 'storage_bytes counts the originals', `${all.storage_bytes} = ${stored}`);
  const t24 = all.tracks.find(t => t.id === id('w24'));
  check(t24.orig === 'wav' && t24.orig_size === up('w24').length && t24.size === sql(`SELECT flac_size + mp3_size + orig_size AS n FROM tracks WHERE id='${id('w24')}'`)[0].n, "a track's size in Admin includes its original");
  const pub = await json(`/api/p/${relW.slug}`), pubM = await json(`/api/p/${relM.slug}`);
  check(pub.tracks.every(t => t.orig === 'wav') && pubM.tracks.map(t => t.orig || null).join() === 'wav,', 'the release says which tracks have an original', pubM.tracks.map(t => t.orig).join());

  /* ---------------------------------------------------------------- single downloads */
  console.log('\nsingle downloads');
  const dl = {};
  for (const [k, rel] of [['w24', relW], ['wf32', relW], ['wodd', relW], ['a1', relA], ['a2', relA], ['mixO', relM]]) {
    const ext = k[0] === 'a' ? 'aiff' : 'wav', r = await get(`/dl/${id(k)}?p=${rel.slug}&fmt=${ext}`), b = up(k);
    dl[k] = r.buf;
    const why = sameApartFromTags(r.buf, b, ext === 'aiff', RENAMED[k]), p = save(`dl-${k}.${ext}`, r.buf);
    check(r.status === 200 && r.headers.get('content-type') === (ext === 'wav' ? 'audio/wav' : 'audio/aiff') && /\.(wav|aiff)"/.test(r.headers.get('content-disposition')) && !why,
      `${k}: the upload byte for byte, apart from the size field, ${RENAMED[k] ? 'the old tag chunk renamed, ' : ''}and the tags after its end`, why || r.headers.get('content-disposition'));
    check(pcmMd5(p) === pcmMd5(F[k]), `${k}: the same samples (ffmpeg)`);
    const t = tagsOf(p), want = { title: { w24: 'Ünïcode Opener', wf32: 'wf32 Fresh', a2: 'a2 Fresh' }[k], album: rel === relW ? 'Wave Album' : rel === relA ? 'Aiff Album' : 'Mixed Single' };
    check((!want.title || t.title === want.title) && t.album === want.album && !/^Old/.test(t.title + t.artist) && !t.encoder && /^\d/.test(t.track || ''), `${k}: tags read back (ffprobe), only the fresh ones`, JSON.stringify(t).slice(0, 160));
  }
  // a cover inside, as an APIC frame in the id3 chunk
  check(dl.w24.includes(Buffer.from('APIC')) && dl.w24.includes(readFileSync(cover)), 'the cover is in the tags');
  check(dl.wodd.length % 2 === 0 && dl.wodd[up('wodd').length] === 0, 'the odd-sized file gets a pad byte before the tags');
  // range requests and HEAD, against the whole download: in the 8 new bytes, across into the stored file, inside it, across into the tags, inside them, from the end
  const whole = dl.w24, U = up('w24').length, path = `/dl/${id('w24')}?p=${relW.slug}&fmt=wav`;
  for (const [a, z] of [[0, 3], [2, 20], [100, 5000], [U - 10, U + 30], [U + 2, U + 40], [whole.length - 7, null], [0, null], [null, 50]]) {
    const r = await get(path, { range: `bytes=${a ?? ''}-${z ?? ''}` }), exp = a == null ? whole.subarray(whole.length - z) : whole.subarray(a, z == null ? undefined : z + 1);
    check(r.status === 206 && r.buf.equals(exp) && r.headers.get('content-range')?.endsWith('/' + whole.length), `range ${a ?? ''}-${z ?? ''}`, `${r.status} ${r.buf.length}`);
  }
  const past = await get(path, { range: `bytes=${whole.length}-` }), head = await get(path, {}, 'HEAD');
  check(past.status === 416 && head.status === 200 && +head.headers.get('content-length') === whole.length, 'past the end 416, HEAD with the length');
  const compact = await get(`/dl/${id('mixC')}?p=${relM.slug}&fmt=wav`);
  check(compact.buf.subarray(0, 4).toString() !== 'RIFF', 'a compact track asked for WAV gets no original (the page makes it from the FLAC)', compact.buf.subarray(0, 4).toString());

  /* ---------------------------------------------------------------- zips, the site's own */
  console.log("\nzips, the site's own");
  const want = {};
  const zips = { 'WAV album': `/dl/zip?p=${relW.slug}&fmt=wav`, 'AIFF album': `/dl/zip?p=${relA.slug}&fmt=aiff`, 'mixed, asked for WAV': `/dl/zip?p=${relM.slug}&fmt=wav`,
    'bought, WAV + MP3': '/dl/order/origorder01/zip?fmt=wav' };
  sql(`UPDATE tracks SET sale=1`);
  sql(`INSERT INTO orders(token, status, env, kind, playlist_id, title, tier, cents, currency, email, created, paid, expires) VALUES('origorder01', 'paid', 'sandbox', 'release', '${relW.id}', 'x', 'lossless', 100, 'EUR', 'buyer@example.com', 0, 0, 9e9)`);
  for (const [label, p] of Object.entries(zips)) {
    const list = await json(p.replace('?', '?list=2&'));
    const w = { names: [...list.files.map(f => f.name), 'cover.jpg'], md5: {}, sizes: list.files.map(f => f.size) };
    for (const f of list.files) w.md5[f.name] = md5((await get(f.url)).buf);
    w.md5['cover.jpg'] = md5(readFileSync(cover));
    want[label] = w;
    const z = unzip(save('site.zip', (await get(p)).buf));
    check(z.test === 'good', `${label}: testzip()`, z.test);
    check(JSON.stringify(z.files.map(f => f[0])) === JSON.stringify(w.names), `${label}: names`, z.files.map(f => f[0]).join(' | '));
    const diff = z.files.filter(([n, b]) => md5(Buffer.from(b, 'base64')) !== w.md5[n]).map(f => f[0]);
    check(!diff.length, `${label}: each file equals its single download`, diff.join('; '));
    if (label === 'WAV album') {
      const order = ['w24', 'wf32', 'wodd'];
      const off = z.files.filter(f => f[0].endsWith('.wav')).map(([n, b], i) => sameApartFromTags(Buffer.from(b, 'base64'), up(order[i]), false, RENAMED[order[i]]) && n).filter(Boolean);
      check(!off.length && z.files.length === 4, 'Done (A8): the WAV zip holds the uploads byte for byte, apart from the tags', off.join('; '));
      check(JSON.stringify(w.sizes) === JSON.stringify(order.map(k => up(k).length)), 'list sizes are the stored originals');
    }
    if (label === 'AIFF album') check(z.files.filter(f => f[0].endsWith('.aiff')).every(([, b], i) => !sameApartFromTags(Buffer.from(b, 'base64'), up(['a1', 'a2'][i]), true, RENAMED[['a1', 'a2'][i]])), 'the AIFF zip holds the uploads, apart from the tags');
    if (label === 'mixed, asked for WAV') check(/^01 .* - Six kept\.wav,02 .* - Seven compact\.flac,cover\.jpg$/.test(w.names.join()), 'mixed: the original where there is one, else the FLAC', w.names.join());
    if (label.startsWith('bought')) check(w.names.filter(n => n.startsWith('WAV/')).length === 3 && w.names.filter(n => n.startsWith('MP3/')).length === 3, 'bought: WAV/ and MP3/', w.names.join(' | '));
  }
  // a file whose layout could not be used goes out as stored, in the zip too
  sql(`UPDATE tracks SET orig_at=-1 WHERE id='${id('wf32')}'`);
  const asIs = await get(`/dl/${id('wf32')}?p=${relW.slug}&fmt=wav`), za = unzip(save('asis.zip', (await get(zips['WAV album'])).buf));
  check(asIs.buf.equals(up('wf32')) && za.test === 'good' && Buffer.from(za.files[1][1], 'base64').equals(up('wf32')), 'layout unknown (-1): the file exactly as uploaded, alone and in the zip');
  sql(`UPDATE tracks SET orig_at=NULL, orig_acrc=NULL, orig_old=NULL WHERE id='${id('wf32')}'`);
  const again = await get(`/dl/${id('wf32')}?p=${relW.slug}&fmt=wav`);
  check(again.buf.equals(dl.wf32) && sql(`SELECT orig_at FROM tracks WHERE id='${id('wf32')}'`)[0].orig_at === 8, 'layout not saved yet: found on the first download and saved');

  /* ---------------------------------------------------------------- zip64, the site's zip code with its limit at 0 */
  console.log('\nzip64');
  {
    const src = readFileSync(join(root, 'worker/index.js'), 'utf8');
    const fn = src.slice(src.indexOf('async function zipResponse('), src.indexOf('/* ---------------------------------------------------------------- shop'));
    check(fn.includes('total0 > 0xfffffffe'), 'the limit is 4 GB');
    const body = fn.replace('total0 > 0xfffffffe', 'total0 >= 0');
    const stored = { 'audio/a.flac': Buffer.from('fLaC-the-audio-part-' + 'x'.repeat(5000)), 'originals/b.wav': Buffer.alloc(70001, 7) };
    const c = { env: { BUCKET: { get: async (k, o) => ({ body: new Blob([stored[k].subarray(o?.range?.offset || 0, o?.range ? o.range.offset + o.range.length : undefined)]).stream() }) } }, ex: { waitUntil: p => { c.p = p; } } };
    class FixedLengthStream { constructor(n) { const t = new TransformStream(); this.readable = t.readable; this.writable = t.writable; this.n = n; } }
    const make = new Function('enc', 'cat', 'FixedLengthStream', 'disposition', 'coverCrcs', body + '; return zipResponse;');
    const cat = parts => Buffer.concat(parts.map(p => Buffer.from(p)));
    const zr = make(new TextEncoder(), cat, FixedLengthStream, n => n, async () => new Map());
    const head = Buffer.from('HEAD'), tail = [Buffer.from('tail-one'), Buffer.from('2')];
    const a = Buffer.concat([head, stored['audio/a.flac'].subarray(4)]);
    const so = stored['originals/b.wav'], b2 = Buffer.concat([Buffer.from('RIFF1234'), so.subarray(8, 100), Buffer.from('JUNK'), so.subarray(104), ...tail]);
    const entries = [{ name: 'Ä one.flac', key: 'audio/a.flac', segs: [head, { offset: 4, length: a.length - 4 }], size: a.length, crc: crc32(a) },
      { name: 'two.wav', key: 'originals/b.wav', segs: [Buffer.from('RIFF1234'), { offset: 8, length: 92 }, Buffer.from('JUNK'), { offset: 104, length: so.length - 104 }, ...tail], size: b2.length, crc: crc32(b2) }];
    const res = await zr(c, entries, null, 'x.zip', null), out = Buffer.from(await new Response(res.body).arrayBuffer()), p = save('z64.zip', out);
    const z = unzip(p), t = spawnSync('unzip', ['-t', p], { encoding: 'utf8' });
    check(z.test === 'good' && Buffer.from(z.files[0][1], 'base64').equals(a) && Buffer.from(z.files[1][1], 'base64').equals(b2) && z.files[0][0] === 'Ä one.flac', 'zip64: Python reads both files, names and bytes');
    check(t.status === 0 && /No errors/.test(t.stdout), 'zip64: unzip -t', t.stdout.trim().split('\n').pop());
    check(out.includes(Buffer.from([0x50, 0x4b, 0x06, 0x06])) && out.includes(Buffer.from([0x50, 0x4b, 0x06, 0x07])), 'zip64: end record and locator are there');
  }

  /* ---------------------------------------------------------------- in the browsers */
  for (const engine of ['webkit', 'chromium', 'firefox']) {
    console.log(`\n${engine}`);
    const br = engine === 'chromium' ? browser : await pw[engine].launch();
    const cx = await br.newContext({ acceptDownloads: true }), pg = await cx.newPage();
    const errors = []; pg.on('pageerror', e => errors.push(e.message));
    const btns = async () => pg.$$eval('.dl-panel a.btn', a => a.map(x => x.textContent));
    await pg.goto(site.base + '/p/' + relW.slug); await pg.waitForSelector('.dl-panel');
    check(JSON.stringify(await btns()) === '["WAV .zip","FLAC .zip","MP3 .zip"]', 'WAV album: WAV .zip first', (await btns()).join());
    const [z1] = await Promise.all([pg.waitForEvent('download', { timeout: 60000 }), pg.$eval('.dl-panel a.btn.solid', a => a.click())]);
    const zp = join(dir, `${engine}-wav.zip`); await z1.saveAs(zp);
    const z = unzip(zp), w = want['WAV album'];
    check(z1.url().startsWith('blob:') && z.test === 'good' && JSON.stringify(z.files.map(f => f[0])) === JSON.stringify(w.names) && z.files.every(([n, b]) => md5(Buffer.from(b, 'base64')) === w.md5[n]),
      'the WAV zip made in the page equals the site’s', z1.url().slice(0, 30));
    // one track as WAV: the original, straight from the site (not made in the page)
    await pg.evaluate(() => localStorage.setItem('site.fmt', JSON.stringify('wav'))).catch(() => {});
    const href = `/dl/${id('w24')}?p=${relW.slug}&fmt=wav`;
    const click = u => pg.evaluate(u => { const a = document.createElement('a'); a.href = u; document.body.append(a); a.click(); a.remove(); }, u);
    const [d1] = await Promise.all([pg.waitForEvent('download', { timeout: 30000 }), click(href)]);
    const dp = join(dir, `${engine}-one.wav`); await d1.saveAs(dp);
    check(!d1.url().startsWith('blob:') && readFileSync(dp).equals(dl.w24), 'a single original WAV comes straight from the site', d1.url().slice(0, 40));
    await pg.goto(site.base + '/p/' + relA.slug); await pg.waitForSelector('.dl-panel');
    check((await btns())[0] === 'AIFF .zip', 'AIFF album: AIFF .zip', (await btns()).join());
    await pg.goto(site.base + '/p/' + relM.slug); await pg.waitForSelector('.dl-panel');
    check(JSON.stringify(await btns()) === '["FLAC .zip","MP3 .zip"]', 'mixed release: no WAV .zip', (await btns()).join());
    // the compact track as WAV is made in the page; the kept one is the original
    const [d2] = await Promise.all([pg.waitForEvent('download', { timeout: 30000 }), click(`/dl/${id('mixC')}?p=${relM.slug}&fmt=wav`)]);
    check(d2.url().startsWith('blob:'), 'mixed: the compact track’s WAV is made in the page');
    await pg.goto(site.base + '/order/origorder01'); await pg.waitForSelector('.order');
    const zipText = async () => pg.$eval('.order a.btn.solid', a => [a.textContent, a.getAttribute('href')]);
    const setFmt = async f => { await pg.evaluate(f => localStorage.setItem('site.fmt', JSON.stringify(f)), f); await pg.reload(); await pg.waitForSelector('.order'); };
    await setFmt('wav');
    const [txt, zhref] = await zipText();
    check(/WAV \+ MP3/.test(txt) && zhref.endsWith('fmt=wav'), 'order page, WAV: the zip is WAV + MP3 + cover', txt);
    const [z2] = await Promise.all([pg.waitForEvent('download', { timeout: 60000 }), pg.$eval('.order a.btn.solid', a => a.click())]);
    const zp2 = join(dir, `${engine}-order.zip`); await z2.saveAs(zp2);
    const zo = unzip(zp2), wo = want['bought, WAV + MP3'];
    check(zo.test === 'good' && JSON.stringify(zo.files.map(f => f[0])) === JSON.stringify(wo.names) && zo.files.every(([n, b]) => md5(Buffer.from(b, 'base64')) === wo.md5[n]), 'the bought WAV zip made in the page equals the site’s');
    check(!errors.length, 'no page errors', errors.join('; '));
    await cx.close();
    if (br !== browser) await br.close();
  }

  /* ---------------------------------------------------------------- Admin → Storage: the switch */
  console.log('\nAdmin → Storage (Chromium)');
  {
    const cx = await browser.newContext();
    await cx.addCookies([{ name: 'site_s', value: site.session, url: site.base, httpOnly: true, sameSite: 'Lax' }]);
    const pg = await cx.newPage();
    const setting = () => sql("SELECT v FROM settings WHERE k='keep_originals'")[0]?.v || 'off';
    await pg.goto(site.base + '/admin/storage'); await pg.waitForSelector('input[name=st-keep]');
    const text = await pg.textContent('#app');
    check(/6 tracks have their original stored/.test(text) && !/Not counted yet: originals/.test(text), 'Storage counts the originals and says so', (/\d+ tracks? ha[sv]e? \w+ original stored[^.]*/.exec(text) || [''])[0]);
    check(await pg.isChecked('input[name=st-keep][value=on]') === (setting() === 'on'), 'the switch shows the setting', setting());
    await pg.click('label.up-opt:has(input[value=on])'); await pg.waitForTimeout(800);
    check(setting() === 'on', 'Keep my originals: saved as the site setting');
    const s = await json('/api/site');
    check(s.settings.keep_originals === undefined, 'the setting is not sent to visitors');
    await pg.goto(site.base + '/admin/storage'); await pg.waitForSelector('input[name=st-keep]');
    check(await pg.evaluate(() => S.site.settings.keep_originals) === 'on', 'the popup starts from it (S.site.settings for the owner)');
    await pg.click('label.up-opt:has(input[value=off])'); await pg.waitForTimeout(800);
    check(setting() === 'off', 'Compact: saved');
    await cx.close();
  }

  /* ---------------------------------------------------------------- the progress of a big file with its original
     Eric's 90-minute WAV sat at 99% while its original went up: the original was not in the size. Here a file of five parts:
     while the original goes up (all converted, read = 1), what is sent keeps rising past what was made, and the size the
     page works with (made + copy) is what ends up stored. Last, so the counts above stay as they are. */
  console.log('\nthe progress of a big file kept with its original');
  {
    const big = tone(join(dir, 'Eight long.wav'), 150, 48000, 'pcm_s24le'), relB = await newRel('Long Single');
    const cx = await browser.newContext();
    await cx.addCookies([{ name: 'site_s', value: site.session, url: site.base, httpOnly: true, sameSite: 'Lax' }]);
    const pg = await cx.newPage();
    await pg.goto(site.base + '/legal');
    await pg.evaluate(async () => { const i = document.createElement('input'); i.type = 'file'; i.id = 'f'; document.body.append(i); window.up = await import('/static/upload.js'); });
    await pg.setInputFiles('#f', [big]);
    const r = await pg.evaluate(async opts => {
      const q = new window.up.Queue(), j = q.add(document.getElementById('f').files[0], opts), seen = [];
      j.on = e => { if (e.type === 'progress') seen.push([e.read, e.sent, e.made, e.copy]); };
      await j.finished;
      return { state: j.state, seen, stored: Object.values(j.result?.files || {}).reduce((n, x) => n + x.size, 0) };
    }, { release: relB.slug, original: true, known: 'new', path: 'orig/Eight long.wav' });
    const size = readFileSync(big).length, after = r.seen.filter(x => x[0] === 1), top = Math.max(...after.map(x => x[1]));
    check(r.state === 'done' && size > 30e6, `a ${Math.round(size / 1e6)} MB WAV uploaded with its original`);
    check(r.seen.every(x => x[3] === size), 'every progress message counts the original');
    check(after.length >= 3 && top > after[0][2] && top >= r.stored - 10 * 1024 * 1024, 'after converting, what is sent keeps rising past what was made, up to the last part',
      `${after.length} messages after converting, sent up to ${top} of ${r.stored}; made ${after[0]?.[2]}`);
    check(after.at(-1)[2] + size === r.stored, 'made + original = what is stored');
    await cx.close();
  }
} catch (e) {
  bad++; console.log('FAIL', e.stack || e);
} finally {
  await browser?.close();
  site.stop();
}
console.log(`\n${count - bad} of ${count} checks passed${bad ? `, ${bad} failed` : ''}`);
process.exit(bad ? 1 : 0);
