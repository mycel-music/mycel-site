/* The level feed (looks/base.js): every design gets how loud the music is now, read from the playing track's waveform
   (the peaks the page has for the player's bar) at the playing position, never from the sound. Checked in Chromium:
   1. on a bare page with base.js and Signal's script, an audio element that really plays and a known waveform: the
      state carries level and level_slow, level follows the waveform (quick up, slower down), level_slow lags behind,
      both are 0 without a waveform and when paused, and nothing makes an audio context or touches the audio graph;
      Signal's figure breathes and is never drawn larger than it is; frame times with the CPU slowed 4× (a phone);
   2. on a local site: the player's audio element answers the playing track's waveform (player.js, mycelPeaks).
   Run: PLAYWRIGHT=<folder of playwright-core> TEST_PORT=<n> node tools/upload_test/level.mjs */
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { startSite, root } from './site.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const dir = mkdtempSync(join(tmpdir(), 'mycel-level-'));
let n = 0, bad = 0, site, browser;
const check = (ok, what, more = '') => { n++; if (!ok) bad++; console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : more); };
const src = f => readFileSync(join(root, 'public/static', f), 'utf8');

try {
  browser = await pw.chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  console.log('1. the feed, on a bare page');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }), pg = await ctx.newPage(), errs = [];
  pg.on('pageerror', e => errs.push(e.message));
  /* a watch on Web Audio, before anything else runs: any audio context or media source made is counted */
  const watch = () => pg.evaluate(() => {
    window.__audioGraph = 0;
    const m = window.AudioContext?.prototype; if (m) for (const k of ['createMediaElementSource', 'createAnalyser']) { const f = m[k]; m[k] = function (...a) { window.__audioGraph++; return f.apply(this, a); }; }
    for (const C of ['AudioContext', 'webkitAudioContext']) if (window[C]) { const O = window[C]; window[C] = function (...a) { window.__audioGraph++; return new O(...a); }; }
  });
  await pg.setContent(`<!doctype html><html data-look="signal" data-look-key="7" data-theme="light"><head><style>:root{--acc:#b5502f;--fg:#222}</style></head>
    <body><div id="app"><div class="sg-fig" data-look-own="signal-figure" style="width:300px;overflow:visible"><canvas></canvas></div></div>
    <div id="player"><span id="pl-title">Low Tide</span><span id="pl-ctx">Test Artist – Open Sky</span></div></body></html>`);
  /* eight seconds of sound, made in the page; its waveform says: silent for the first half, full for the second */
  await pg.evaluate(() => {
    const rate = 8000, len = rate * 8, b = new ArrayBuffer(44 + len * 2), v = new DataView(b), w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF'); v.setUint32(4, 36 + len * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, len * 2, true);
    for (let i = 0; i < len; i++) v.setInt16(44 + i * 2, Math.sin(i / rate * 2 * Math.PI * 220) * 8000, true);
    const a = document.createElement('audio'); a.src = URL.createObjectURL(new Blob([b], { type: 'audio/wav' })); a.muted = true; document.body.append(a);
    window.__peaks = Array.from({ length: 600 }, (_, i) => i < 300 ? 0 : 100);
    a.mycelPeaks = () => window.__peaks;
  });
  await watch();
  await pg.addScriptTag({ content: src('looks/base.js') });
  await pg.addScriptTag({ content: src('looks/signal.js') });
  const now = () => pg.evaluate(() => ({ level: NaN, level_slow: NaN, ...window.mycelLook.now(), tf: document.querySelector('[data-look-own="signal-figure"] canvas').style.transform }));
  const audio = (f, ...a) => pg.evaluate(([f, a]) => { const el = document.querySelector('body > audio'); return f === 'play' ? el.play() : f === 'pause' ? el.pause() : (el.currentTime = a[0]); }, [f, a]);
  await pg.waitForFunction(() => document.querySelector('body > audio').readyState >= 1);
  await audio('seek', 1); await audio('play'); await pg.waitForTimeout(700);
  let s = await now();
  check(Number.isFinite(s.level) && Number.isFinite(s.level_slow), 'the state every design gets carries level and level_slow', JSON.stringify(Object.keys(s)));
  check(s.playing && s.level < .05, 'in the silent part of the waveform, the level is about 0', JSON.stringify({ p: s.p, level: s.level }));
  await audio('seek', 4.6); await pg.waitForTimeout(150);
  s = await now();
  check(s.level > .75, 'into the loud part, it rises within a moment (about 80 ms)', `${s.level.toFixed(3)} after 150 ms`);
  check(s.level_slow < .25 && s.level_slow > 0, 'level_slow lags behind (about 2 s)', s.level_slow.toFixed(3));
  await pg.waitForTimeout(2000); s = await now();
  check(s.level > .97 && s.level_slow > .6, 'held loud, both come up to it', `${s.level.toFixed(3)} ${s.level_slow.toFixed(3)}`);
  check(/^scale\(0\.9[5-9]|^scale\(1(\.0+)?\)$|^$/.test(s.tf) && s.tf !== '', 'Signal’s figure breathes with it, never larger than drawn', s.tf);
  await audio('seek', 1); await pg.waitForTimeout(110);
  const fall = (await now()).level;
  check(fall > .2 && fall < .85, 'back in the quiet part, it falls more slowly than it rose (about 300 ms)', fall.toFixed(3));
  await pg.waitForTimeout(1200);
  check((await now()).level < .05, 'and then is about 0 again', (await now()).level.toFixed(3));
  /* the waveform at a known point between two of its values: read between them */
  await pg.evaluate(() => { window.__peaks = [0, 100]; }); await audio('seek', 4); await pg.waitForTimeout(1500);
  s = await now();
  const want = Math.min(1, Math.max(0, s.p * 2 - .5));   // two points, each the middle of its half
  check(Math.abs(s.level - want) < .1, 'it follows the waveform between two of its points', `${s.level.toFixed(3)} at p ${s.p.toFixed(3)}, the waveform there ${want.toFixed(3)}`);
  await pg.evaluate(() => { document.querySelector('body > audio').mycelPeaks = () => null; }); await pg.waitForTimeout(300);
  s = await now();
  check(s.playing && s.level === 0 && s.level_slow === 0, 'a track without a waveform: both 0 while it plays (designs move with the position)', `${s.level} ${s.level_slow}`);
  await pg.evaluate(() => { document.querySelector('body > audio').mycelPeaks = () => window.__peaks; }); await pg.waitForTimeout(300);
  await audio('pause'); await pg.waitForTimeout(200); s = await now();
  check(!s.playing && s.level === 0 && s.tf === '', 'paused: 0, and the figure rests at its size', `${s.level} ${s.tf}`);

  /* frame times on a phone's slower CPU (4×), while it plays: base.js's feed and Signal's tick each frame */
  const cdp = await ctx.newCDPSession(pg); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await audio('seek', 4.2); await audio('play');
  const ft = await pg.evaluate(() => new Promise(done => { const gaps = []; let last = performance.now(), work = [];
    const L = window.mycelLook, orig = L.now; let t0 = 0;
    document.addEventListener('timeupdate', () => {}, true);
    const tick = () => { const t = performance.now(); gaps.push(t - last); last = t; if (gaps.length < 180) requestAnimationFrame(tick); else done({ gaps }); };
    requestAnimationFrame(tick); }));
  const g = ft.gaps.slice(5).sort((a, b) => a - b), q = f => g[Math.floor(f * (g.length - 1))].toFixed(1);
  const cost = await pg.evaluate(() => { const a = document.querySelector('body > audio'); const t = performance.now(); for (let i = 0; i < 200; i++) a.dispatchEvent(new Event('seeked')); return (performance.now() - t) / 200; });
  console.log(`  info CPU slowed 4×: frames every ${q(.5)} ms (median), ${q(.95)} ms (95th percentile); one feed with Signal's tick: ${cost.toFixed(2)} ms`);
  check(+q(.5) < 34, 'with the CPU slowed 4×, the page still draws at least 30 frames a second while it plays', `median ${q(.5)} ms`);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  check(await pg.evaluate(() => window.__audioGraph) === 0, 'nothing made an audio context or touched the audio graph', String(await pg.evaluate(() => window.__audioGraph)));
  check(!errs.length, 'no page errors', errs.join('; '));
  await ctx.close();

  console.log('\n2. on a site: the player answers the playing track’s waveform');
  site = await startSite(dir);
  site.sql(`INSERT INTO playlists(id,slug,title,kind,visibility,download,links,date,created,updated) VALUES ('pb','open-sky','Open Sky','release','public','off','[]','2026-05',1,1);
    INSERT INTO tracks(id,title,links,duration,lossless,flac_size,mp3_size,peaks,created,updated) VALUES ('k1','First Light','[]',200,1,9,9,'[10,20,30,40]',1,1);
    INSERT INTO playlist_tracks(playlist_id,track_id,pos) VALUES ('pb','k1',1)`);
  const c2 = await browser.newContext(), p2 = await c2.newPage(), e2 = [];
  p2.on('pageerror', e => e2.push(e.message));
  await p2.goto(site.front + '/p/open-sky'); await p2.waitForSelector('.pl-page');
  const got = await p2.evaluate(() => { const a = document.querySelector('body > audio'), before = typeof a?.mycelPeaks === 'function' ? a.mycelPeaks() : 'none';
    Q.list = S.pl.tracks; Q.i = 0; return { before, after: typeof a?.mycelPeaks === 'function' ? a.mycelPeaks() : 'none' }; });
  check(got.before === null && JSON.stringify(got.after) === '[10,20,30,40]', 'the player’s audio element answers the playing track’s waveform, and nothing before a track', JSON.stringify(got));
  check(!e2.length, 'site: no page errors', e2.join('; '));
  await c2.close();
} catch (e) { bad++; console.log('FAIL', e.stack || e); }
finally { await browser?.close(); await site?.stop(); rmSync(dir, { recursive: true, force: true }); }
console.log(`\n${n - bad} of ${n} checks passed${bad ? `, ${bad} failed` : ''}`);
process.exit(bad ? 1 : 0);
