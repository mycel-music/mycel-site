/* The upload engine's own test, in Chromium, Firefox and WebKit. Run it before every change to static/upload*.js.
     PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/run.mjs [engine]
   Starts an empty local site, uploads the same files with tools/mycel.py and in each browser, and compares what is
   stored. Then it breaks the connection in several ways. Needs wrangler, ffmpeg, python3, and playwright-core with its
   browsers; downloads nothing. LONG=<folder> adds the audio files in that folder. */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, utimesSync, readdirSync, openAsBlob, copyFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { crc32 } from 'node:zlib';
import { startSite, root } from './site.mjs';
import { makeFiles, tone, wav } from './files.mjs';
import * as P from '../../public/static/upload-pcm.js';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const only = process.argv[2], engines = ['chromium', 'firefox', 'webkit'].filter(e => !only || e === only);
const PART = 10 * 1024 * 1024;
const dir = mkdtempSync(join(tmpdir(), 'mycel-upload-'));
let bad = 0, count = 0;
const check = (ok, name, note = '') => { count++; if (!ok) bad++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${note ? `  (${note})` : ''}`); return ok; };
const sh = (cmd, ...args) => { const r = spawnSync(cmd, args, { maxBuffer: 2 ** 31 - 1 }); if (r.status) throw new Error(`${cmd}: ${r.stderr}`); return r.stdout; };
const ff = (...args) => sh('ffmpeg', '-v', 'error', '-nostdin', '-y', ...args);
const md5 = b => createHash('md5').update(b).digest('hex');
const probe = p => JSON.parse(sh('ffprobe', '-v', 'error', '-show_streams', '-of', 'json', p)).streams[0];

/* ---------------------------------------------------------------- files */
const short = join(dir, 'short'), music = join(dir, 'Test Music'), sub = join(music, 'Für Später');
mkdirSync(short); mkdirSync(sub, { recursive: true });
const shorts = makeFiles(short).filter(p => !/odd48-([1-9]|10)\.wav/.test(p));
for (const n of ['s16.wav', 's24.wav', 'edge16.wav', 'edge24.wav']) { const to = join(short, n.replace('.wav', '.flac')); ff('-i', join(short, n), to); shorts.push(to); }
ff('-f', 'lavfi', '-i', 'testsrc=s=900x900:d=1', '-frames:v', '1', join(dir, 'cover.jpg'));
const tags = ['-metadata', 'title=A Tagged Title', '-metadata', 'artist=Someone Else', '-metadata', 'genre=Techno', '-metadata', 'date=2025-03-04'];
const full = [...tags, '-metadata', 'TBPM=160', '-metadata', 'TKEY=Am', '-metadata', 'TSRC=DEA000000001'];
const pic = ['-i', join(dir, 'cover.jpg'), '-map', '0:a', '-map', '1:v', '-c:v', 'copy', '-disposition:v', 'attached_pic'];
tone(join(music, 'plain_name  with_spaces.wav'), 50, 44100, 'pcm_s16le');
tone(join(sub, 'Größe 24 bit.wav'), 50.01, 48000, 'pcm_s24le', ...tags);
tone(join(sub, 'float.wav'), 47, 48000, 'pcm_f32le');
tone(join(sub, 'deep.aif'), 46.3, 44100, 'pcm_s24be', ...tags);
tone(join(sub, 'id3.aiff'), 46, 44100, 'pcm_s16be', '-write_id3v2', '1', ...full);
tone(join(dir, 'x.wav'), 49, 44100, 'pcm_s16le');
ff('-i', join(dir, 'x.wav'), ...pic, ...tags, '-metadata', 'BPM=160', '-metadata', 'INITIALKEY=Am', '-metadata', 'ISRC=DEA000000001', join(sub, 'tagged.flac'));
ff('-i', join(dir, 'x.wav'), ...pic, ...full, '-metadata', 'REMIXER=A Remixer', '-c:a', 'libmp3lame', '-b:a', '320k', '-id3v2_version', '3', join(sub, 'tagged v3.mp3'));
ff('-i', join(dir, 'x.wav'), ...full, '-c:a', 'libmp3lame', '-q:a', '2', '-id3v2_version', '4', join(sub, 'vbr v4.mp3'));
ff('-i', join(dir, 'x.wav'), '-c:a', 'libmp3lame', '-b:a', '192k', '-write_xing', '0', '-id3v2_version', '0', '-write_id3v1', '1', '-metadata', 'title=Old Tag', join(sub, 'no info frame.mp3'));
const big = tone(join(music, 'big.wav'), 300, 48000, 'pcm_s24le');   // both files need several parts
const rows = [...readdirSync(music), ...readdirSync(sub).map(n => 'Für Später/' + n)].filter(n => /\.\w+$/.test(n)).map(n => join(music, n));
for (const p of rows) utimesSync(p, Date.now() / 1000 - 600, Date.now() / 1000 - 600);
const long = process.env.LONG ? readdirSync(process.env.LONG).filter(n => /\.(wav|aiff?)$/.test(n)).map(n => join(resolve(process.env.LONG), n)) : [];

/* what must be refused, and how */
const broken = join(dir, 'broken');
mkdirSync(broken);
const b = n => join(broken, n);
writeFileSync(b('empty.wav'), '');
writeFileSync(b('text.wav'), 'this is not audio '.repeat(1000));
writeFileSync(b('header only.wav'), readFileSync(join(short, 's16.wav')).subarray(0, 30));
wav(b('six channels.wav'), 16, 48000, 6, Array(6000).fill(1));
ff('-i', join(short, 's16.wav'), '-c:a', 'pcm_u8', b('eight bits.wav'));
ff('-i', join(short, 's16.wav'), '-c:a', 'adpcm_ms', b('compressed.wav'));
ff('-i', join(short, 's16.wav'), '-c:a', 'aac', b('other.m4a'));
{ const f = readFileSync(join(short, 's16.flac')); f[f.length >> 1] ^= 255; writeFileSync(b('damaged.flac'), f); }
writeFileSync(b('cut.flac'), readFileSync(join(short, 's16.flac')).subarray(0, 300000));
const says = { 'empty.wav': /empty/, 'text.wav': /isn’t a file/, 'header only.wav': /damaged/, 'six channels.wav': /6 channels/, 'eight bits.wav': /8-bit/, 'compressed.wav': /compressed/, 'other.m4a': /M4A/, 'damaged.flac': /damaged/, 'cut.flac': /damaged/ };

/* ---------------------------------------------------------------- checks of one stored track */
async function checkFiles(site, src, r, row) {
  const wrong = [], flac = join(dir, 'got.flac'), mp3 = join(dir, 'got.mp3'), isMp3 = src.endsWith('.mp3');
  const get = (ext, to) => { if (!site.object(`audio/${r.id}.${ext}`, to)) { wrong.push(`${ext} is missing`); return null; } return readFileSync(to); };
  const m = get('mp3', mp3);
  if (m && (m.length !== row.mp3_size || crc32(m) !== row.mp3_crc)) wrong.push('MP3 size or checksum in the row is wrong');
  if (!isMp3) {
    const f = get('flac', flac);
    if (f) {
      if (f.length !== row.flac_size || crc32(f) !== row.flac_crc) wrong.push('FLAC size or checksum in the row is wrong');
      if (src.endsWith('.flac')) { if (md5(f) !== md5(readFileSync(src))) wrong.push('FLAC is not the file that was chosen'); }
      else {
        const file = await openAsBlob(src), o = await P.openPcm(file), h = createHash('md5'), w = o.outBits / 8;
        for await (const { pcm } of P.readPcm(file, o)) {
          const x = Buffer.allocUnsafe(pcm.length * w);
          for (let i = 0; i < pcm.length; i++) x.writeIntLE(pcm[i], i * w, w);
          h.update(x);
        }
        const want = h.digest('hex');
        if (md5(sh('ffmpeg', '-v', 'error', '-i', flac, '-f', w === 2 ? 's16le' : 's24le', 'pipe:1')) !== want) wrong.push('FLAC samples differ');
        if (f.subarray(26, 42).toString('hex') !== want) wrong.push('MD5 in the FLAC header is wrong');
        if (Math.abs(probe(flac).duration - o.frames / o.rate) > 0.0001) wrong.push('FLAC length differs');
      }
    }
    if (m) {   // our own MP3: its length without padding, and its Info frame
      const i = probe(mp3), source = probe(src), secs = source.duration_ts ? source.duration_ts / source.sample_rate : +source.duration;
      const n = sh('ffmpeg', '-v', 'error', '-i', mp3, '-f', 's16le', 'pipe:1').length / 2 / i.channels / i.sample_rate;
      if (Math.abs(n - secs) > 0.0001) wrong.push(`MP3 length is off by ${((n - secs) * 1000).toFixed(2)} ms`);
      const fr = P.mp3Frame(m, 0), at = 4 + (fr.channels === 1 ? 17 : 32);
      if (m.toString('latin1', at, at + 4) !== 'Info' || m.readUInt16BE(at + 152) !== P.crc16(m.subarray(fr.size)) || m.readUInt16BE(at + 154) !== P.crc16(m.subarray(0, at + 154)) || m.readUInt32BE(at + 148) !== m.length) wrong.push('Info frame is wrong');
    }
  } else if (m && md5(m) !== md5(readFileSync(src))) wrong.push('MP3 is not the file that was chosen');
  return { wrong, hash: [row.flac_crc, row.mp3_crc, row.peaks].join() };
}

/* the two files' sizes and checksums can't match: mycel.py uses another encoder and writes tags into them */
const OWN = new Set(['id', 'created', 'updated', 'audio_at', 'cover', 'flac_size', 'flac_crc', 'mp3_size', 'mp3_crc', 'mp3_at', 'mp3_acrc', 'flac_at', 'flac_acrc', 'flac_info']);   // the last five: where the audio starts (A5), so they differ too
function compare(tool, mine) {
  const diff = Object.keys(tool).filter(k => !OWN.has(k) && k !== 'peaks' && tool[k] !== mine[k]).map(k => `${k}: ${JSON.stringify(tool[k])} (mycel.py), ${JSON.stringify(mine[k])} (browser)`);
  if (!tool.cover !== !mine.cover) diff.push('only one has a cover');
  const a = JSON.parse(tool.peaks), c = JSON.parse(mine.peaks), off = a.map((v, i) => Math.abs(v - (c[i] ?? 999)));
  if (a.length !== c.length) diff.push(`peaks: ${a.length} (mycel.py), ${c.length} (browser)`);
  return { diff, worst: Math.max(0, ...off), n: off.filter(Boolean).length };
}

/* ---------------------------------------------------------------- a stranger's page
   Served from localhost (another port: the same "site" for a browser, so the login cookie is sent) and from 127.0.0.1
   (a different site). Both try to use the owner's session. */
const evil = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<!doctype html><title>x</title>'); });
await new Promise(ok => evil.listen(8799, ok));
async function strangers(ctx, site, table) {
  for (const host of ['localhost', '127.0.0.1']) {
    const page = await ctx.newPage(), before = (await table()).tracks.length;
    await page.goto(`http://${host}:8799/`);
    site.proxy.seen.length = 0;
    const read = await page.evaluate(async base => {
      const key = 'audio/stranger1.mp3', got = [];
      const go = async (path, o) => { try { const r = await fetch(base + '/api/admin/upload/' + path, { credentials: 'include', ...o }); if (r.type !== 'opaque') got.push(path); } catch {} };
      for (const h of [{}, { 'X-Site': '1' }]) {
        await go('known', { headers: h });
        await go('put?key=' + key, { method: 'PUT', body: 'x', headers: h });
        await go('mpu/create?key=' + key, { method: 'POST', body: '{}', headers: h });
        await go('track', { method: 'POST', body: '{"id":"stranger1"}', headers: h });
      }
      await go('known', { mode: 'no-cors' });
      await go('mpu/create?key=' + key, { method: 'POST', body: '{}', mode: 'no-cors' });
      await go('track', { method: 'POST', body: '{"id":"stranger1"}', mode: 'no-cors' });
      return got;
    }, site.front);
    await page.evaluate(base => {   // a plain form, as a top-level request
      const f = document.createElement('form');
      f.method = 'post'; f.action = base + '/api/admin/upload/mpu/create?key=audio/stranger1.mp3';
      document.body.append(f); f.submit();
    }, site.front);
    await page.waitForTimeout(500);
    const real = site.proxy.seen.filter(e => e.method !== 'OPTIONS'), ok = real.filter(e => e.status < 400);
    check(real.length > 0 && !read.length && !ok.length && !site.object('audio/stranger1.mp3', join(dir, 'none')) && (await table()).tracks.length === before,
      `a page on ${host} can't use the owner's session`, `${site.proxy.seen.length} requests arrived (${site.proxy.seen.length - real.length} only asked first), answers ${[...new Set(site.proxy.seen.map(e => e.status))].join(', ')}; ${read.length} readable`);
    await page.close();
  }
}

