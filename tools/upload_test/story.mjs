/* Story video (Share in a track's row → Story video…): a part of a track as an upright video, made in the browser
   (static/story.js). A local site, a real upload, then the dialog in WebKit and Chromium, on a laptop (dark) and at
   390 px (light), and signed out as a visitor. It checks that the part read from the site's MP3 starts where it should (the test sound changes its
   pitch at 20 s), the dialog and its choices, and, where the browser can encode video, the file itself with ffprobe:
   H.264 in 1080 × 1920, AAC, as long as the part. A browser that cannot (Playwright's Chromium has no H.264) must say so.
     PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/story.mjs   (SHOTS=<folder> also saves pictures and the videos)
   Needs wrangler, ffmpeg with ffprobe, and playwright-core with its browsers. */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startSite, press } from './site.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const dir = mkdtempSync(join(tmpdir(), 'mycel-story-')), shots = process.env.SHOTS && resolve(process.env.SHOTS);
if (shots) mkdirSync(shots, { recursive: true });
let n = 0, bad = 0;
const check = (ok, what, more = '') => { n++; if (!ok) bad++; console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : more); };
const made = [];
const site = await startSite(dir);
const TITLE = 'Fruiting Body';
/* 40 s: a quiet 440 Hz, and from 20 s on a loud 880 Hz. Each upload gets its own length, so the site takes it as new. */
const sound = (path, extra) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', '-f', 'lavfi', '-i',
  `aevalsrc=if(lt(t\\,20)\\,0.2*sin(2*PI*440*t)\\,0.6*sin(2*PI*880*t))|if(lt(t\\,20)\\,0.2*sin(2*PI*440*t)\\,0.6*sin(2*PI*880*t)):s=44100:d=${40 + extra}`, '-c:a', 'pcm_s16le', path]); if (r.status) throw new Error(String(r.stderr)); return path; };
