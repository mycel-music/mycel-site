/* The Share menu of a track's row (shareBtn() in app.js) and the link that opens a release at a track (?play=<track>).
   A local site with one release of fourteen tracks, in WebKit and Chromium: what the menu offers a visitor, the artist, a
   superfan and team members with and without the right to share, on every visibility; the keyboard; the copied address
   and where it leads; and the row itself at 320, 375, 390 and 1280 px with a long title.
     PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/share.mjs   (SHOTS=<folder> also saves pictures)
   Needs wrangler, ffmpeg, and playwright-core with its browsers. */
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startSite, press } from './site.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const dir = mkdtempSync(join(tmpdir(), 'mycel-share-')), shots = process.env.SHOTS && resolve(process.env.SHOTS);
if (shots) mkdirSync(shots, { recursive: true });
let n = 0, bad = 0;
const check = (ok, what, more = '') => { n++; if (!ok) bad++; console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : more); };
const site = await startSite(dir);
const LONG = 'A Very Long Title About Threads Growing Slowly Under The Forest Floor', N = 14;
const cookie = tok => ({ name: 'site_s', value: tok, url: site.front, httpOnly: true, sameSite: 'Lax' });
const signin = async link => { const r = await fetch(site.base + '/api/signin', { method: 'POST', headers: { 'X-Site': '1', 'content-type': 'application/json' }, body: JSON.stringify({ t: new URL(link).searchParams.get('t') }) });
  return /site_s=([^;]+)/.exec(r.headers.get('set-cookie') || '')?.[1]; };
