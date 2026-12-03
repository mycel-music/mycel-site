/* A long WAV or AIFF made in the browser (static/pcm-worker.js): a 90-minute mix, as in Eric's test on the test site.
     PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/longpcm.mjs [minutes, default 90] [engines, default all]
   Starts an empty local site and puts two tracks on a free release, made with ffmpeg (16 bit, 44.1 kHz, stereo):
   one with its WAV original kept, downloaded as AIFF (the other format, so made in the browser), and one without an
   original, downloaded as WAV. In WebKit, Chromium, Firefox and WebKit as an iPhone (the "Save file" dialog), each as a
   normal window, it checks:
   - the progress shows in the message at the bottom, in steps;
   - the browser's memory (all its processes together) grows by much less than the file: it is written piece by piece
     into the browser's storage on disk, not built in memory;
   - the file: its size, chunk sizes that add up, the tags, and exactly the samples of the stored FLAC;
   - the file is in the browser's storage (removed again later: after 15 minutes, or by the next download after an hour).
   The browsers go through a small relay that passes the site's answers on at 12 MB/s (a fast home connection, ~100 Mbit/s;
   RATE=80e6 for a faster line, where asking for the FLAC in pieces has to keep the memory down; DETAIL=1 shows each process):
   straight from the local site (~500 MB/s) WebKit and Firefox hold on to pieces they have already used for a while, so
   their memory says little about a visitor's. Firefox's memory is shown, not checked: its main process (the network part,
   not the page) holds about the whole download here, and whether a Firefox outside the test tool does is not known yet.
   Then private windows, which have no such storage: on a computer (WebKit) the file is made in memory and is the same;
   on an iPhone a file above 600 MB is refused with a clear message.
   Engines: webkit, chromium, firefox, iphone, private, private-iphone.
   Needs wrangler, ffmpeg, ffprobe and playwright-core with its browsers. The files are large (about 1 GB each); they are
   made in a temporary folder and removed at the end. */
