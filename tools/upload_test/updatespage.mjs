/* Admin → Set-up → Updates (B2 step four), on an empty local site, in WebKit and Chromium.
     PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/updatespage.mjs [engine]
   Checks: the build step's stamp (tools/update/deploy.mjs) in a git folder of its own: the repository without the login
   the address carries, the workflow, paused, the last update commit; the site hands the stamp to the admin only; the six
   states (not on, up to date, coming, paused, undone, didn't arrive) with their drawing, title, facts and actions; each
   action's window and the GitHub address it opens; "Turn on updates" builds GitHub's filled-in new-file link from the
   channel's own workflow file, and says so when GitHub doesn't answer; the Overview's line (not on, paused, didn't
   arrive; none when up to date or coming); the sixth first step; a site whose build said nothing; every state at 390 px
   and on a laptop, light and dark: nothing wider than the screen, no stray false/null/undefined/NaN.
   GitHub is never asked: the browser's requests to raw.githubusercontent.com are answered by this test.
   SHOTS=<folder> keeps screenshots. */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startSite, root } from './site.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const only = process.argv[2], engines = only ? [only] : ['webkit', 'chromium'];
const dir = mkdtempSync(join(tmpdir(), 'mycel-updpage-')), shots = process.env.SHOTS && resolve(process.env.SHOTS);
if (shots) mkdirSync(shots, { recursive: true });
let bad = 0, count = 0;
const check = (ok, name, note = '') => { count++; if (!ok) bad++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${note ? `  (${note})` : ''}`); return !!ok; };

/* 1. the build step, in a folder that looks like a site's clone on Cloudflare */
console.log('the build step');
{
  const g = join(dir, 'clone'), git = (...a) => execFileSync('git', a, { cwd: g, encoding: 'utf8' });
  mkdirSync(join(g, '.github/workflows'), { recursive: true });
  git('init', '-q', '-b', 'main'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'Test');
  git('remote', 'add', 'origin', 'https://x-access-token:SECRET123@github.com/some-artist/my-site.git');
  writeFileSync(join(g, 'README.md'), 'site\n'); git('add', '.'); git('commit', '-q', '-m', 'source repo import');
  const run = () => JSON.parse(execFileSync('node', [join(root, 'tools/update/deploy.mjs'), '--stamp-only'], { cwd: g, encoding: 'utf8', env: { ...process.env, WORKERS_CI_BRANCH: 'main' } }));
  let st = run();
  check(st.repo === 'some-artist/my-site', 'the repository, from the address the build cloned', st.repo);
  check(!JSON.stringify(st).includes('SECRET123') && !JSON.stringify(st).includes('x-access-token'), 'the login in that address never reaches the stamp');
  check(st.workflow === false && !st.paused && !st.last && st.branch === 'main', 'a new site: updates not on, nothing paused, no update yet');
  writeFileSync(join(g, '.github/workflows/mycel-update.yml'), 'name: Mycel updates\n'); git('add', '.'); git('commit', '-q', '-m', 'Create mycel-update.yml');
  writeFileSync(join(g, 'README.md'), 'site 2\n'); git('add', '.'); git('commit', '-q', '-m', 'Mycel update 2026-12-08.1');
  st = run();
  check(st.workflow === true && st.last?.subject === 'Mycel update 2026-12-08.1' && /^\d{4}-\d\d-\d\dT/.test(st.last.at), 'updates on, and the last update with its time', st.last?.subject);
  writeFileSync(join(g, 'mycel-update.json'), JSON.stringify({ channel: 'stable', paused: '2026-12-12' }));
  git('add', '.'); git('commit', '-q', '-m', 'Undo Mycel update 2026-12-08.1 (undoes abc1234)');
  writeFileSync(join(g, 'notes.txt'), 'the artist\'s own change\n'); git('add', '.'); git('commit', '-q', '-m', 'Add notes');
  st = run();
  check(st.paused === '2026-12-12' && st.channel === 'stable' && st.last?.subject.startsWith('Undo Mycel update 2026-12-08.1'), 'paused, the channel, and the undo, even after a commit of the artist\'s own', st.last?.subject);
  git('remote', 'set-url', 'origin', 'https://example.com/elsewhere.git');
  check(!('repo' in run()), 'an address that isn’t GitHub gives no repository');
}

/* 2. the site, with a stamp as a build on Cloudflare would give it */
const STAMP = { built: '2026-12-09T04:30:00.000Z', repo: 'some-artist/my-site', branch: 'main', workflow: true, last: { at: '2026-12-09T04:23:10+00:00', subject: 'Mycel update 2026-12-08.1' } };
const site = await startSite(dir, { stamp: STAMP });
const VERSION = JSON.parse((await import('node:fs')).readFileSync(join(root, 'updates.json'), 'utf8')).versions[0];
const NEWER = { version: '2099-01-01.1', date: '2099-01-01', lines: ['A version from the future.'] };
const OLD_NEWER = { version: '2099-01-01.1', date: '2026-01-01', lines: ['Came out long ago, and never arrived.'] };
const YML = 'name: Mycel updates\non:\n  workflow_dispatch:\n# test file\n';
try {
  console.log('what the site tells');
  const adm = await site.api('GET', '/api/site'), pub = await (await fetch(site.base + '/api/site')).json();
  check(JSON.stringify(adm.mycel?.stamp) === JSON.stringify(STAMP), 'the admin gets the stamp as the build made it');
  check(!('stamp' in (pub.mycel || {})) && pub.mycel?.version === VERSION.version && Object.keys(pub.mycel).length === 1, 'a visitor gets the version only');

  /* each state: the stamp the page sees (the real one, changed in the answer) and the newest version GitHub says */
  const STATES = {
    off: { stamp: { ...STAMP, workflow: false, last: undefined }, newest: VERSION, title: 'Updates are not on yet', acts: ['on'], ov: 'Turn on updates' },
    ok: { stamp: STAMP, newest: VERSION, title: 'Up to date', acts: ['pause', 'undo'], ov: null },
    coming: { stamp: STAMP, newest: NEWER, title: 'A new version is on its way', acts: ['now', 'pause'], ov: null },
    paused: { stamp: { ...STAMP, paused: '2026-12-12' }, newest: NEWER, title: 'Updates are paused', acts: ['resume'], ov: 'Updates are paused' },
    undone: { stamp: { ...STAMP, paused: '2026-12-12', last: { at: '2026-12-12T10:00:00Z', subject: 'Undo Mycel update 2026-12-15.1 (undoes abc1234)' } }, newest: NEWER, title: `You went back to ${VERSION.version}`, acts: ['resume'], ov: 'Updates are paused' },
    late: { stamp: STAMP, newest: OLD_NEWER, title: 'An update didn’t arrive', acts: ['late', 'now'], ov: 'An update didn’t arrive' },
  };
  for (const engine of engines) {
    console.log(engine);
    const browser = await pw[engine].launch(engine === 'chromium' ? { channel: 'chromium' } : {});
    for (const [k, S] of Object.entries(STATES)) {
      for (const [sz, vp] of [['laptop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }]]) for (const theme of ['light', 'dark']) {
        const first = sz === 'laptop' && theme === 'light';
        const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, colorScheme: theme });
        await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.base }]);
        const page = await ctx.newPage(), errors = [];
        page.on('pageerror', e => errors.push(e.message));
        let rawAsked = 0, ymlFails = false;
        await page.route('https://raw.githubusercontent.com/**', r => { rawAsked++; const u = r.request().url();
          if (u.endsWith('/updates.json')) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ versions: [S.newest] }) });
          if (u.endsWith('/mycel-update.yml')) return ymlFails ? r.abort() : r.fulfill({ contentType: 'text/plain', body: YML });
          return r.abort(); });
        await page.route('**/api/site', async r => { const a = await r.fetch(), j = await a.json(); if (j.mycel) j.mycel.stamp = S.stamp; r.fulfill({ response: a, json: j }); });
        await page.goto(site.base + '/admin/updates');
        await page.waitForSelector('.upd-state', { timeout: 15000 });
        const got = await page.evaluate(() => ({ state: document.querySelector('.upd-state')?.dataset.state, title: document.querySelector('.upd-state h2')?.firstChild?.textContent,
          art: !!document.querySelector('.upd-state .up-art svg circle, .upd-state .up-art svg path'), acts: [...document.querySelectorAll('.upd-state [data-upd]')].map(b => b.dataset.upd),
          wide: document.documentElement.scrollWidth > innerWidth + 1, stray: /\b(false|null|undefined|NaN)\b/.test(document.querySelector('#app')?.innerText || ''),
          yours: document.querySelector('.upd-vers .tag.ok')?.closest('li')?.querySelector('.upd-v span')?.firstChild?.textContent }));
        const tag = `${k}, ${sz}, ${theme}`;
        if (first) {
          check(got.state === k && got.title === S.title, `${k}: the state and its title`, got.title);
          check(got.art, `${k}: its drawing`);
          check(JSON.stringify(got.acts) === JSON.stringify(S.acts), `${k}: its actions`, got.acts.join(', '));
          check(got.yours === VERSION.version, `${k}: the list marks the site's own version`, got.yours);
        }
        check(!got.wide && !got.stray && !errors.length, `${tag}: fits, nothing stray, no errors`, [got.wide && 'wider than the screen', got.stray && 'stray word', ...errors].filter(Boolean).join('; '));
        if (shots) await page.screenshot({ path: join(shots, `${engine}-${k}-${sz}-${theme}.png`), fullPage: true });
        if (first) {
          /* every action's window, and where it leads */
          for (const a of S.acts) {
            await page.click(`.upd-state [data-upd="${a}"]`);
            const go = page.locator('#modal .dlg-btns a.btn.solid');
            if (a === 'on') await page.waitForFunction(() => document.querySelector('#modal .dlg-btns a.btn.solid')?.getAttribute('href'));
            const href = await go.getAttribute('href'), steps = await page.locator('#modal .upd-steps li').count();
            if (a === 'on') {
              const u = new URL(href);
              check(u.origin + u.pathname === 'https://github.com/some-artist/my-site/new/main' && u.searchParams.get('filename') === '.github/workflows/mycel-update.yml' && u.searchParams.get('value') === YML,
                `${k}: Turn on opens GitHub's new-file page with the channel's workflow filled in`);
              const said = await page.evaluate(() => { const li = [...document.querySelectorAll('#modal .upd-steps li')].map(e => e.innerText), why = document.querySelector('#modal .upd-why'), ol = document.querySelector('#modal .upd-steps');
                return { li, why: why?.innerText || '', after: !!why && !!(ol.compareDocumentPosition(why) & Node.DOCUMENT_POSITION_FOLLOWING) }; });
              check(said.li.length === 3 && /^Press Open GitHub/.test(said.li[0]) && /^In GitHub, press the green Commit changes…, then Commit changes again\./.test(said.li[1]) && said.after && /already filled in/.test(said.why),
                `${k}: Turn on says what to press first, three steps, and why only after them`, JSON.stringify(said));
            } else check(href === 'https://github.com/some-artist/my-site/actions/workflows/mycel-update.yml' && steps === (a === 'late' ? 0 : 3), `${k}: “${a}” says ${a === 'late' ? 'what to look for' : 'the three clicks'} and opens the updates' page on GitHub`);
            check(await go.getAttribute('target') === '_blank', `${k}: “${a}” opens GitHub beside the site, not instead of it`);
            await page.keyboard.press('Escape');
            check(await page.locator('#modal').isHidden(), `${k}: Escape closes the window`);
          }
          if (k === 'off') {
            ymlFails = true;
            await page.click('.upd-state [data-upd="on"]');
            await page.waitForSelector('#modal .msg.err');
            check(await page.locator('#modal .dlg-btns a.btn.solid').getAttribute('aria-disabled') === 'true' && !await page.locator('#modal .dlg-btns a.btn.solid').getAttribute('href'),
              'off: when GitHub doesn’t answer, the window says so and the button stays shut');
            await page.keyboard.press('Escape');
          }
          /* the Overview's line */
          await page.goto(site.base + '/admin');
          await page.waitForSelector('.ov-todo');
          const lines = await page.locator('.ov-todo li b').allTextContents();
          const want = S.ov, upd = lines.filter(t => /update/i.test(t));
          check(want ? upd.length === 1 && upd[0] === want : upd.length === 0, `${k}: the Overview ${want ? `says “${want}”` : 'says nothing about updates'}`, upd.join(' | '));
          check(rawAsked > 0, `${k}: the newest version came from the channel on GitHub (answered by the test)`);
        }
        await ctx.close();
      }
    }
    /* the first steps: a sixth step once the build told the site where its code is */
    {
      await site.api('POST', '/api/admin/settings', { first_steps: '' });
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.base }]);
      const page = await ctx.newPage();
      await page.route('https://raw.githubusercontent.com/**', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ versions: [VERSION] }) }));
      let stamp = { ...STAMP, workflow: false };
      await page.route('**/api/site', async r => { const a = await r.fetch(), j = await a.json(); if (j.mycel) j.mycel.stamp = stamp; r.fulfill({ response: a, json: j }); });
      await page.goto(site.base + '/admin'); await page.waitForSelector('.adm-pg .fs-card');
      check(await page.locator('.adm-pg .fs-step').count() === 6 && await page.locator('.adm-pg .fs-step [data-step="updates"]').count() === 1, 'first steps: “Turn on updates” is the sixth, and leads to Updates');
      stamp = { ...STAMP };
      await page.goto(site.base + '/admin'); await page.waitForSelector('.adm-pg .fs-card');
      check(await page.locator('.adm-pg .fs-step.done').filter({ hasText: 'Turn on updates' }).count() === 1, 'first steps: done once updates are on');
      stamp = null;
      await page.goto(site.base + '/admin'); await page.waitForSelector('.adm-pg .fs-card');
      check(await page.locator('.adm-pg .fs-step').count() === 5, 'first steps: five on a site whose build said nothing');
      /* a site whose build said nothing: its version, and no state it can't know */
      await page.goto(site.base + '/admin/updates'); await page.waitForSelector('.upd-facts');
      check(!await page.locator('.upd-state').count() && (await page.locator('.upd-facts').innerText()).includes(VERSION.version), 'no stamp: the version only, no guess about updates');
      await ctx.close();
      await site.api('POST', '/api/admin/settings', { first_steps: 'off' });
    }
    /* a version gets its date the day it reaches stable: a site that follows main runs one without, and the newest on its
       channel may have none either. The page then says so instead of printing a date it doesn't have */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.base }]);
      const page = await ctx.newPage(), { date: _, ...undated } = NEWER;
      await page.route('https://raw.githubusercontent.com/**', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ versions: [undated] }) }));
      await page.route('**/api/site', async r => { const a = await r.fetch(), j = await a.json(); if (j.mycel) { j.mycel.stamp = STAMP; delete j.mycel.date; } r.fulfill({ response: a, json: j }); });
      await page.goto(site.base + '/admin/updates'); await page.waitForSelector('.upd-state');
      const got = await page.evaluate(() => ({ state: document.querySelector('.upd-state')?.dataset.state, lead: document.querySelector('.upd-lead')?.textContent,
        dates: [...document.querySelectorAll('.upd-vers > li')].slice(0, 2).map(li => li.querySelector('.upd-v small')?.textContent),
        stray: /\b(false|null|undefined|NaN|Invalid)\b/.test(document.querySelector('#app')?.innerText || '') }));
      check(got.state === 'coming' && /^Version 2099-01-01\.1 is out\. /.test(got.lead), 'no date on the newest version: it “is out”, and it is never counted as late', `${got.state}: ${got.lead}`);
      check(JSON.stringify(got.dates) === '["no date yet","no date yet"]', 'no date on a version in the list: “no date yet”', JSON.stringify(got.dates));
      check(!got.stray, 'and nothing stray in the page');
      await ctx.close();
    }
    await browser.close();
  }
} finally {
  await site.stop();
  rmSync(dir, { recursive: true, force: true });
}
console.log(`\n${count - bad} of ${count} checks passed`);
process.exit(bad ? 1 : 0);