/* ---------------------------------------------------------------- the test */
const same = {};
let site;
try {
  site = await startSite(dir);
  const { proxy } = site;
  const table = async () => (await site.api('GET', '/api/admin/backup')).tables;

  console.log('tools/mycel.py sync');
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ site: site.base, token: site.secrets.ADMIN_TOKEN, folders: [music] }));
  const sync = spawnSync('python3', [join(root, 'tools', 'mycel.py'), 'sync'], { env: { ...process.env, MYCEL_CONFIG: join(dir, 'config.json') }, encoding: 'utf8' });
  const byTool = Object.fromEntries((await table()).tracks.map(t => [t.path, t]));
  check(sync.status === 0 && Object.keys(byTool).length === rows.length, `${rows.length} files synced`, sync.status ? sync.stderr.slice(-300) : `${Object.keys(byTool).length} rows`);

  for (const engine of engines) {
    const browser = await pw[engine].launch(engine === 'chromium' ? { channel: 'chromium' } : {});
    console.log(`\n${engine} ${browser.version()}`);
    const ctx = await browser.newContext(), strange = new Set();
    await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.front, httpOnly: true, sameSite: 'Lax' }]);
    const page = await ctx.newPage();
    page.on('request', r => { if (!/^(blob:|data:)/.test(r.url()) && new URL(r.url()).origin !== site.front) strange.add(r.url()); });
    const load = async () => {
      await page.goto(site.front + '/legal');
      await page.evaluate(async () => {
        const i = document.createElement('input');
        i.type = 'file'; i.multiple = true; i.id = 'test-files';
        document.body.append(i);
        window.up = await import('/static/upload.js');
      });
    };
    /* uploads files one after another or together, and returns what each job says */
    const upload = async (paths, opts = {}, queue = {}) => {
      await page.setInputFiles('#test-files', paths);
      return page.evaluate(async ([names, opts, queue]) => {
        const q = new window.up.Queue(queue), files = [...document.getElementById('test-files').files];
        window.queue = q;
        window.jobs = files.map((f, i) => {
          const j = q.add(f, { ...opts, path: names[i] || f.name });
          j.log = [];
          j.on = e => { if (e.type === 'progress') { j.last = { read: e.read, sent: e.sent, made: e.made, peaks: e.peaks?.length, of: e.of }; } else j.log.push(e.type === 'state' ? e.state : e.type); };
          return j;
        });
        await Promise.all(window.jobs.map(j => j.finished));
        return window.jobs.map(j => ({ state: j.state, error: j.error, log: j.log, last: j.last, fingerprint: j.fingerprint, id: j.result?.id, buffers: j.result?.buffers, kept: j.result?.kept, clipped: j.result?.clipped, updated: j.result?.updated }));
      }, [opts.names || [], { ...opts, names: undefined }, queue]);
    };
    const rowOf = async id => (await table()).tracks.find(t => t.id === id);

    await load();
    const test = await page.evaluate(() => window.up.selfTest());
    check(test.ok && !test.own, 'self-test', test.ok ? '' : JSON.stringify(test));

    /* People may replace LAME. `other` is the shipped file plus an empty-named section: another file, the same encoder.
       The expected bytes are changed on the way to the browser, so its MP3 counts as different. */
    const shipped = readFileSync(join(root, 'public/static/vendor/mp3.wasm')), other = Buffer.concat([shipped, Buffer.from([0, 1, 0])]);
    const engineCode = readFileSync(join(root, 'public/static/upload-worker.js'), 'utf8');
    const edit = (code, from, to) => { if (code.split(from).length !== 2) throw new Error(`not found once in upload-worker.js: ${from}`); return code.replace(from, to); };
    const otherBytes = edit(engineCode, 'mp3: 3156227513', 'mp3: 1');
    const silent = edit(otherBytes, 'encode: ch => out(enc.encode(ch))', 'encode: ch => out(enc.encode(ch.map(c => new Float32Array(c.length))))');
    const late = edit(otherBytes, 'encode: ch => out(enc.encode(ch))', 'encode: ch => out(enc.encode(ch.map(c => { const x = new Float32Array(c.length); x.set(c.subarray(0, -300), 300); return x; })))');
    for (const [name, code, wasm, ok, own] of [
      ['another mp3.wasm with the same MP3 passes', engineCode, other, true, false],
      ['the shipped mp3.wasm with other MP3 bytes fails', otherBytes, shipped, false, false],
      ['a replaced mp3.wasm with other MP3 bytes passes if its MP3 is right', otherBytes, other, true, true],
      ['a replaced mp3.wasm that makes silence fails', silent, other, false, true],
      ['a replaced mp3.wasm that starts 300 samples late fails', late, other, false, true],
    ]) {
      const served = new Set();
      await page.route('**/static/upload-worker.js', r => { served.add('code'); return r.fulfill({ body: code, contentType: 'text/javascript' }); });
      await page.route('**/static/vendor/mp3.wasm', r => { served.add('wasm'); return r.fulfill({ body: wasm, contentType: 'application/wasm' }); });
      const t = await page.evaluate(() => window.up.selfTest());
      await page.unroute('**/static/upload-worker.js'); await page.unroute('**/static/vendor/mp3.wasm');
      check(served.size === 2 && t.flac && t.ok === ok && t.mp3 === ok && t.own === own, name, served.size < 2 ? `only ${[...served]} was replaced` : JSON.stringify(t));
    }

    // every kind of file
    const all = [...shorts, ...long], made = await upload(all, { known: 'new', folder: `${engine} short` });
    for (const [i, src] of all.entries()) {
      const name = src.split('/').pop(), r = made[i], row = r.id && await rowOf(r.id);
      if (!row) { check(false, name, JSON.stringify(r.error || r)); continue; }
      const c = await checkFiles(site, src, r, row);
      if (r.buffers > 6) c.wrong.push(`${r.buffers} buffers`);
      if (r.last?.read !== 1 || r.last?.peaks !== r.last?.of) c.wrong.push(`progress ended at ${JSON.stringify(r.last)}`);
      (same[name] = same[name] || {})[engine] = c.hash;
      check(!c.wrong.length, `${name}: samples, lengths, checksums`, c.wrong.join('; '));
    }

    // the same row as mycel.py
    const names = rows.map(p => 'Test Music/' + p.slice(music.length + 1));
    for (const [i, src] of rows.entries()) {
      const folder = names[i].includes('Für Später') ? 'Für Später' : 'Test Music';
      const [r] = await upload([src], { names: [names[i]], known: 'new', folder });
      const tool = byTool[names[i]], row = r.id && await rowOf(r.id);
      if (!row || !tool) { check(false, names[i], JSON.stringify(r.error || r)); continue; }
      const c = compare(tool, row), limit = src.endsWith('.mp3') ? 3 : 1, f = await checkFiles(site, src, r, row);
      (same[names[i]] = same[names[i]] || {})[engine] = src.endsWith('.mp3') ? '' : f.hash;
      if (c.worst > limit) c.diff.push('waveform');
      check(!c.diff.length && !f.wrong.length, `same row as mycel.py: ${names[i]}`, [...c.diff, ...f.wrong, `${c.n} of 600 peaks differ, by at most ${c.worst}`].join('; '));
      if (src === big) site.bigCrc = [row.flac_crc, row.mp3_crc, row.flac_size, row.mp3_size].join();
    }
    const prints = (await upload(rows)).map((r, i) => [r.state, r.fingerprint === byTool[names[i]]?.fingerprint]);
    check(prints.every(([s, f]) => s === 'skipped' && f), 'a file mycel.py uploaded is recognised and skipped');

    // the same file twice in one batch: one uploads, the other says so truthfully (not "in another tab")
    { const one = tone(join(dir, `twin ${engine}.wav`), 21 + engines.indexOf(engine) / 10, 44100, 'pcm_s16le'), two = join(dir, `twin ${engine} copy.wav`);
      copyFileSync(one, two);
      const r = await upload([one, two], { names: ['twin.wav', 'twin copy.wav'] }, { atOnce: 2 }), st = r.map(x => x.state).sort().join();
      const said = r.find(x => x.error)?.error?.message || '';
      check(st === 'done,failed' && /^The same file is in this upload twice\. It is uploaded once\.$/.test(said), 'the same file twice in one batch: uploaded once, and the other says why', `${st}: ${said}`); }

    // stems of one track: equal length, silent at both ends, different only in the middle. They are different files:
    // both upload, each is recognised again afterwards, and mycel.py gives them the same fingerprints as the browser.
    // (Before the whole-file checksum they had one fingerprint: the second was refused as "the same file twice".)
    { const stem = (name, hz) => { const p = join(dir, `${name} ${engine}.wav`);
        ff('-f', 'lavfi', '-i', `sine=frequency=${hz + engines.indexOf(engine)}:duration=6`, '-af', 'adelay=12000|12000,apad=whole_dur=30', '-ac', '2', '-ar', '44100', '-c:a', 'pcm_s16le', '-bitexact', p); return p; };
      const a = stem('stem dry', 330), b = stem('stem wet', 550), A = readFileSync(a), B = readFileSync(b), M = 1 << 20;
      check(A.length === B.length && A.subarray(0, M).equals(B.subarray(0, M)) && A.subarray(-M).equals(B.subarray(-M)) && !A.equals(B),
        'the two stems have the same size, first megabyte and last megabyte, and differ in between', `${A.length} and ${B.length} bytes`);
      const names = ['stem dry.wav', 'stem wet.wav'], r = await upload([a, b], { names }, { atOnce: 2 }), fp = r.map(x => x.fingerprint || '');
      const short = f => f.split('-').slice(0, 2).join('-');
      check(r.every(x => x.state === 'done') && fp[0] !== fp[1] && short(fp[0]) === short(fp[1]), 'two stems in one batch both upload: their fingerprints differ only in the whole-file part',
        `${r.map(x => x.state + (x.error ? ': ' + x.error.message : '')).join(', ')}; ${fp.join(' | ')}`);
      const again = await upload([a, b], { names });
      check(again.every(x => x.state === 'skipped'), 'each stem is recognised and skipped when chosen again', again.map(x => x.state).join());
      const py = sh('python3', '-c', 'import sys; sys.path.insert(0, sys.argv[1]); import mycel; from pathlib import Path; print(*[mycel.fingerprint(Path(p)) for p in sys.argv[2:]])', join(root, 'tools'), a, b).toString().trim().split(' ');
      check(py[0] === fp[0] && py[1] === fp[1], 'mycel.py gives the stems the same fingerprints as the browser', `${py.join(' | ')}`);
      const rules = await page.evaluate(([f]) => { const s = f.split('-').slice(0, 2).join('-'), u = window.up.sameFile;
        return [u(f, f), u(s, f), u(f.slice(0, -1) + (f.endsWith('0') ? '1' : '0'), f), u('', f), u(null, f)]; }, [fp[0]]);
      check(rules.join() === 'true,true,false,false,false', 'a stored fingerprint counts as this file when it is the same, or the earlier short form of it; another checksum does not', rules.join()); }

    // interrupted: the site stops taking parts after a few, the page is reloaded, the same file is chosen again
    const parts = () => proxy.seen.filter(e => e.path.endsWith('/part'));
    const gotBy = () => new Set(parts().filter(e => e.status === 200).map(e => `${e.key} ${e.n}`));
    proxy.seen.length = 0;
    let n = 0;
    proxy.rules = [e => (e.path === '/api/site' || (e.path.endsWith('/part') && ++n > 3) ? 'drop' : null)];   // the site does not answer a small question either: the connection is lost
    const [cutOff] = await upload([big], { known: 'new', names: ['resume.wav'] }, { waits: [0.1, 0.1] });
    const first = gotBy();
    check(cutOff.state === 'failed' && cutOff.error.code === 'connection' && cutOff.log.includes('retry') && first.size === 3, 'lost connection: tries again, then stops with a clear message', `${cutOff.state}, ${cutOff.error?.message}, ${first.size} parts sent`);
    proxy.rules = []; proxy.seen.length = 0;
    await load();
    const [resumed] = await upload([big], { known: 'new', names: ['resume.wav'] });
    const again = [...gotBy()].filter(k => first.has(k)), total = new Set([...first, ...gotBy()]).size, row = resumed.id && await rowOf(resumed.id);
    check(resumed.state === 'done' && !again.length && resumed.kept === 3 * PART && !proxy.seen.some(e => e.path.endsWith('/create') && [...first].some(k => k.startsWith(e.key + ' '))),
      'after a reload it continues with the missing parts only', `${first.size} kept, ${gotBy().size} sent now, ${total} in total; ${again.length} sent twice${resumed.error ? '; ' + resumed.error.message : ''}`);
    check(row && [row.flac_crc, row.mp3_crc, row.flac_size, row.mp3_size].join() === site.bigCrc, 'the resumed files are the same as uninterrupted ones');

    // one lost request, an answer lost after "complete", an upload the site has dropped
    n = 0; proxy.rules = [e => (e.path.endsWith('/part') && ++n === 2 ? 'drop' : e.path.endsWith('/part') && n === 4 ? { status: 503 } : null)];
    const [hiccup] = await upload([big], { known: 'new', names: ['hiccup.wav'] }, { waits: [0.1, 0.1] });
    check(hiccup.state === 'done' && hiccup.log.includes('retry'), 'a lost request and a server error are tried again', hiccup.error?.message);
    n = 0; proxy.rules = [e => (e.path.endsWith('/complete') && ++n === 1 ? 'mute' : null)];
    const [muted] = await upload([big], { known: 'new', names: ['muted.wav'] }, { waits: [0.1, 0.1] });
    check(muted.state === 'done' && n > 2, 'a lost answer to "complete" does no harm', `${muted.state} ${muted.error?.message || ''}`);
    n = 0; proxy.seen.length = 0; proxy.rules = [e => (e.path.endsWith('/part') && ++n > 3 ? 'drop' : null)];
    const [heldBack] = await upload([big], { known: 'new', names: ['expired.wav'] }, { waits: [0.1] });
    check(heldBack.state === 'failed' && heldBack.error.code === 'held' && /did not get through/.test(heldBack.error.message), 'parts that do not arrive while the site answers: stops as held back, not as a lost connection', `${heldBack.state}, ${heldBack.error?.code}, ${heldBack.error?.message}`);
    const open = [...new Map(parts().filter(e => e.status === 200).map(e => [e.uploadId, e])).values()];
    proxy.rules = [];
    for (const e of open) await site.api('POST', `/api/admin/upload/mpu/abort?key=${encodeURIComponent(e.key)}&uploadId=${encodeURIComponent(e.uploadId)}`, {});
    const [expired] = await upload([big], { known: 'new', names: ['expired.wav'] });
    check(open.length > 0 && expired.state === 'done', 'an upload the site has dropped starts again', `${open.length} dropped; ${expired.state} ${expired.error?.message || ''}`);

    // signed out on the way, then signed in again
    n = 0; proxy.rules = [e => (e.path.endsWith('/part') && ++n > 2 ? { status: 401 } : null)];
    const [out] = await upload([big], { known: 'new', names: ['signed-out.wav'] });
    proxy.rules = [];
    const back = await page.evaluate(async () => { const j = window.jobs[0]; j.retry(); await j.finished; return { state: j.state, kept: j.result?.kept, error: j.error?.message }; });
    check(out.error?.code === 'signed-out' && back.state === 'done' && back.kept >= 2 * PART, 'signed out: says so, and continues after signing in', `${out.error?.message} Then: ${back.state}, ${back.kept / PART} parts kept`);

    // cancelled: the site drops the parts, the browser forgets the file
    n = 0; proxy.seen.length = 0; proxy.rules = [e => (e.path.endsWith('/part') && ++n > 2 ? 'drop' : null)];
    await page.setInputFiles('#test-files', [big]);
    const left = await page.evaluate(async () => {
      const q = new window.up.Queue({ waits: [30] }), j = q.add(document.getElementById('test-files').files[0], { known: 'new', path: 'cancelled.wav' });
      await new Promise(ok => { j.on = e => { if (e.type === 'retry') ok(); }; });
      await j.cancel();
      const db = await new Promise(ok => { const o = indexedDB.open('mycel-upload'); o.onsuccess = () => ok(o.result); });
      const keys = await new Promise(ok => { const r = db.transaction('files').objectStore('files').getAllKeys(); r.onsuccess = () => ok(r.result); });
      db.close();
      return { state: j.state, keys };
    });
    proxy.rules = [];
    check(left.state === 'cancelled' && !left.keys.length && proxy.seen.some(e => e.path.endsWith('/abort') && e.status === 200), 'cancelling drops the parts, and nothing is left in this browser', JSON.stringify(left));

    // the original, and replacing
    const s24 = join(short, 's24.wav'), got = join(dir, 'got.orig');
    const [orig] = await upload([s24], { known: 'new', names: ['orig.wav'], original: true });
    check(orig.state === 'done' && site.object(`originals/${orig.id}.wav`, got) && md5(readFileSync(got)) === md5(readFileSync(s24)), 'the original is stored unchanged when wanted');
    const before = await rowOf(orig.id), mp3 = rows.find(p => p.endsWith('v3.mp3'));
    const [swap] = await upload([mp3], { replace: orig.id, names: ['orig.wav'] }), after = await rowOf(orig.id);
    check(swap.state === 'done' && swap.id === orig.id && swap.updated && after.title === before.title && !after.lossless && !after.flac_size && !site.object(`audio/${orig.id}.flac`, got) && !site.object(`originals/${orig.id}.wav`, got),
      'a new version keeps the title and leaves no old FLAC or original behind', JSON.stringify(swap.error || ''));
    const [keep] = await upload([s24], { replace: orig.id, original: true });
    await site.api('DELETE', '/api/admin/track/' + orig.id);
    check(keep.state === 'done' && ['audio/ID.flac', 'audio/ID.mp3', 'originals/ID.wav'].every(k => !site.object(k.replace('ID', orig.id), got)), 'deleting a track deletes its original too');
    const [plain] = await upload([s24], { known: 'new', names: ['noflac.wav'] }, { noFlac: true }), pr = plain.id && await rowOf(plain.id);
    check(pr && !pr.flac_size && pr.mp3_size && site.object(`originals/${plain.id}.wav`, got), 'without the FLAC encoder: the MP3 and the original');

    // files that can't be used
    for (const [name, rx] of Object.entries(says)) {
      const [r] = await upload([join(broken, name)], { known: 'new', names: [engine + name] });
      check(r.state === 'failed' && r.error.code === 'unsupported' && rx.test(r.error.message), `refused: ${name}`, r.error?.message || r.state);
    }
    check(!(await table()).tracks.some(t => t.path.startsWith(engine)), 'refused files leave no track');
    await strangers(ctx, site, table);
    check(!strange.size, 'nothing is loaded from another website', [...strange].join(' '));
    await browser.close();
  }

  if (engines.length > 1) {
    console.log('\nthe same bytes and waveform in every engine');
    const off = Object.entries(same).filter(([, v]) => Object.keys(v).length !== engines.length || new Set(Object.values(v)).size !== 1).map(([k]) => k);
    check(!off.length, `${Object.keys(same).length} files`, off.join(', '));
  }
} catch (e) {
  bad++;
  console.log('\nstopped:', e.stack, '\n', site?.log().slice(-1500) || '');
} finally {
  site?.stop();
  evil.close(); evil.closeAllConnections();
  await new Promise(r => setTimeout(r, 1000));
  rmSync(dir, { recursive: true, force: true });
}
console.log(`\nRESULT: ${bad ? `${bad} of ${count} checks failed` : `all ${count} checks as expected`}`);
process.exit(bad ? 1 : 0);
