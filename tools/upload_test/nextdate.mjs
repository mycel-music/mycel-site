/* The next live date on the home page, under the intro: it says what it is ("Next live date", in the quiet capitals of
   "Picked for you") and the whole line leads to the Live section, by mouse and by keyboard; with the Live section hidden
   it stays text. In every design (today, field, signal, flyer, tape, blueprint), on a phone and a laptop, light and dark, in Chromium:
   nothing wider than the screen, the label and the date on their own, not on top of each other.
     PLAYWRIGHT=<folder of playwright-core> TEST_PORT=<n> node tools/upload_test/nextdate.mjs      SHOTS=<folder> keeps pictures */
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startSite } from './site.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const dir = mkdtempSync(join(tmpdir(), 'mycel-next-')), shots = process.env.SHOTS && resolve(process.env.SHOTS);
if (shots) mkdirSync(shots, { recursive: true });
let n = 0, bad = 0, site, browser;
const check = (ok, what, more = '') => { n++; if (!ok) bad++; console.log(ok ? '  ok  ' : '  FAIL', what, ok || !more ? '' : `(${more})`); return !!ok; };
const LOOKS = ['today', 'field', 'signal', 'flyer', 'tape', 'blueprint', 'abyss'];

try {
  site = await startSite(dir);
  const set = v => fetch(site.base + '/api/admin/settings', { method: 'POST', headers: { 'X-Site': '1', cookie: 'site_s=' + site.session, 'content-type': 'application/json' }, body: JSON.stringify(v) });
  site.sql(`DELETE FROM shows; INSERT INTO shows(date, venue, city, url) VALUES ('2099-03-14', 'Harbour Hall', 'Lisbon', 'https://tickets.example.org/one'), ('2099-05-02', 'Old Mill', 'Ghent', '')`);
  browser = await pw.chromium.launch();
  for (const [vw, vh] of [[390, 844], [1280, 800]]) for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, colorScheme: scheme }), page = await ctx.newPage(), errs = [];
    page.on('pageerror', e => errs.push(e.message));
    for (const look of LOOKS) {
      const at = `${look}, ${vw} px, ${scheme}`;
      await page.goto(site.front + '/?look=' + look); await page.waitForSelector('.hero .next'); await page.waitForTimeout(300);
      const r = await page.evaluate(() => {
        const nx = document.querySelector('.hero .next'), lab = nx.querySelector('.eyebrow'), d = nx.querySelector('.next-d'), cs = lab && getComputedStyle(lab);
        const ref = document.createElement('p'); ref.className = 'eyebrow'; document.body.append(ref); const rs = getComputedStyle(ref);
        const same = cs && ['fontFamily', 'fontSize', 'letterSpacing', 'textTransform', 'color'].every(k => cs[k] === rs[k]); ref.remove();
        const a = lab?.getBoundingClientRect(), b = d?.getBoundingClientRect();
        return { tag: nx.tagName, href: nx.getAttribute('href'), target: nx.getAttribute('target'), label: lab?.textContent, same, upper: cs?.textTransform,
          text: nx.textContent, apart: a && b && (a.right <= b.left + 1 || a.bottom <= b.top + 1), inside: nx.getBoundingClientRect().right <= innerWidth + 1,
          wide: document.documentElement.scrollWidth > innerWidth + 1, h: Math.round(nx.getBoundingClientRect().height) };
      });
      check(r.label === 'Next live date' && r.same && r.upper === 'uppercase', `${at}: the line is labelled “Next live date”, in the capitals of “Picked for you”`, JSON.stringify({ label: r.label, same: r.same }));
      check(r.tag === 'A' && r.href === '#live' && !r.target && r.text.includes('Lisbon') && r.text.includes('Harbour Hall'), `${at}: the whole line is one link to the Live section, with the date, city and venue`, JSON.stringify(r));
      check(r.apart && r.inside && !r.wide, `${at}: label and date side by side or one under the other, nothing wider than the screen`, JSON.stringify(r));
      if (shots) { await page.waitForTimeout(900); const b = await page.locator('.hero .next').boundingBox(); await page.screenshot({ path: join(shots, `${look}-${vw}-${scheme}.png`), clip: { x: 0, y: Math.max(0, b.y - 160), width: vw, height: b.height + 240 } }); }
    }
    /* a person: by mouse, and by keyboard (Tab to it, Enter); the Live section opens and comes into view */
    await page.goto(site.front + '/'); await page.waitForSelector('.hero .next');
    await page.locator('.hero .next').click(); await page.waitForTimeout(400);
    const seen = () => page.evaluate(() => { const l = document.getElementById('live'), b = l?.getBoundingClientRect();
      return { hash: location.hash, inView: !!b && b.top < innerHeight && b.bottom > 0, open: !!l && !!l.querySelector('.show, .shows, li, .row') && l.offsetHeight > 60 }; });
    let v = await seen();
    check(v.hash === '#live' && v.inView && v.open, `${vw} px, ${scheme}: a click takes you to the Live section, open`, JSON.stringify(v));
    await page.goto(site.front + '/'); await page.waitForSelector('.hero .next'); await page.evaluate(() => scrollTo(0, 0));
    await page.locator('.hero .next').focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
    v = await seen();
    check(v.hash === '#live' && v.inView, `${vw} px, ${scheme}: so does Enter on it`, JSON.stringify(v));
    const name = (await page.locator('.hero .next').ariaSnapshot()).trim();   // the name the browser gives the link
    check(/^- link "Next live date \d\d\.\d\d\.2099 Lisbon [–—] Harbour Hall"/.test(name), `${vw} px, ${scheme}: a screen reader hears “Next live date”, the date, the city and the venue`, name);
    check(!errs.length, `${vw} px, ${scheme}: no page errors`, errs.join('; '));
    await ctx.close();
  }
  /* the Live section hidden (Admin → Your page → Sections): the line stays, as text */
  await set({ look_hidden: 'live' });
  const ctx = await browser.newContext(), page = await ctx.newPage();
  await page.goto(site.front + '/'); await page.waitForSelector('.hero .next');
  const t = await page.evaluate(() => { const nx = document.querySelector('.hero .next'); return { tag: nx.tagName, href: nx.getAttribute('href'), label: nx.querySelector('.eyebrow')?.textContent, live: !!document.getElementById('live') }; });
  check(t.tag !== 'A' && !t.href && t.label === 'Next live date' && !t.live, 'with the Live section hidden, the line is text with its label, and no link leads nowhere', JSON.stringify(t));
  await ctx.close();
  await set({ look_hidden: '' });
} catch (e) { bad++; console.log('FAIL', e.stack || e); }
finally { await browser?.close(); await site?.stop(); rmSync(dir, { recursive: true, force: true }); }
console.log(`\n${n - bad} of ${n} checks passed${bad ? `, ${bad} failed` : ''}`);
process.exit(bad ? 1 : 0);