import { mkdtempSync, rmSync, openSync, readSync, closeSync, statSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { spawnSync, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { startSite } from './site.mjs';
import { tone } from './files.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const MIN = +(process.argv[2] || 90), ENGINES = (process.argv[3] || 'webkit,chromium,firefox,iphone,private,private-iphone').split(',');
const dir = mkdtempSync(join(tmpdir(), 'mycel-longpcm-'));
let bad = 0, count = 0;
const check = (ok, name, note = '') => { count++; if (!ok) bad++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${note ? `  (${note})` : ''}`); return !!ok; };
const ff = (...a) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...a]); if (r.status) throw new Error(String(r.stderr)); };
const pcmMd5 = p => { const h = createHash('md5'); const r = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-i', p, '-map', '0:a', '-f', 's32le', 'pipe:1'], { maxBuffer: 2 ** 32 }); h.update(r.stdout); return h.digest('hex'); };
const tagsOf = p => Object.fromEntries(Object.entries(JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format_tags', '-of', 'json', p], { encoding: 'utf8' }).stdout).format?.tags || {}).map(([k, v]) => [k.toLowerCase(), v]));
const mb = n => `${Math.round(n / 1e6)} MB`;
/* the memory of every process of the test browsers, in bytes: their footprint, as macOS's top shows it (what iOS also
   counts before it closes an app). Not the resident size: that also counts pages of files the browser has written or read,
   which the system can drop at any time (the file made here is such a file). */
const UNIT = { B: 1, K: 1024, M: 1024 ** 2, G: 1024 ** 3 };
const PEAK = {};   // DETAIL=1: each process's highest footprint, shown after each file
function browserMemory() {
  const pids = execFileSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').filter(l => /ms-playwright/.test(l)).map(l => l.trim().split(/\s+/)[0]);
  if (!pids.length) return 0;
  const out = execFileSync('top', ['-l', '1', '-stats', 'pid,mem', ...pids.flatMap(p => ['-pid', p])], { encoding: 'utf8' });
  if (process.env.DETAIL) for (const l of out.split('\n')) { const m = /^\s*(\d+)\s+([\d.]+)([BKMG])/.exec(l); if (m) PEAK[m[1]] = Math.max(PEAK[m[1]] || 0, m[2] * UNIT[m[3]]); }
  return out.split('\n').map(l => /^\s*\d+\s+([\d.]+)([BKMG])\+?\s*$/.exec(l)).filter(Boolean).reduce((n, m) => n + m[1] * UNIT[m[2]], 0);
}
/* chunk sizes that add up, and the chunk names */
function chunks(p, aiff) {
  const fd = openSync(p, 'r'), size = statSync(p).size, b = Buffer.alloc(12), out = [];
  readSync(fd, b, 0, 12, 0);
  const rd = (x, o) => aiff ? x.readUInt32BE(o) : x.readUInt32LE(o), whole = rd(b, 4) + 8 === size;
  let o = 12;
  while (o + 8 <= size) { readSync(fd, b, 0, 8, o); const n = rd(b, 4); out.push(b.toString('latin1', 0, 4)); o += 8 + n + (n & 1); }
  closeSync(fd);
  return { ok: whole && o === size, names: out };
}

// the local site may answer before it has read a whole part; Node then reports the rest of the write as an error of its
// own, outside the request. The request itself fails and is tried again (send()), so that one is only noted.
process.on('unhandledRejection', e => { if (e?.cause?.code === 'EPIPE' || e?.cause?.code === 'ECONNRESET') console.log(`  (a part's connection was dropped: ${e.cause.code})`); else throw e; });
// the files first: a site left idle for minutes drops its open connection, and the next request fails
console.log(`making a ${MIN}-minute mix (16 bit, 44.1 kHz, stereo) with ffmpeg`);
const wav = tone(join(dir, 'mix.wav'), MIN * 60, 44100, 'pcm_s16le'), flac = join(dir, 'mix.flac'), mp3 = join(dir, 'mix.mp3');
ff('-i', wav, '-c:a', 'flac', flac); ff('-i', wav, '-c:a', 'libmp3lame', '-b:a', '320k', mp3);
const want = pcmMd5(flac);
console.log(`  WAV ${mb(statSync(wav).size)}, FLAC ${mb(statSync(flac).size)}, MP3 ${mb(statSync(mp3).size)}`);
const site = await startSite(dir);
const H = { 'X-Site': '1', cookie: 'site_s=' + site.session };
/* the relay: the browsers' address; answers come on at RATE bytes a second */
/* the most the browser's memory may grow: on a faster line Safari's drawing process takes ~190 MB at the first file and its
   page 250–400 MB, whatever the length of the file (the page asks for the FLAC in pieces). A private window on a computer
   makes the file in memory: up to 1.6 times its size, twice on the faster line */
const LIMIT = +(process.env.RATE || 12e6) > 12e6 ? 500e6 : 400e6;
const RATE = +(process.env.RATE || 12e6), RELAY = +new URL(site.base).port + 100, front = `http://localhost:${RELAY}`;
const relay = createServer((q, s) => {
  const up = request(site.base + q.url, { method: q.method, headers: { ...q.headers, host: new URL(site.base).host } }, r => {
    s.writeHead(r.statusCode, r.headers);
    let sent = 0; const t0 = Date.now();
    r.on('data', c => { sent += c.length; const ahead = sent / RATE * 1000 - (Date.now() - t0); s.write(c); if (ahead > 5) { r.pause(); setTimeout(() => r.resume(), ahead); } });
    r.on('end', () => s.end());
  });
  up.on('error', () => s.destroy());
  q.pipe(up);
}).listen(RELAY);
try {

  /* onto the site in 10 MB parts, as the upload does; → { size, crc } */
  const send = async (key, path) => {
    const q = `key=${encodeURIComponent(key)}&up=longtest`;
    const j = async (m, p, body) => {   // tried again, as the upload does: the local site sometimes drops a connection
      for (let i = 1; ; i++) {
        try { const r = await fetch(`${site.base}/api/admin/upload/${p}`, { method: m, headers: H, body }); if (!r.ok) throw new Error(`${p}: ${r.status} ${await r.text()}`); return await r.json(); }
        catch (e) { console.log(`  (${key} ${p.split('?')[0]}: ${e.message}${e.cause?.code ? ' ' + e.cause.code : ''}; try ${i})`); if (i === 5) throw new Error(`${key} ${p.split('?')[0]}: ${e.message} ${e.cause?.code || ''}\n${site.log().slice(-2000)}`); await new Promise(ok => setTimeout(ok, 2000 * i)); }
      }
    };
    const { uploadId } = await j('POST', `mpu/create?${q}`, '{}'), fd = openSync(path, 'r'), buf = Buffer.alloc(10 << 20), parts = [];
    let crc = 0, size = 0;
    for (let n = 1; ; n++) {
      const k = readSync(fd, buf, 0, buf.length, size); if (!k) break;
      const b = buf.subarray(0, k); crc = crc32(b, crc); size += k;
      parts.push({ partNumber: n, etag: (await j('PUT', `mpu/part?${q}&uploadId=${encodeURIComponent(uploadId)}&n=${n}`, b)).etag });
    }
    closeSync(fd);
    await j('POST', `mpu/complete?${q}&uploadId=${encodeURIComponent(uploadId)}`, JSON.stringify({ parts }));
    return { size, crc };
  };
  console.log('  putting them on the local site');
  const rel = await site.api('POST', '/api/admin/playlist', { kind: 'release', title: 'Long Mixes' });
  const tracks = [['longwavorig', 'Long Mix With Original', 'aiff', true], ['longflaconly', 'Long Mix FLAC Only', 'wav', false]];
  for (const [id, title, , orig] of tracks) {
    const m = await send(`audio/${id}.mp3`, mp3), f = await send(`audio/${id}.flac`, flac), o = orig && await send(`originals/${id}.wav`, wav);
    const r = await fetch(`${site.base}/api/admin/upload/track`, { method: 'POST', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify({
      id, path: `long/${id}.wav`, fingerprint: 'fp' + id, title, duration: MIN * 60, codec: 'pcm_s16le', bits: 16, rate: 44100,
      mp3_size: m.size, mp3_crc: m.crc, flac_size: f.size, flac_crc: f.crc, release: rel.slug, ...(o && { original: { ext: 'wav', size: o.size, crc: o.crc } }) }) });
    if (!r.ok) throw new Error(await r.text());
  }
  await site.api('POST', `/api/admin/playlist/${rel.id}`, { visibility: 'public', download: 'free', title: 'Long Mixes' });
  const pl = await site.api('GET', '/api/p/' + rel.slug);
  check(pl.tracks[0].orig === 'wav' && !pl.tracks[1].orig, 'one track keeps its WAV original, one has only FLAC and MP3');

  for (const engine of ENGINES) {
    const phone = /iphone/.test(engine), priv = /private/.test(engine), kind = /webkit|iphone|private/.test(engine) ? 'webkit' : engine;
    const opts = { ...(phone ? pw.devices['iPhone 13'] : {}), acceptDownloads: true, ...(kind === 'chromium' && { channel: 'chromium' }) };
    // a normal window keeps its storage (a profile folder); Playwright's usual one is like a private window
    const cx = priv ? await (await pw[kind].launch()).newContext(opts) : await pw[kind].launchPersistentContext(mkdtempSync(join(dir, 'profile-')), opts);
    const pg = await cx.newPage(), errs = [];
    pg.on('pageerror', e => errs.push(e.message));
    await pg.goto(`${front}/p/${rel.slug}`); await pg.waitForSelector('.row');
    console.log(`\n${engine}`);
    for (const [id, title, fmt] of tracks) {
      // the moment the file is made: memory before it is making, after it is the browser taking the download (Playwright's
      // WebKit and Firefox read a saved file through their own channel; a real browser copies it to Downloads)
      await pg.evaluate(() => { const real = window.saveBlob; window.madeAt = 0; window.saveBlob = (...a) => { window.madeAt = Date.now(); return real(...a); }; });
      await new Promise(ok => setTimeout(ok, 2000));
      const base = browserMemory(), t0 = Date.now(), seen = new Set();
      let peak = base, peakMade = base, done = null, failed = null;
      const dl = pg.waitForEvent('download', { timeout: 20 * 60000 }).then(d => { done = d; }, e => { failed = e; });
      await pg.evaluate(([i, s, f]) => { const a = document.createElement('a'); a.href = `/dl/${i}?p=${s}&fmt=${f}`; document.body.append(a); a.click(); a.remove(); }, [id, rel.slug, fmt]);
      let saveShown = false;
      while (!done && !failed) {
        const now = browserMemory();
        const s = await pg.evaluate(() => [document.querySelector('#toast')?.textContent || '', !!document.querySelector('#modal:not([hidden]) a[download]'), window.madeAt]).catch(() => ['', false, 0]);
        if (!s[2]) peakMade = Math.max(peakMade, now); else peak = Math.max(peak, now);
        if (/(\d+)%/.test(s[0])) seen.add(+/(\d+)%/.exec(s[0])[1]);
        if (/stopped|could not|no room|too big|failed/i.test(s[0])) { failed = new Error(s[0]); break; }
        if (phone && s[1] && !saveShown) { saveShown = true; await pg.$eval('#modal a[download]', a => a.click()); }   // a tap (WebKit's click fault on this Mac)
        await new Promise(ok => setTimeout(ok, 300));
      }
      const took = ((Date.now() - t0) / 1000).toFixed(0);
      if (priv && phone) { check(failed && /too big to make in a private window/.test(failed.message) && peakMade - base < 400e6, `private window on an iPhone: refused at once with a clear message, memory +${mb(peakMade - base)}`, failed?.message); break; }
      if (!check(!failed, `${fmt.toUpperCase()} of "${title}": made and saved in ${took} s`, failed?.message)) continue;
      const file = join(dir, `${engine}-${id}.${fmt}`);
      await done.saveAs(file);
      const size = statSync(file).size, c = chunks(file, fmt === 'aiff'), tg = tagsOf(file);
      check(seen.size >= 5, `the progress shows in steps (${seen.size} different, up to ${Math.max(...seen, 0)}%)`);
      if (phone) check(saveShown, 'iPhone: the "Save file" dialog');
      const grew = `${mb(base)} before, ${mb(peakMade)} at most while making it; then ${mb(Math.max(peak, peakMade))} at most while the test browser took the download`;
      if (priv) check(peakMade - base < (LIMIT > 400e6 ? 2 : 1.6) * size, `private window: made in memory, which grew by ${mb(peakMade - base)} for a ${mb(size)} file`, grew);
      else if (kind === 'firefox') console.log(`  info Firefox: memory grew by ${mb(peakMade - base)} for a ${mb(size)} file, not checked  (${grew})`);
      else check(peakMade - base < LIMIT, `making it, the browser's memory grew by ${mb(peakMade - base)} for a ${mb(size)} file`, grew);
      check(c.ok && c.names.join() === (fmt === 'aiff' ? 'COMM,SSND,ID3 ' : 'fmt ,data,LIST,id3 '), `${mb(size)}, chunk sizes add up: ${c.names.join(' ')}`);
      check(tg.title === title && tg.album === 'Long Mixes', `tags: "${tg.title}", "${tg.album}"`);
      check(pcmMd5(file) === want, 'exactly the samples of the stored FLAC');
      rmSync(file);
      if (process.env.DETAIL) { const ps = execFileSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n');
        for (const [p, n] of Object.entries(PEAK)) if (n > 50e6) console.log(`       ${mb(n)} at most: ${(ps.find(l => l.trim().startsWith(p + ' ')) || p).trim().split(' ')[1].replace(/.*\//, '')}`);
        for (const k in PEAK) delete PEAK[k]; }
    }
    if (!priv) { const left = await pg.evaluate(async () => { const out = []; for await (const [k, x] of (await navigator.storage.getDirectory()).entries()) out.push([k, (await x.getFile()).size]); return out; }).catch(e => 'error ' + e.message);
    check(Array.isArray(left) && left.length && left.every(([k]) => k.startsWith('mycel-dl-')), `written into the browser's storage on disk (${Array.isArray(left) ? left.map(([k, n]) => `${k.split('-')[0]}… ${mb(n)}`).join(', ') : left}); removed after 15 minutes or at the next one after an hour`); }
    check(!errs.length, 'no page errors', errs.join('; '));
    await cx.close(); await cx.browser()?.close();
  }
} finally {
  relay.close();
  site.stop();
  rmSync(dir, { recursive: true, force: true });
}
console.log(`\nRESULT: ${bad ? `${bad} of ${count} checks FAILED` : `all ${count} checks as expected`}`);
process.exit(bad ? 1 : 0);
