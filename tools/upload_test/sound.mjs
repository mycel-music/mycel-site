/* The sound fingerprint: the listening model in the site's own storage, and 512 numbers per track made in the browser.
     PLAYWRIGHT=<folder of playwright-core> SOUND_MODEL=<folder> node tools/upload_test/sound.mjs
   SOUND_MODEL: a folder with config.json, preprocessor_config.json and onnx/audio_model_quantized.onnx of the model
   named in the worker (SOUND). Without it the three files are downloaded once from huggingface.co (78 MB) into the
   system's temporary folder. The site under test never asks Hugging Face: it is pointed at a small server here.
   Starts an empty local site and checks:
   - the model: off at first, its files exist for nobody; a wrong file is refused and nothing is stored; the right one
     arrives, counts in Storage, and only the owner can read it; removing it frees the space and keeps the fingerprints;
   - per browser (WebKit, Chromium, Firefox): a WAV and an MP3 uploaded with the engine each get a fingerprint; the
     browser asked no other website for anything;
   - the same sound gives the same numbers in every browser and 12 dB quieter, a different sound gives different ones, and listening
     to the stored MP3 later gives what the upload gave;
   - an upload without the model, and one that replaces a track's audio without a fingerprint, leave none behind;
     deleting a track deletes its fingerprint; a fingerprint of another measure or of the wrong shape is refused;
   - Admin → Storage: the card in both states, and "Listen to the … without" fills in what is missing.
   Needs wrangler, ffmpeg and playwright-core with its browsers. */
import { mkdtempSync, mkdirSync, existsSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import http from 'node:http';
import { startSite, root } from './site.mjs';
import { tone } from './files.mjs';
import { spawnSync } from 'node:child_process';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const dir = mkdtempSync(join(tmpdir(), 'mycel-sound-'));
let bad = 0, count = 0;
const check = (ok, name, note = '') => { count++; if (!ok) bad++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${note ? `  (${note})` : ''}`); return !!ok; };

/* what the worker pins: read from its source, so this test and the site can't disagree */
const src = readFileSync(join(root, 'worker/index.js'), 'utf8');
const SOUND = new Function(`${/const SOUND = \{[^]*?\] \};/.exec(src)[0]} return SOUND;`)();
const total = SOUND.files.reduce((n, f) => n + f[1], 0);

/* the model's files: given, or fetched once */
let from = process.env.SOUND_MODEL && resolve(process.env.SOUND_MODEL);
if (!from) {
  from = join(tmpdir(), 'mycel-sound-model-' + SOUND.rev.slice(0, 8));
  for (const [path, size] of SOUND.files) {
    const to = join(from, path);
    if (existsSync(to) && statSync(to).size === size) continue;
    console.log(`fetching ${path} from huggingface.co (once)`);
    mkdirSync(join(to, '..'), { recursive: true });
    const r = await fetch(`https://huggingface.co/${SOUND.repo}/resolve/${SOUND.rev}/${path}`);
    if (!r.ok) throw new Error(`could not fetch ${path}: ${r.status}`);
    writeFileSync(to, Buffer.from(await r.arrayBuffer()));
  }
}
for (const [path, size, sha] of SOUND.files) {
  const b = readFileSync(join(from, path));
  if (b.length !== size || createHash('sha256').update(b).digest('hex') !== sha) throw new Error(`${path} in ${from} is not the file the worker names`);
}
/* stands in for huggingface.co; `spoil` changes one byte of the model, at the same length */
const hub = { spoil: false, asked: [] };
const hubServer = http.createServer((q, r) => {
  const m = new RegExp(`^/${SOUND.repo}/resolve/${SOUND.rev}/(.+)$`).exec(q.url);
  hub.asked.push({ url: q.url, headers: q.headers });
  if (!m || !SOUND.files.some(f => f[0] === m[1])) { r.writeHead(404); return r.end(); }
  const b = Buffer.from(readFileSync(join(from, m[1])));
  if (hub.spoil && m[1].endsWith('.onnx')) b[b.length >> 1] ^= 1;
  r.writeHead(200, { 'content-length': b.length }); r.end(b);
});
const HUB_PORT = (+process.env.TEST_PORT || 8797) + 2;
await new Promise(ok => hubServer.listen(HUB_PORT, 'localhost', ok));