try {
  /* the release, uploaded once */
  let slug, pid, ids = [];
  {
    const b = await pw.chromium.launch({ channel: 'chromium' }), ctx = await b.newContext(); await ctx.addCookies([cookie(site.session)]);
    const page = await ctx.newPage(); await page.goto(site.front + '/admin/releases'); await page.waitForSelector('.sec');
    await page.evaluate(() => document.body.append(Object.assign(document.createElement('input'), { type: 'file', id: 'test-file', hidden: true })));
    for (let i = 0; i < N; i++) {
      const f = join(dir, `t${i}.wav`), r = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', '-f', 'lavfi', '-i', `sine=frequency=${220 + i * 30}:sample_rate=44100:duration=${6 + i / 5}`, '-ac', '2', f]);
      if (r.status) throw new Error(String(r.stderr));
      await page.setInputFiles('#test-file', f);
      const up = await page.evaluate(async () => { const E = await upLoad(), j = new E.Queue({ atOnce: 1 }).add(document.getElementById('test-file').files[0], { known: 'new', folder: 'Share' }); await j.finished; return { id: j.result?.id, error: j.error?.message }; });
      if (!up.id) throw new Error('upload: ' + JSON.stringify(up));
      ids.push(up.id); await site.api('POST', '/api/admin/track/' + up.id, { title: i ? `Track ${i + 1}` : LONG, ...(i === 1 && { bpm: 128, key: 'A minor' }), ...(i === 2 && { notes: 'Recorded in one night with two old machines and a window open.', bpm: 120, key: 'C minor' }) });
    }
    const pl = (await site.api('GET', '/api/site')).playlists.find(p => p.title === 'Share'); slug = pl.slug; pid = pl.id;
    await site.api('POST', '/api/admin/playlist/' + pid, { kind: 'release', tracks: ids });
    await b.close();
  }
  const LAST = ids[N - 2];
  const role = async (name, share) => site.api('POST', '/api/admin/role', { name, rights: { listen: 1, download: 1, share } });
  await role('may share', 1); await role('may not', 0);
  const member = async (name, r) => { const d = await site.api('POST', '/api/admin/team', { name, email: name + '@example.test', role: r }); await site.api('POST', '/api/admin/access', { playlist: pid, user: d.id, on: true }); return signin(d.link); };
  const people = { visitor: null, artist: site.session, 'member who may share': await member('one', 'may share'), 'member who may not': await member('two', 'may not'),
    superfan: await signin((await site.api('POST', '/api/admin/fan/new', { name: 'fan', email: 'fan@example.test' })).link) };
  check(Object.entries(people).every(([k, v]) => k === 'visitor' || v), 'everyone is signed in', JSON.stringify(Object.keys(people).filter(k => !people[k])));
  const C = 'Copy link', V = 'Story video…', L = 'Private link…';
  //           who: what the menu offers on each visibility; null: the release shows no tracks to this person; []: tracks, but no icon
  const want = {
    public: { visitor: [C, V], artist: [C, V, L], 'member who may share': [C, V, L], 'member who may not': [C, V], superfan: [C, V] },
    unlisted: { visitor: [], artist: [V, L], 'member who may share': [L], 'member who may not': [], superfan: [] },
    fan: { visitor: null, artist: [V, L], 'member who may share': [L], 'member who may not': [], superfan: [] },
    teaser: { visitor: null, artist: [V, L], 'member who may share': [L], 'member who may not': [], superfan: null },
    private: { visitor: null, artist: [V, L], 'member who may share': [L], 'member who may not': [], superfan: null },
  };
  const SHARE = id => `.row[data-tid="${id}"] button[aria-haspopup="menu"]`;
  const see = vis => site.api('POST', '/api/admin/playlist/' + pid, { visibility: vis, download: 'free' });
  for (const engine of ['webkit', 'chromium']) {
    const browser = await pw[engine].launch(engine === 'chromium' ? { channel: 'chromium' } : {});
    const open = async (who, w, theme = 'light') => {
      const ctx = await browser.newContext({ viewport: { width: w, height: w > 600 ? 800 : 844 }, deviceScaleFactor: 2, hasTouch: w < 600 });
      if (people[who]) await ctx.addCookies([cookie(people[who])]);
      await ctx.addInitScript(t => { try { localStorage.setItem('site.theme', JSON.stringify(t)); } catch {} window.copied = []; Object.defineProperty(navigator, 'clipboard', { value: { writeText: async x => { window.copied.push(x); } } }); }, theme);
      const page = await ctx.newPage(); page.errs = []; page.on('pageerror', e => page.errs.push(String(e)));
      page.tap = async sel => { const l = page.locator(sel).first(); await l.waitFor(); await press(l, 4000); };
      return page;
    };
    const ready = page => page.waitForFunction(() => document.querySelector('.pl-page, #app .wrap') && !/^\s*$/.test(document.querySelector('#app').innerText), null, { timeout: 15000 });

    /* 1. who is offered what */
    for (const vis of Object.keys(want)) {
      await see(vis);
      for (const who of Object.keys(people)) {
        const page = await open(who, 1280), w = want[vis][who];
        await page.goto(`${site.front}/p/${slug}?play=${LAST}`); await ready(page); await page.waitForTimeout(300);
        const rows = await page.locator(`.row[data-tid]`).count(), icon = await page.locator(SHARE(ids[0])).count();
        let got = rows ? [] : null;
        if (icon) { await page.tap(SHARE(ids[0])); got = await page.locator('.dd-rows [role="menuitem"] b').allInnerTexts(); }
        check(JSON.stringify(got) === JSON.stringify(w) && !page.errs.length, `${engine}, ${vis}, ${who}: ${w ? w.join(', ') || 'no Share icon' : 'no tracks, nothing to share'}`, JSON.stringify({ got, errs: page.errs }));
        if (!w) { const t = await page.locator('#app').innerText(); check(!/Track 13/.test(t) && await page.locator('.link-hl, .sent-hl').count() === 0, `${engine}, ${vis}, ${who}: an address with a track in it gives nothing away`); }
        await page.context().close();
      }
    }

    /* 2. the keyboard, the copied address and where it leads */
    await see('public');
    for (const w of [390, 1280]) {
      const at = `${engine} ${w}`, page = await open('visitor', w, w > 600 ? 'dark' : 'light');
      await page.goto(`${site.front}/p/${slug}`); await page.waitForSelector(SHARE(LAST));
      const b = page.locator(SHARE(LAST));
      check(await b.getAttribute('aria-label') === 'Share “Track 13”' && await b.locator('svg').count() === 1 && await b.getAttribute('aria-expanded') === 'false', `${at}: the icon is drawn and has a name`);
      await b.focus(); await page.keyboard.press('Enter'); await page.waitForSelector('[role="menu"]');
      check(await page.evaluate(() => document.activeElement.getAttribute('role') === 'menu' && document.getElementById(document.activeElement.getAttribute('aria-activedescendant'))?.innerText.startsWith('Copy link')) && await b.getAttribute('aria-expanded') === 'true', `${at}: Enter opens the menu, which has the focus and starts at its first entry`);
      await page.keyboard.press('ArrowDown');
      check(await page.evaluate(() => document.getElementById(document.activeElement.getAttribute('aria-activedescendant'))?.innerText.startsWith('Story video')), `${at}: the arrow keys move in it`);
      await page.keyboard.press('Escape');
      check(await page.locator('[role="menu"]').count() === 0 && await b.evaluate(x => document.activeElement === x && x.getAttribute('aria-expanded') === 'false'), `${at}: Escape closes it and the focus is back on the icon`);
      const wide = (await b.boundingBox()).width;
      await b.focus(); await page.keyboard.press('Enter'); await page.waitForSelector('[role="menu"]'); await page.keyboard.press('Enter'); await page.waitForTimeout(150);
      const url = await page.evaluate(() => window.copied.at(-1));
      check(url === `${site.front}/p/${slug}?play=${LAST}`, `${at}: Copy link copies the release's address with the track in it`, String(url));
      check(await page.locator('#toast').innerText() === 'Link to this track copied' && Math.abs((await b.boundingBox()).width - wide) < 1 && (await b.innerText()).trim() === '' && await b.evaluate(x => document.activeElement === x), `${at}: it says so, the icon shows a tick without growing, and keeps the focus`);
      await page.waitForTimeout(2100);
      check(await b.evaluate(x => !x.dataset.copied && x.innerHTML.includes('M12 15V4')), `${at}: then it is the Share icon again`);
      await page.tap(SHARE(LAST)); await page.tap('[role="menuitem"]:has-text("Story video")'); await page.waitForSelector('.dlg.story');
      check((await page.locator('.dlg.story').innerText()).includes('Track 13'), `${at}: Story video… opens for this track`);
      await page.keyboard.press('Escape');
      await page.tap(`.row[data-tid="${LAST}"] button[title="Details"]`); await page.waitForSelector('#modal h2');
      check(await page.locator('#modal :text("Story video")').count() === 0, `${at}: Details of a row with a Share icon has no second Story video`);
      await page.context().close();

      const v = await open('visitor', w, w > 600 ? 'dark' : 'light');
      await v.goto(url); await v.waitForSelector('.row.link-hl'); await v.waitForTimeout(1400);
      const st = await v.evaluate(id => { const r = document.querySelector(`.row[data-tid="${id}"]`), q = r.getBoundingClientRect(), pl = document.querySelector('#player')?.getBoundingClientRect();
        return { top: q.top, bottom: q.bottom, h: innerHeight, marked: [...document.querySelectorAll('.link-hl')].map(x => x.dataset.tid), cur: r.getAttribute('aria-current'), rows: document.querySelectorAll('.row[data-tid]').length, playing: !P.E.paused, y: scrollY }; }, LAST);
      check(st.top > 0 && st.bottom < st.h - 60 && st.y > 0 && st.marked.join() === LAST && st.cur === 'true' && st.rows === N, `${at}: the link opens the whole release with that track in view and marked`, JSON.stringify(st));
      check(!st.playing, `${at}: nothing plays by itself`);
      if (shots) await v.screenshot({ path: join(shots, `${engine}-${w}-link.png`) });
      await v.evaluate(() => { scrollTo({ top: 0, behavior: 'instant' }); return route(); }); await v.waitForTimeout(900);
      check(await v.evaluate(() => scrollY) < 5, `${at}: a redraw of the page keeps your place and does not jump to the track again`);
      await v.goto(`${site.front}/p/${slug}?play=gone123`); await v.waitForSelector('.row[data-tid]'); await v.waitForTimeout(500);
      check(await v.locator('.link-hl, .sent-hl').count() === 0 && await v.evaluate(() => scrollY) === 0 && await v.locator('.row[data-tid]').count() === N && !v.errs.length, `${at}: a track that is not there just opens the release`, v.errs.join());
      await v.context().close();
    }

    /* 3. the row and the open menu, at every size */
    for (const who of ['visitor', 'artist']) for (const w of [320, 375, 390, 1280]) {
      const at = `${engine} ${w}, ${who}`, page = await open(who, w, w === 1280 || w === 375 ? 'dark' : 'light');
      await page.goto(`${site.front}/p/${slug}`); await page.waitForSelector(SHARE(ids[0])); await page.waitForTimeout(300);
      const g = await page.evaluate(id => { const r = document.querySelector(`.row[data-tid="${id}"]`), R = r.getBoundingClientRect(), box = x => x.getBoundingClientRect();
        const parts = [r.querySelector('.n'), r.querySelector('.tt > b'), r.querySelector('.d'), ...r.querySelectorAll('.ops > *')].filter(x => box(x).width).map(box);
        return { over: parts.some((a, i) => i && a.left < parts[i - 1].right - .5 && a.top < parts[i - 1].bottom && a.bottom > parts[i - 1].top), out: parts.some(a => a.right > innerWidth + .5), title: Math.round(box(r.querySelector('.tt > b')).width), ops: r.querySelectorAll('.ops > *').length, page: document.documentElement.scrollWidth, row: Math.round(R.width) }; }, ids[0]);
      console.log(`        (${at}: the title has ${g.title} px of ${g.row}, beside ${g.ops} icons)`);
      check(!g.over && !g.out && g.page <= w, `${at}: nothing in the row overlaps or leaves the screen`, JSON.stringify(g));
      check(g.title >= 180, `${at}: the title keeps at least 180 px`, String(g.title));
      await page.locator(SHARE(ids[0])).scrollIntoViewIfNeeded(); await page.tap(SHARE(ids[0])); await page.waitForTimeout(150);
      const m = await page.evaluate(() => { const b = document.querySelector('.dd-l').getBoundingClientRect(), r = document.querySelector('.dd-rows'); return { l: b.left, r: b.right, t: b.top, b: b.bottom, W: innerWidth, H: innerHeight, cut: r.scrollHeight - r.clientHeight }; });
      check(m.l >= 0 && m.r <= m.W && m.t >= 0 && m.b <= m.H && m.cut <= 1, `${at}: the menu is whole and on the screen`, JSON.stringify(m));
      if (shots) await page.screenshot({ path: join(shots, `${engine}-${w}-${who}-menu.png`) });
      const txt = await page.evaluate(() => document.body.innerText);
      check(!/\b(undefined|NaN|null|false)\b/.test(txt) && !page.errs.length, `${at}: no stray words, no errors`, page.errs.join());
      await page.context().close();
    }

    /* 4. private link from the menu, and the home page's short rows, whose Details keeps the story video */
    const a = await open('artist', 1280);
    await a.goto(`${site.front}/p/${slug}`); await a.tap(SHARE(LAST)); await a.tap('[role="menuitem"]:has-text("Private link")'); await a.waitForSelector('#modal h2, #modal .dlg');
    check(/Share “Track 13”/.test(await a.locator('#modal').innerText()), `${engine}: Private link… asks what the icon asked before`);
    await a.context().close();
    const home = await open('visitor', 390); await home.goto(site.front + '/'); await home.tap('.feat .row button[title="Details"]'); await home.waitForSelector('#modal h2');
    check(await home.locator('#modal button:has-text("Story video")').count() === 1, `${engine}: on the home page, where rows have no Share icon, Details still has Story video…`);
    await home.context().close();
    await browser.close();
  }
} finally { await site.stop(); rmSync(dir, { recursive: true, force: true }); }
console.log(`\n${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