try {
  let k = 0;
  for (const engine of ['webkit', 'chromium']) {
    const browser = await pw[engine].launch(engine === 'chromium' ? { channel: 'chromium' } : {});
    for (const [sz, vp, theme] of [['laptop', { width: 1280, height: 800 }, 'dark'], ['phone', { width: 390, height: 844 }, 'light']]) {
      const at = `${engine} ${sz}`, file = sound(join(dir, `sound ${++k}.wav`), k / 10);
      const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, hasTouch: sz === 'phone' });
      await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.front, httpOnly: true, sameSite: 'Lax' }]);
      await ctx.addInitScript(t => { try { localStorage.setItem('site.theme', JSON.stringify(t)); } catch {} }, theme);
      const page = await ctx.newPage(), errs = [];
      page.on('pageerror', e => errs.push(String(e)));
      const click = async sel => { const l = page.locator(sel).first(); await l.waitFor(); await press(l, 4000); };
      await page.goto(site.front + '/admin/releases'); await page.waitForSelector('.sec');
      await page.evaluate(() => document.body.append(Object.assign(document.createElement('input'), { type: 'file', id: 'test-file', hidden: true })));
      await page.setInputFiles('#test-file', file);
      const up = await page.evaluate(async folder => {
        const E = await upLoad(), j = new E.Queue({ atOnce: 1 }).add(document.getElementById('test-file').files[0], { known: 'new', folder });
        await j.finished; return { state: j.state, id: j.result?.id, error: j.error?.message };
      }, 'Story ' + k);
      if (!up.id) { check(false, `${at}: the upload`, JSON.stringify(up)); await ctx.close(); continue; }
      await site.api('POST', '/api/admin/track/' + up.id, { title: TITLE });
      const slug = (await (await fetch(site.front + '/api/site', { headers: { cookie: 'site_s=' + site.session } })).json()).playlists.find(p => p.title === 'Story ' + k)?.slug;
      await page.evaluate(async s => { await loadSite(); S.edit = true; go('/p/' + s); }, slug);

      // the part of the MP3: asked for from 18 s, the pitch must change 2 s in
      const cut = await page.evaluate(async id => {
        const M = await import('/static/story.js'), t = (await api('admin/all', undefined, 'GET')).tracks.find(x => x.id === id);
        const b = await M.storyAudio('/media/s/' + id, { start: 18, len: 5, duration: t.duration }), d = b.getChannelData(0), win = 480;
        const cross = i => { let c = 0; for (let j = i + 1; j < i + win; j++) if ((d[j - 1] < 0) !== (d[j] < 0)) c++; return c; };
        let turn = -1; for (let i = 0; i + win < d.length; i += 48) if (cross(i) > 13) { turn = (i + win / 2) / b.sampleRate; break; }   // 10 ms: 440 Hz crosses 9 times, 880 Hz 18 times
        return { turn, secs: b.duration, rate: b.sampleRate, way: await M.storyWays() };
      }, up.id);
      check(Math.abs(cut.turn - 2) < 0.08 && Math.abs(cut.secs - 5) < 0.01 && cut.rate === 48000, `${at}: the part read from the MP3 starts where it was asked for`, JSON.stringify(cut));

      await click(`.row[data-tid="${up.id}"] button[aria-haspopup="menu"]`);
      await click('[role="menuitem"]:has-text("Story video")');
      await page.waitForSelector('.dlg.story .story-pick');
      await page.waitForTimeout(300);
      const words = await page.locator('#modal .dlg').innerText();
      check(words.includes(TITLE) && /made on this device/.test(words) && /0:10 to 0:40 of 0:40/.test(words), `${at}: the dialog names the track and starts at the loudest 30 seconds`, words);
      const fit = await page.evaluate(() => { const r = document.querySelector('#modal .sheet').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1; });
      check(fit, `${at}: the dialog fits the screen`);
      const drawn = await page.evaluate(async () => { const c = document.querySelector('canvas.story-cv'), g = c.getContext('2d'), px = (x, y) => g.getImageData(x, y, 1, 1).data.join();
        const p = document.querySelector('canvas.story-pick'), q = p.getContext('2d').getImageData(0, 0, p.width, p.height).data; let ink = 0; for (let i = 3; i < q.length; i += 4) if (q[i]) ink++;
        const sq = g.getImageData(120, 240, 840, 840).data, seen = new Set(); for (let i = 0; i < sq.length; i += 4 * 997) seen.add(sq[i] + ',' + sq[i + 1] + ',' + sq[i + 2]);
        return { cover: seen.size > 2 && await document.querySelector('.story .story-row .btn').innerText === 'Listen', bars: [...Array(840)].some((_, i) => px(120 + i, 1360) !== px(20, 20)), pick: ink > 500 }; });
      check(drawn.cover && drawn.bars && drawn.pick, `${at}: the preview shows a picture as the cover and the bars, the waveform to choose on is drawn, and Listen is there`, JSON.stringify(drawn));
      await click('.story .seg button[data-len="15"]');
      check(/0:10 to 0:25 of 0:40/.test(await page.locator('.story-say').innerText()), `${at}: 15 s shortens the part`, await page.locator('.story-say').innerText());
      await page.locator('.story-pick').focus();
      for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowRight');
      check(/0:20 to 0:35 of 0:40/.test(await page.locator('.story-say').innerText()) && await page.locator('.story-pick').getAttribute('aria-valuenow') === '20', `${at}: the arrow keys move the part a second at a time`, await page.locator('.story-say').innerText());
      await page.locator('.story-pick').scrollIntoViewIfNeeded(); await page.waitForTimeout(200);
      const box = await page.locator('.story-pick').boundingBox();
      await page.mouse.move(box.x + box.width * .1, box.y + 20); await page.mouse.down(); await page.mouse.move(box.x + box.width * .99, box.y + 20, { steps: 5 }); await page.mouse.up();
      if (!/0:25 to 0:40/.test(await page.locator('.story-say').innerText())) {   // WebKit under Playwright now and then gives the mouse to <html> (see press() in site.mjs): then the same drag from inside the page
        console.log('  (the drag was caught by the page; made from inside it)');
        await page.evaluate(([x0, x1, y]) => { const c = document.querySelector('.story-pick'), ev = (t, x) => c.dispatchEvent(new PointerEvent(t, { clientX: x, clientY: y, pointerId: 1, bubbles: true })); ev('pointerdown', x0); ev('pointermove', (x0 + x1) / 2); ev('pointermove', x1); ev('pointerup', x1); },
          [box.x + box.width * .1, box.x + box.width * .99, box.y + 20]);
      }
      check(/0:25 to 0:40 of 0:40/.test(await page.locator('.story-say').innerText()), `${at}: dragging moves it, and it stops at the end of the track`, await page.locator('.story-say').innerText());
      if (shots) await page.screenshot({ path: join(shots, `${engine}-${sz}-story-choose.png`) });

      if (!cut.way) {
        check(/can’t make videos/.test(await page.locator('.story .msg.err').innerText()) && await page.locator('.story .dlg-btns .btn.solid').isDisabled(), `${at}: a browser that cannot encode video says so, and Make is off`);
        console.log(`  (${at}: this browser cannot encode H.264, so no video was made here)`);
      } else {
        await click('.story .dlg-btns .btn.solid');
        await page.waitForSelector('.story .story-bar');
        check(await page.locator('.story .dlg-btns .btn').innerText() === 'Stop', `${at}: while it runs there is a bar and Stop`);
        await page.waitForSelector('video.story-cv', { timeout: 180000 });
        if (shots) { await page.waitForTimeout(500); await page.screenshot({ path: join(shots, `${engine}-${sz}-story-done.png`) }); }
        const b64 = await page.evaluate(async () => { const b = new Uint8Array(await (await fetch(document.querySelector('video.story-cv').src)).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); });
        const out = join(shots || dir, `${engine}-${sz}-${cut.way}.mp4`); writeFileSync(out, Buffer.from(b64, 'base64')); made.push(out);
        const probe = JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', out], { encoding: 'utf8' }).stdout || '{}');
        const vs = probe.streams?.find(s => s.codec_type === 'video'), as = probe.streams?.find(s => s.codec_type === 'audio');
        check(vs?.codec_name === 'h264' && vs.width === 1080 && vs.height === 1920 && as?.codec_name === 'aac' && Math.abs(+probe.format.duration - 15) < 0.4 && Math.abs(+vs.duration - 15) < 0.4 && Math.abs(+as.duration - 15) < 0.4,
          `${at}: the video (${cut.way}) is H.264 in 1080 × 1920 with AAC sound, 15 s long`, JSON.stringify({ v: vs && [vs.codec_name, vs.width, vs.height, vs.duration, vs.avg_frame_rate], a: as && [as.codec_name, as.duration, as.sample_rate], f: probe.format?.duration }));
        const loud = spawnSync('ffmpeg', ['-v', 'info', '-nostdin', '-i', out, '-af', 'volumedetect', '-vn', '-f', 'null', '-'], { encoding: 'utf8' }).stderr.match(/max_volume: (-?[\d.]+) dB/);
        check(loud && +loud[1] > -12, `${at}: its sound is the music, not silence`, String(loud?.[0]));
        const ready = await page.locator('.story').innerText();
        check(/Your video is ready/i.test(ready) && /1080 × 1920/.test(ready) && await page.locator('.story a.btn[download]').count() === 1, `${at}: it can be saved, and says how long and how big it is`, ready);
        await click('.story .dlg-btns .btn:has-text("Another part")');
        check(await page.locator('.story-pick').isVisible() && await page.locator('video.story-cv').count() === 0, `${at}: Another part leads back to choosing`);
      }
      const txt = await page.evaluate(() => document.body.innerText);
      check(!/\b(undefined|NaN|null|false)\b/.test(txt) && !errs.length, `${at}: no stray words, no errors`, errs.join());
      await page.keyboard.press('Escape');
      check(await page.locator('#modal').isHidden(), `${at}: Escape closes it`);

      /* a visitor, signed out: not on a release that is only for people with its link, but on a public one, and a
         track shorter than a minute can be taken whole */
      if (sz === 'phone') {
        const pid = (await (await fetch(site.front + '/api/site', { headers: { cookie: 'site_s=' + site.session } })).json()).playlists.find(p => p.slug === slug).id;
        const anon = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, hasTouch: true }), v = await anon.newPage(), verrs = [];
        v.on('pageerror', e => verrs.push(String(e)));
        const tap = async sel => { const l = v.locator(sel).first(); await l.waitFor(); await press(l, 4000); };
        await site.api('POST', '/api/admin/playlist/' + pid, { visibility: 'unlisted' });
        await v.goto(site.front + '/p/' + slug); await tap(`.row[data-tid="${up.id}"] button[title="Details"]`); await v.waitForSelector('#modal h2');
        check(await v.locator('#modal').innerText().then(t => t.includes(TITLE)) && await v.locator('#modal button:has-text("Story video")').count() === 0 && await v.locator('.row button[aria-haspopup="menu"]').count() === 0, `${at}, a visitor: no story video on a release that is not public`);
        await site.api('POST', '/api/admin/playlist/' + pid, { visibility: 'public' });
        await v.goto(site.front + '/p/' + slug); await tap(`.row[data-tid="${up.id}"] button[aria-haspopup="menu"]`);
        await tap('[role="menuitem"]:has-text("Story video")'); await v.waitForSelector('.dlg.story .story-pick'); await v.waitForTimeout(300);
        const lens = await v.locator('.story .seg button').allInnerTexts();
        check(await v.locator('canvas.story-zoom').count() === 0, `${at}, a visitor: a short track has no close-up`);
        check(lens.join('|') === '15 s|30 s|All of it, 40 s', `${at}, a visitor: on a public release the dialog opens, and a 40 s track can be taken whole`, lens.join('|'));
        if (shots) await v.screenshot({ path: join(shots, `${engine}-visitor-story-choose.png`) });
        if (cut.way) {
          await tap('.story .seg button[data-len="40"]'); await tap('.story .dlg-btns .btn.solid');
          await v.waitForSelector('video.story-cv', { timeout: 240000 });
          const b64 = await v.evaluate(async () => { const b = new Uint8Array(await (await fetch(document.querySelector('video.story-cv').src)).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); });
          const out = join(shots || dir, `${engine}-visitor-${cut.way}.mp4`); writeFileSync(out, Buffer.from(b64, 'base64')); made.push(out);
          const probe = JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', out], { encoding: 'utf8' }).stdout || '{}');
          const vs = probe.streams?.find(x => x.codec_type === 'video'), as = probe.streams?.find(x => x.codec_type === 'audio');
          check(vs?.codec_name === 'h264' && vs.width === 1080 && as?.codec_name === 'aac' && Math.abs(+vs.duration - 40) < 0.4 && Math.abs(+as.duration - 40) < 0.4, `${at}, a visitor: the whole track as a video, 40 s`, JSON.stringify({ v: vs?.duration, a: as?.duration }));
        }
        const vt = await v.evaluate(() => document.body.innerText);
        check(!/\b(undefined|NaN|null|false)\b/.test(vt) && !verrs.length, `${at}, a visitor: no stray words, no errors`, verrs.join());
        await anon.close();
      }
      await ctx.close();
    }
    /* a mix: one long file. A visitor finds the button on its page too, and a part far into a 20-minute file starts
       where it should (the pitch changes at 1000 s) */
    if (engine === 'webkit') {
      const at = 'webkit, a mix', file = join(dir, 'mix.wav');
      const r = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', '-f', 'lavfi', '-i', 'aevalsrc=if(lt(t\\,1000)\\,0.2*sin(2*PI*440*t)\\,0.6*sin(2*PI*880*t)):s=44100:d=1200', '-c:a', 'pcm_s16le', file]); if (r.status) throw new Error(String(r.stderr));
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
      await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.front, httpOnly: true, sameSite: 'Lax' }]);
      const page = await ctx.newPage();
      await page.goto(site.front + '/admin/releases'); await page.waitForSelector('.sec');
      await page.evaluate(() => document.body.append(Object.assign(document.createElement('input'), { type: 'file', id: 'test-file', hidden: true })));
      await page.setInputFiles('#test-file', file);
      const up = await page.evaluate(async () => { const E = await upLoad(), j = new E.Queue({ atOnce: 1 }).add(document.getElementById('test-file').files[0], { known: 'new', folder: 'Story mix' }); await j.finished; return { id: j.result?.id, error: j.error?.message }; });
      await ctx.close();
      if (!up.id) check(false, `${at}: the upload`, JSON.stringify(up));
      else {
        const pl = (await (await fetch(site.front + '/api/site', { headers: { cookie: 'site_s=' + site.session } })).json()).playlists.find(p => p.title === 'Story mix');
        await site.api('POST', '/api/admin/playlist/' + pl.id, { kind: 'mix', visibility: 'public', tracklist: '00:00 First – One\n05:00 Second – Two\n16:00 Third – Three' });
        const anon = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true }), v = await anon.newPage();
        const tap = async sel => { const l = v.locator(sel).first(); await l.waitFor(); await press(l, 4000); };
        await v.goto(site.front + '/p/' + pl.slug); await tap(`.row[data-tid="${up.id}"] button[aria-haspopup="menu"]`);
        await tap('[role="menuitem"]:has-text("Story video")'); await v.waitForSelector('.dlg.story .story-pick'); await v.waitForTimeout(300);
        const kind = await v.evaluate(s => S.site.playlists.find(p => p.slug === s)?.kind, pl.slug), words = await v.locator('.story').innerText();
        check(kind === 'mix' && (await v.locator('.story .seg button').allInnerTexts()).join('|') === '15 s|30 s|60 s' && /16:40 to 17:10 of 20:00/.test(words), `${at}: a visitor opens it on a public mix, at the loudest part`, kind + ' ' + words);
        const shotBox = await v.locator('.story-shot .story-cv').boundingBox(), mainBox = await v.locator('.story-main').boundingBox();
        check(/Third – Three/.test(await v.locator('.story .dd').innerText()) && Math.abs((shotBox.x + shotBox.width / 2) - (mainBox.x + mainBox.width / 2)) < 2, `${at}: the tracklist names the chapter the part starts in, and on a phone the preview is in the middle`);
        // the close-up: a long file has one, drawn from the sound once that is read, and dragging it moves the part by the second
        const fineRead = v.waitForResponse(r => r.url().includes('/media/s/') && r.status() === 206 && +r.headers()['content-length'] > 1e6, { timeout: 15000 }).then(() => true, () => false);
        check(await v.locator('canvas.story-zoom').isVisible() && await v.locator('.story-pick.mini').count() === 1, `${at}: a long file shows a close-up under the whole waveform`);
        check(await fineRead, `${at}: the sound of the close-up is read from the site`);
        await v.waitForTimeout(1500);
        if (shots) await v.screenshot({ path: join(shots, 'webkit-mix-story-choose.png') });
        await v.evaluate(() => { const c = document.querySelector('.story-zoom'), r = c.getBoundingClientRect(), ev = (t, x) => c.dispatchEvent(new PointerEvent(t, { clientX: x, clientY: r.top + 20, pointerId: 1, bubbles: true }));
          ev('pointerdown', r.left + r.width * .8); ev('pointermove', r.left + r.width * .6); ev('pointermove', r.left + r.width * .8 - r.width / 3 - r.width / 90 * 7); ev('pointerup', 0); });
        check(/17:17 to 17:47 of 20:00/.test(await v.locator('.story-say').innerText()), `${at}: dragging the close-up a third and seven seconds to the left moves the part 37 s on`, await v.locator('.story-say').innerText());
        await tap('.story .dd'); await tap('.dd-rows [role="option"]:has-text("Second – Two"), .dd-rows :text("Second – Two")');
        check(/5:00 to 5:30 of 20:00/.test(await v.locator('.story-say').innerText()), `${at}: choosing a track of the tracklist jumps to its start`, await v.locator('.story-say').innerText());
        // opened while the mix plays: the part starts where the listener is
        await v.keyboard.press('Escape'); await v.waitForTimeout(200);
        await tap(`.row[data-tid="${up.id}"]`);
        await v.waitForFunction(() => P.E.time > .3, null, { timeout: 15000 }).catch(() => {});
        await v.evaluate(() => P.E.seek(300)); await v.waitForFunction(() => P.E.time >= 300, null, { timeout: 15000 }).catch(() => {});
        await tap(`.row[data-tid="${up.id}"] button[aria-haspopup="menu"]`); await tap('[role="menuitem"]:has-text("Story video")'); await v.waitForSelector('.dlg.story .story-pick');
        check(/^5:0\d to 5:3\d of 20:00/.test(await v.locator('.story-say').innerText()), `${at}: opened while it plays, the part starts where the listener is`, await v.locator('.story-say').innerText());
        const cut = await v.evaluate(async id => {
          const M = await import('/static/story.js'), b = await M.storyAudio('/media/s/' + id, { start: 998, len: 5, duration: 1200 }), d = b.getChannelData(0), win = 480;
          const cross = i => { let c = 0; for (let j = i + 1; j < i + win; j++) if ((d[j - 1] < 0) !== (d[j] < 0)) c++; return c; };
          let turn = -1; for (let i = 0; i + win < d.length; i += 48) if (cross(i) > 13) { turn = (i + win / 2) / b.sampleRate; break; }
          return { turn, secs: b.duration };
        }, up.id);
        check(Math.abs(cut.turn - 2) < 0.08 && Math.abs(cut.secs - 5) < 0.01, `${at}: a part 1000 s into the file starts where it was asked for`, JSON.stringify(cut));
        await anon.close();
      }
    }
    await browser.close();
  }
} finally { await site.stop(); if (!shots) rmSync(dir, { recursive: true, force: true }); }
if (made.length) console.log('\nvideos:', made.join('\n        '));
console.log(`\n${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