const F = {
  a: tone(join(dir, 'Tone A.wav'), 27, 44100, 'pcm_s16le'),          // 27 s: two full windows and a last piece of 7 s, which counts
  b: join(dir, 'Other B.wav'), mp3: join(dir, 'Tone A.mp3'), quiet: join(dir, 'Tone A quiet.wav'), short: tone(join(dir, 'Short C.wav'), 12, 48000, 'pcm_s24le'),   // 12 s: one window, the last 2 s dropped
};
const ff = (...a) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...a]); if (r.status) throw new Error(String(r.stderr)); };
ff('-f', 'lavfi', '-i', 'anoisesrc=color=brown:amplitude=0.4:sample_rate=48000:duration=20:seed=3', '-f', 'lavfi', '-i', 'sine=frequency=3000:sample_rate=48000:duration=20', '-filter_complex', 'amix=inputs=2:normalize=0', '-c:a', 'pcm_s16le', F.b);
ff('-i', F.a, '-c:a', 'libmp3lame', '-b:a', '320k', F.mp3);
ff('-i', F.a, '-af', 'volume=-12dB', '-c:a', 'pcm_s16le', F.quiet);   // the same sound, 12 dB quieter: evened out, it must not matter

const site = await startSite(dir, { vars: { SOUND_FROM: `http://localhost:${HUB_PORT}` } });
const raw = (method, path, body, signedIn = true) => fetch(site.base + path, { method, headers: { 'X-Site': '1', ...(signedIn && { cookie: 'site_s=' + site.session }), ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) });
const state = async () => (await raw('GET', '/api/admin/sound')).json();
const vecOf = id => { const r = site.sql(`SELECT hex(vec) AS v, model, windows, silent FROM sound WHERE track_id='${id}'`)[0]; return r && { ...r, v: new Float32Array(new Uint8Array(Buffer.from(r.v, 'hex')).buffer) }; };
const like = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const modelPath = `/media/model/${SOUND.repo}/onnx/audio_model_quantized.onnx`;

