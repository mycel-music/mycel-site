/* The player (public/static/player.js, and what app.js hands it): a fresh local site with two public releases of
   generated tones, played in WebKit and Chromium. Playing and pausing, seeking on the waveform, next and previous,
   keep playing into the next release, keep playing switched off, shuffle on and off, the keyboard, the lock screen, and
   the waveform wherever a track starts: its release's page, keep playing, a mix played from the home page's list.

   PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/player.mjs */
import { mkdtempSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { crc32 } from 'node:zlib';
import { startSite } from './site.mjs';
import { tone } from './files.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const dir = mkdtempSync(join(tmpdir(), 'mycel-player-'));
let bad = 0, count = 0;
const check = (ok, name, note = '') => { count++; if (!ok) bad++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${note ? `  (${note})` : ''}`); return !!ok; };
const ff = (...a) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...a]); if (r.status) throw new Error(String(r.stderr)); };

const SEC = 8, base = tone(join(dir, 'base.wav'), SEC, 44100, 'pcm_s16le');
const site = await startSite(dir);
const tool = async (method, path, body, ct) => {
  const r = await fetch(site.base + path, { method, headers: { authorization: 'Bearer ' + site.secrets.ADMIN_TOKEN, 'content-type': ct || 'application/json' }, body: Buffer.isBuffer(body) ? body : JSON.stringify(body) });
  if (!r.ok) throw new Error(path + ' ' + await r.text());
  return r.json();
};
const TITLES = ['One', 'Two', 'Three', 'Four', 'Five', 'The Mix'], ids = [];
const PEAKS = Array.from({ length: 600 }, (_, k) => 70 + Math.round(30 * Math.sin(k / 9) ** 2));   // a waveform as the upload stores it: 600 numbers, 0–100
for (const [i, title] of TITLES.entries()) {
  const id = 'pl' + i + 'track', mp3 = join(dir, `t${i}.mp3`);
  ff('-i', base, '-af', `volume=${(0.9 - i * 0.1).toFixed(1)}`, '-c:a', 'libmp3lame', '-b:a', '128k', mp3);
  const m = readFileSync(mp3);
  await tool('PUT', `/api/tool/put?key=audio/${id}.mp3`, m, 'audio/mpeg');
  await tool('POST', '/api/tool/track', { id, path: `pl/t${i}.wav`, fingerprint: 'pl' + i, title, bpm: 120, duration: SEC, peaks: PEAKS, mp3_crc: crc32(m), flac_crc: 0 });
  ids.push(id);
}
const newRel = async (title, tracks, date, kind = 'release') => {
  const p = await site.api('POST', '/api/admin/playlist', { kind, title });
  await site.api('POST', `/api/admin/playlist/${p.id}`, { visibility: 'public', download: 'none', title, date, tracks });
  return p;
};
const first = await newRel('First Release', ids.slice(0, 3), '2026-11-02'), second = await newRel('Second Release', ids.slice(3, 5), '2026-11-01');
const mix = await newRel('The Mix', ids.slice(5), '2026-10-01', 'mix');

/* the radio leaves the waveforms out and answers one track's on request, only for music this person may hear */
{
  const m = readFileSync(join(dir, 't0.mp3'));
  await tool('PUT', '/api/tool/put?key=audio/loosetrack.mp3', m, 'audio/mpeg');
  await tool('POST', '/api/tool/track', { id: 'loosetrack', path: 'pl/loose.wav', fingerprint: 'loose', title: 'Loose', duration: SEC, peaks: PEAKS, mp3_crc: crc32(m), flac_crc: 0 });
  const radio = await (await fetch(site.base + '/api/radio')).json(), one = await fetch(site.base + '/api/radio?peaks=' + ids[0]);
  check(radio.playlists.length === 3 && radio.playlists.every(p => p.tracks.every(t => !('peaks' in t))), 'the radio lists the public music without waveforms');
  check(one.ok && (await one.json()).peaks?.length === 600, 'and gives a public track\'s waveform when asked');
  check((await fetch(site.base + '/api/radio?peaks=loosetrack')).status === 404, 'but not the waveform of a track that is in no public release');
}

try {
  for (const engine of ['webkit', 'chromium']) {
    console.log(engine);
    const br = engine === 'chromium' ? await pw.chromium.launch({ channel: 'chromium', args: ['--autoplay-policy=no-user-gesture-required'] }) : await pw[engine].launch();
    const pg = await br.newPage({ viewport: { width: 1280, height: 800 } }), errs = [];
    pg.on('pageerror', e => errs.push(String(e)));
    const st = () => pg.evaluate(() => ({ t: P.A.currentTime, paused: P.E.paused, title: document.querySelector('#pl-title').textContent, id: P.cur()?.id, n: P.Q.list.length, i: P.Q.i,
      icon: document.querySelector('#pl-play').dataset.icon, label: document.querySelector('#pl-play').getAttribute('aria-label'), hidden: document.querySelector('#player').hidden,
      go: document.querySelector('#pl-go').getAttribute('aria-pressed'), shuf: document.querySelector('#pl-shuf').getAttribute('aria-pressed'),
      cur: document.querySelector('#pl-cur').textContent, dur: document.querySelector('#pl-dur').textContent, on: document.querySelector('.row.on')?.dataset.tid || '',
      ls: navigator.mediaSession?.metadata ? navigator.mediaSession.metadata.title + ' / ' + navigator.mediaSession.metadata.album : '' }));
    const until = async (f, ms = 8000) => { const t0 = Date.now(); for (;;) { const s = await st(); if (f(s)) return s; if (Date.now() - t0 > ms) return s; await pg.waitForTimeout(100); } };
    /* the waveform the bar draws: the track's peaks, and bars reaching above the thin line a track without them gets */
    const wave = () => pg.evaluate(() => { const c = document.querySelector('#wave'), g = c.getContext('2d'), y = Math.round(c.height * .3);
      return { n: P.cur()?.peaks?.length || 0, tall: [...g.getImageData(0, y, c.width, 1).data].some((v, k) => k % 4 === 3 && v > 0) }; });
    const waved = async () => { const t0 = Date.now(); let w; do { w = await wave(); if (w.n && w.tall) break; await pg.waitForTimeout(100); } while (Date.now() - t0 < 4000); return w; };
    const seekTo = async part => { const b = await pg.locator('#wave').boundingBox(); await pg.mouse.click(b.x + b.width * part, b.y + b.height / 2); };

    await pg.goto(`${site.base}/p/${first.slug}`); await pg.waitForSelector(`.row[data-tid="${ids[0]}"]`);
    let s = await st();
    check(s.hidden && typeof (await pg.evaluate(() => typeof mycelPlayer)) === 'string', 'before anything plays the bar is hidden, and the player is its own file');
    await pg.click(`.row[data-tid="${ids[0]}"]`);
    s = await until(x => x.t > .5);
    check(!s.hidden && s.t > .5 && !s.paused && s.title === 'One' && s.id === ids[0] && s.n === 3, 'a click on a track starts it: the bar shows, the sound moves, the release is the queue', JSON.stringify(s));
    check(s.icon === 'pause' && s.label === 'Pause' && s.on === ids[0], 'the button shows pause and the row is marked', `${s.icon} ${s.label} ${s.on}`);
    check(s.dur === '0:08' && /^0:0\d$/.test(s.cur), 'the time shows where it is and how long the track is', `${s.cur} / ${s.dur}`);
    let w = await waved();
    check(w.n === 600 && w.tall, 'on a release\'s page the bar draws the track\'s waveform', JSON.stringify(w));
    check(/^One \/ First Release$/.test(s.ls) || !s.ls && engine === 'webkit', 'the lock screen gets title and release', s.ls || 'no media session here');

    await pg.click('#pl-play'); s = await until(x => x.paused);
    const at = s.t; await pg.waitForTimeout(500); s = await st();
    check(s.paused && s.icon === 'play' && s.label === 'Play' && Math.abs(s.t - at) < .05, 'pause stops it and the button shows play', JSON.stringify(s));

    await seekTo(.5); s = await until(x => Math.abs(x.t - SEC / 2) < .6, 3000);
    check(Math.abs(s.t - SEC / 2) < .6 && s.paused, 'a click in the middle of the waveform goes to the middle, still paused', s.t.toFixed(2));
    const b = await pg.locator('#wave').boundingBox();
    await pg.mouse.move(b.x + b.width * .2, b.y + b.height / 2); await pg.mouse.down(); await pg.mouse.move(b.x + b.width * .5, b.y + b.height / 2, { steps: 5 }); await pg.mouse.move(b.x + b.width * .75, b.y + b.height / 2, { steps: 5 }); await pg.mouse.up();
    s = await until(x => Math.abs(x.t - SEC * .75) < .6, 3000);
    check(Math.abs(s.t - SEC * .75) < .6, 'dragging along the waveform follows the pointer', s.t.toFixed(2));

    await pg.keyboard.press('Space'); s = await until(x => !x.paused, 3000);
    check(!s.paused, 'the space bar plays');
    await pg.click('#pl-next'); s = await until(x => x.id === ids[1] && x.t > .2);
    check(s.id === ids[1] && s.title === 'Two' && !s.paused && s.on === ids[1], 'next goes to the second track', JSON.stringify(s));
    await pg.click('#pl-prev'); s = await until(x => x.id === ids[0] && x.t > .2);
    check(s.id === ids[0], 'previous, early in a track, goes to the track before');
    await seekTo(.6); await pg.waitForTimeout(300); await pg.click('#pl-prev'); s = await until(x => x.t < 1, 3000);
    check(s.id === ids[0] && s.t < 1.5, 'previous, later in a track, starts that track again', s.t.toFixed(2));

    /* the end of a track, the end of a release */
    await seekTo(.93); s = await until(x => x.id === ids[1], 6000);
    check(s.id === ids[1] && !s.paused, 'a track that ends is followed by the next one');
    await pg.click(`.row[data-tid="${ids[2]}"]`); await until(x => x.id === ids[2] && x.t > .2);
    await pg.waitForTimeout(1700);   // the player ignores a second ending within a second and a half of the first (its iPhone guard)
    s = await st(); check(s.go === 'true', 'keep playing is on at the start');
    await seekTo(.93); s = await until(x => x.id === ids[3], 8000);
    check(s.id === ids[3] && s.title === 'Four' && !s.paused && s.n === 2, 'keep playing: after the last track the next release starts', JSON.stringify(s));
    check(/Keep playing: Second Release/.test(await pg.locator('#toast').textContent()), 'and says so');
    w = await waved();
    check(w.n === 600 && w.tall, 'the track keep playing brought draws its waveform too', JSON.stringify(w));

    await pg.click('#pl-go'); s = await st();
    check(s.go === 'false' && /is off/.test(await pg.getAttribute('#pl-go', 'title')), 'keep playing can be switched off, and the button says what that means');
    await pg.click('#pl-next'); await until(x => x.id === ids[4] && x.t > .2); await pg.waitForTimeout(1700); await seekTo(.93);
    await pg.waitForTimeout(2500); s = await st();
    check(s.id === ids[4] && s.paused, 'with keep playing off the music stops at the end of the release', JSON.stringify(s));
    await pg.click('#pl-go');

    /* shuffle */
    await pg.click('#pl-play'); await until(x => !x.paused, 3000);
    await pg.click('#pl-shuf'); s = await until(x => x.n === 5, 4000);
    const list = await pg.evaluate(() => P.Q.list.map(t => t.id));
    check(s.shuf === 'true' && s.n === 5 && new Set(list).size === 5 && list[0] === ids[4] && s.id === ids[4], 'shuffle: every track of the site once, the one that plays stays first', list.join(' '));
    check(await pg.evaluate(() => localStorage.getItem('pmShuf') ?? JSON.stringify(Object.entries(localStorage).filter(([k]) => /shuf/i.test(k)))) !== '[]', 'shuffle is remembered in this browser');
    await pg.click('#pl-next'); s = await until(x => x.id === list[1] && x.t > .2);
    check(s.id === list[1] && !s.paused, 'next plays the next one of the shuffled list');
    await pg.click('#pl-shuf'); s = await until(x => x.shuf === 'false' && x.n !== 5, 4000);
    check(s.shuf === 'false' && (s.n === 3 || s.n === 2) && s.id === list[1], 'shuffle off: the queue is the release of the track that plays', JSON.stringify(s));

    /* a mix played from the home page's list (Mixes & Live) comes from the radio, which leaves the waveforms out: the
       player asks for it (a pilot artist saw a flat line here, and the waveform on the mix's own page) */
    await pg.goto(site.base + '/'); await pg.waitForSelector(`#mixes .row[data-tid="${ids[5]}"]`);
    await pg.click(`#mixes .row[data-tid="${ids[5]}"]`); s = await until(x => x.id === ids[5] && x.t > .2);
    check(s.id === ids[5] && !s.paused && s.title === 'The Mix', 'a click on a mix in the home page\'s list plays it', JSON.stringify(s));
    w = await waved();
    check(w.n === 600 && w.tall, 'and the bar draws the mix\'s waveform, as on the mix\'s own page', JSON.stringify(w));
    check(await pg.locator('#mixes .sec-t b').textContent() === 'Mixes & Live', 'the section is called Mixes & Live');

    /* while a file loads, Safari can say its length is Infinity: a click on the waveform then used to seek to Infinity,
       which throws ("The provided value is non-finite") and goes nowhere. Made to happen here on purpose */
    await pg.evaluate(() => Object.defineProperty(P.A, 'duration', { configurable: true, get: () => Infinity }));
    const before = errs.length;
    await seekTo(.5); s = await until(x => Math.abs(x.t - SEC / 2) < .6, 3000);
    check(errs.length === before && Math.abs(s.t - SEC / 2) < .6 && s.dur === '0:08', 'a length of Infinity: the click still goes to the middle, by the length the page knows, without an error', `${s.t.toFixed(2)} ${s.dur} ${errs.slice(before).join(' | ')}`);
    await pg.evaluate(() => delete P.A.duration);

    check(!errs.length, 'no errors on the page', errs.join(' | '));
    await br.close();
  }
} catch (e) { bad++; console.log('  FAIL', e.stack); }
site.stop();
console.log(`\nRESULT: ${bad ? `${bad} of ${count} checks FAILED` : `all ${count} checks as expected`}`);
process.exit(bad ? 1 : 0);