let browser;
try {
  console.log('the listening model');
  let st = await state();
  check(st.id === SOUND.id && st.model.ready === false && st.have.length === 0, 'a new site has no model and no fingerprints');
  check((await raw('GET', modelPath)).status === 404, 'its file does not exist yet');
  hub.spoil = true;
  let r = await raw('POST', '/api/admin/sound/model', {});
  check(r.status === 502 && (await state()).model.ready === false && (await raw('GET', modelPath)).status === 404, 'a model that is not exactly the named file is refused, and nothing of it is stored', String(r.status));
  hub.spoil = false;
  check((await raw('POST', '/api/admin/sound/model', {}, false)).status === 401, 'only the owner can fetch it');
  r = await raw('POST', '/api/admin/sound/model', {});
  st = await state();
  check(r.ok && st.model.ready && st.model.bytes === total, 'the right files arrive', String(r.status));
  const sent = hub.asked.at(-1).headers;
  check(Object.keys(sent).every(k => ['host', 'user-agent', 'cf-worker', 'accept', 'accept-encoding', 'accept-language', 'connection', 'sec-fetch-mode'].includes(k)) && sent['user-agent'] === 'mycel-site', 'the request for it carries no cookie and nothing the site added (Cloudflare itself adds the site’s address)', JSON.stringify(sent));
  check((await (await raw('GET', '/api/admin/all')).json()).storage_bytes === total, 'Storage counts it');
  const got = await raw('GET', modelPath);
  check(got.ok && createHash('sha256').update(Buffer.from(await got.arrayBuffer())).digest('hex') === SOUND.files[2][2], 'the owner’s browser gets the model from the site, byte for byte');
  check((await raw('GET', modelPath, null, false)).status === 401, 'nobody else gets it');
  check((await raw('GET', `/media/model/${SOUND.repo}/onnx/other.onnx`)).status === 404 && (await raw('GET', '/media/model/audio/x.mp3')).status === 404, 'nothing else can be read under that address');
  const before = hub.asked.length;
  await raw('POST', '/api/admin/sound/model', {});
  check(hub.asked.length === before, 'asking again fetches nothing: it is already there');

  const ids = {};
  for (const name of ['chromium', 'webkit', 'firefox']) {
    console.log(`\n${name}: uploads`);
    try { browser = await pw[name].launch(name === 'chromium' ? { channel: 'chromium' } : {}); } catch (e) { check(false, `${name} starts`, String(e).split('\n')[0]); continue; }
    const cx = await browser.newContext(), far = new Set();
    await cx.addCookies([{ name: 'site_s', value: site.session, url: site.base, httpOnly: true, sameSite: 'Lax' }]);
    const pg = await cx.newPage();
    pg.on('request', q => { if (!q.url().startsWith(site.base) && !/^(blob|data):/.test(q.url())) far.add(new URL(q.url()).host); });
    await pg.goto(site.base + '/legal');
    await pg.evaluate(async () => { const i = document.createElement('input'); i.type = 'file'; i.id = 'f'; document.body.append(i); window.up = await import('/static/upload.js'); });
    const one = async (path, sound, opts = {}) => {
      await pg.setInputFiles('#f', [path]);
      return pg.evaluate(async ([sound, opts]) => {
        const q = new window.up.Queue({ sound }), j = q.add(document.getElementById('f').files[0], { known: 'new', ...opts }), t = performance.now();
        await j.finished;
        return { state: j.state, error: j.error, id: j.result?.id, sound: j.result?.sound || null, ms: Math.round(performance.now() - t) };
      }, [sound, opts]);
    };
    const my = ids[name] = {};
    for (const [k, file] of [['a', F.a], ['b', F.b], ['mp3', F.mp3], ['short', F.short], ['quiet', F.quiet]]) {
      const u = await one(file, true, { path: `${name}/${k}` }), row = u.id && vecOf(u.id);
      my[k] = { id: u.id, v: row?.v };
      const len = row ? Math.sqrt(like(row.v, row.v)) : 0, want = { a: 3, b: 2, mp3: 3, short: 1, quiet: 3 }[k];
      check(u.state === 'done' && row && row.model === SOUND.id && row.v.length === SOUND.dim && Math.abs(len - 1) < 1e-3 && row.windows === want,
        `${k}: uploaded with its fingerprint (${SOUND.dim} numbers of length 1, ${want} window${want === 1 ? '' : 's'})`, u.error ? JSON.stringify(u.error) : row ? `length ${len.toFixed(4)}, ${row.windows} windows, ${u.ms} ms` : 'no fingerprint stored');
    }
    if (my.a.v && my.b.v && my.mp3.v) {
      check(like(my.a.v, my.b.v) < 0.9, 'another sound gives other numbers', like(my.a.v, my.b.v).toFixed(3));
      check(like(my.a.v, my.mp3.v) > 0.98, 'the same sound as MP3 gives nearly the same numbers', like(my.a.v, my.mp3.v).toFixed(4));
      if (my.quiet.v) check(like(my.a.v, my.quiet.v) > 0.999, 'the same sound 12 dB quieter gives the same numbers: loudness is evened out', like(my.a.v, my.quiet.v).toFixed(5));
    }
    // later, from the stored MP3
    if (my.a.id) {
      const first = my.a.v;
      site.sql(`DELETE FROM sound WHERE track_id='${my.a.id}'`);
      const l = await pg.evaluate(id => window.up.listen(id).then(() => null, e => e.message), my.a.id), again = vecOf(my.a.id);
      check(!l && again && like(first, again.v) > 0.98, 'listening to the stored MP3 later gives what the upload gave', l || (again ? like(first, again.v).toFixed(4) : 'nothing stored'));
    }
    // without the model's go-ahead no fingerprint is made, and new audio without one removes the old one
    const plain = await one(F.short, false, { path: `${name}/plain` });
    check(plain.state === 'done' && !vecOf(plain.id), 'an upload that was not asked to listen stores no fingerprint');
    if (my.b.id) {
      const rep = await one(F.short, false, { replace: my.b.id });
      check(rep.state === 'done' && rep.id === my.b.id && !vecOf(my.b.id), 'new audio without a fingerprint removes the old audio’s', rep.error ? JSON.stringify(rep.error) : '');
    }
    check(far.size === 0, 'the browser asked no other website for anything', [...far].join(' '));
    await cx.close(); await browser.close(); browser = null;
  }

  console.log('\nacross browsers');
  const names = Object.keys(ids).filter(n => ids[n].a?.v);
  for (let i = 1; i < names.length; i++) for (const k of ['a', 'mp3', 'short']) {
    const x = ids[names[0]][k].v, y = ids[names[i]][k].v;
    check(x && y && like(x, y) > 0.999, `${k}: ${names[0]} and ${names[i]} give the same numbers`, x && y ? like(x, y).toFixed(5) : 'missing');
  }

  console.log('\nwhat the site takes');
  const id = ids[names[0]].a.id, good = { model: SOUND.id, windows: 3, silent: 0, vec: Buffer.from(new Uint8Array(ids[names[0]].a.v.buffer)).toString('base64') };
  const put = (tid, o) => raw('PUT', `/api/admin/sound/track/${tid}`, o);
  check((await put(id, good)).ok, 'a fingerprint of this measure is taken');
  check((await put(id, { ...good, model: 'another/model@q8' })).status === 400, 'one of another measure is refused');
  check((await put(id, { ...good, vec: good.vec.slice(0, 400) })).status === 400, 'one of the wrong size is refused');
  check((await put(id, { ...good, vec: Buffer.from(new Uint8Array(new Float32Array(SOUND.dim).fill(1).buffer)).toString('base64') })).status === 400, 'one that is not of length 1 is refused');
  check((await put('nosuchtrack', good)).status === 404, 'one for a track that does not exist is refused');
  check((await raw('PUT', `/api/admin/sound/track/${id}`, good, false)).status === 401, 'only the owner can save one');
  const pub = await (await fetch(site.base + '/api/site')).text(), well = await (await fetch(site.base + '/.well-known/mycel')).text();
  check(!/sound|vec/.test(well) && !pub.includes('sound_model'), 'no public answer says anything about fingerprints');
  await raw('DELETE', `/api/admin/track/${id}`);
  check(!vecOf(id), 'deleting a track deletes its fingerprint');

  console.log('\nAdmin → Storage');
  browser = await pw.webkit.launch();
  for (const [w, hgt, scheme] of [[1280, 800, 'light'], [390, 844, 'dark']]) {
    const cx = await browser.newContext({ viewport: { width: w, height: hgt }, colorScheme: scheme });
    await cx.addCookies([{ name: 'site_s', value: site.session, url: site.base, httpOnly: true, sameSite: 'Lax' }]);
    const pg = await cx.newPage(), errors = [];
    pg.on('pageerror', e => errors.push(String(e)));
    await pg.goto(site.base + '/admin/storage');
    const card = pg.locator('.snd');
    await card.getByText(/^On\./).waitFor({ timeout: 20000 });
    const text = await card.innerText();
    check(/ha(s|ve) a fingerprint|ha(s|ve) (its|their) fingerprint/.test(text), `${w} px: the card says how many tracks have a fingerprint`, text.split('\n')[1]);
    check(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${w} px: nothing runs off the side`);
    check(!/\b(false|null|undefined|NaN)\b/.test(await pg.locator('main').innerText()), `${w} px: no “false”, “null”, “undefined” or “NaN” on the page`);
    await pg.screenshot({ path: join(dir, `storage-${w}.png`), fullPage: true });
    const other = scheme === 'light' ? 'dark' : 'light';
    await pg.emulateMedia({ colorScheme: other }); await pg.reload(); await card.getByText(/^On\./).waitFor({ timeout: 20000 }); await pg.screenshot({ path: join(dir, `storage-${w}-${other}.png`), fullPage: true }); await pg.emulateMedia({ colorScheme: scheme });
    if (w === 1280) {
      await card.getByRole('button', { name: /^Listen to the/ }).click();
      await card.getByText(/tracks have their fingerprint/).waitFor({ timeout: 180000 });
      const s2 = await state(), all = site.sql("SELECT id FROM tracks").map(t => t.id);
      check(all.every(t => s2.have.includes(t)), '“Listen to the … without” gives every track its fingerprint', `${s2.have.length} of ${all.length}`);
    }
    check(!errors.length, `${w} px: no script error`, errors[0]);
    await cx.close();
  }
  {
    const cx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await cx.addCookies([{ name: 'site_s', value: site.session, url: site.base, httpOnly: true, sameSite: 'Lax' }]);
    const pg = await cx.newPage();
    await pg.goto(site.base + '/admin/storage');
    await pg.locator('.snd').getByRole('button', { name: 'Remove the model' }).click();
    await pg.getByRole('button', { name: 'Remove', exact: true }).click();
    await pg.locator('.snd').getByText(/^Off\./).waitFor({ timeout: 20000 });
    await pg.screenshot({ path: join(dir, 'storage-off.png'), fullPage: true });
    await pg.setViewportSize({ width: 390, height: 844 }); await pg.reload(); await pg.locator('.snd').getByText(/^Off\./).waitFor({ timeout: 20000 }); await pg.screenshot({ path: join(dir, 'storage-off-390.png'), fullPage: true });
    check(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '390 px, switched off: nothing runs off the side');
    await pg.setViewportSize({ width: 1280, height: 800 });
    const s3 = await state();
    check(!s3.model.ready && s3.have.length > 0 && (await raw('GET', modelPath)).status === 404, 'removing the model takes its files away and keeps the fingerprints');
    check((await (await raw('GET', '/api/admin/all')).json()).storage_bytes < total, 'Storage no longer counts it');
    await pg.locator('.snd').getByRole('button', { name: /^Fetch the listening model/ }).click();
    await pg.locator('.snd').getByText(/^On\./).waitFor({ timeout: 60000 });
    check((await state()).model.ready, 'the button on the page fetches it again');
    await cx.close();
  }
  console.log(`\nscreenshots: ${dir}`);
} catch (e) { bad++; console.error(e); } finally {
  await browser?.close().catch(() => {});
  await site.stop(); hubServer.close(); hubServer.closeAllConnections?.();
}
console.log(`\n${count - bad} of ${count} checks passed`);
process.exit(bad ? 1 : 0);
