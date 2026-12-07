/* The pictures on every site's /why page (Mycel's page for artists and labels shows the same files), taken again from
   a made-up site: "Example Artist" on "Sample Records", with invented names, @example addresses and the site's own
   drawn covers. Nothing here is a real artist, label, person or address.
     PLAYWRIGHT=<folder of playwright-core> TEST_PORT=<port> node tools/why_pictures.mjs [name ...]
     … --serve   fills the site and keeps it running, to look around (prints the address and the owner's cookie)
   Each picture is taken twice from the same state, dark and light, at 2x, and written as JPEG to public/static/why/
   (<name>.jpg is dark, <name>-light.jpg light). Chromium, laptop width. The sizes to put into viewWhy() are printed
   at the end (half the pixels). Needs ffmpeg for the short generated audio. */
import { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startSite, root } from './upload_test/site.mjs';
import { tone } from './upload_test/files.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const args = process.argv.slice(2), serve = args.includes('--serve'), only = args.filter(a => !a.startsWith('--'));
const OUT = join(root, 'public', 'static', 'why'), QUALITY = 82;
const dir = mkdtempSync(join(tmpdir(), 'mycel-why-'));
const ff = (...a) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...a]); if (r.status) throw new Error(String(r.stderr)); };

const DAY = 86400, NOW = Math.floor(Date.now() / 1000);
const ago = (d, h = 0) => NOW - d * DAY - h * 3600;
const q = v => v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`;
const ins = (table, row) => `INSERT INTO ${table}(${Object.keys(row).join(',')}) VALUES(${Object.values(row).map(q).join(',')})`;

/* ------------------------------------------------------------------ the made-up site */
const ARTIST = 'Example Artist', LABEL = 'Sample Records';
const peaks = seed => Array.from({ length: 600 }, (_, i) => Math.round(35 + 30 * Math.abs(Math.sin(i / (9 + seed)) * Math.sin(i / 47 + seed)) + 25 * Math.abs(Math.sin(i * 1.7 + seed))));
const REL = [
  { id: 'rl-first', slug: 'first-light', title: 'First Light', visibility: 'public', label: LABEL, catno: 'SR01', date: '2026-09-18', price: 300, download: 'off',
    notes: 'Four tracks written over one winter, mostly between six and eight in the morning.',
    tracks: [['First Light', 372], ['Low Water', 327], ['Paper Windows', 389], ['Long Way Round', 463]] },
  { id: 'rl-ep', slug: 'untitled-ep', title: 'Untitled EP', visibility: 'private', label: LABEL, catno: 'SR02', date: '2027', download: 'promo',
    tracks: [['Untitled I', 412, 'demo'], ['Untitled II', 388], ['Untitled III', 455, 'wip'], ['Untitled IV', 301]] },
  { id: 'rl-fans', slug: 'sketches', title: 'Sketches', kind: 'playlist', visibility: 'fan', download: 'off',
    tracks: [['Slow Morning (sketch)', 356, 'sketch'], ['Untitled 07', 281, 'idea'], ['Side Street', 433, 'wip']] },
  { id: 'rl-set', slug: 'live-at-the-boathouse', title: 'Live at the Boathouse', visibility: 'public', date: '2026-10-03', download: 'off',
    notes: 'Recorded on the last warm night of the season, straight from the desk.',
    tracklist: ['00:00 Intro, harbour sounds', '03:12 Low Water (live)', '11:40 Untitled II (first time played)', '19:05 Paper Windows (extended)',
      '28:30 Side Street', '36:48 First Light', '44:20 Long Way Round, with the rain'].join('\n'),
    tracks: [['Live at the Boathouse', 3125]] },
  { id: 'rl-older', slug: 'harbour-lights', title: 'Harbour Lights', visibility: 'public', label: LABEL, catno: 'SR00', date: '2025-05-02', price: 200, download: 'off',
    tracks: [['Harbour Lights', 344], ['Tidewater', 402]] },
];
const PEOPLE = {   // the team and the private links
  label: { name: 'Label A&R', email: 'ar@sample-records.example', role: 'label' },
  mgmt: { name: 'Management', email: 'mgmt@example.com', role: 'management' },
  master: { name: 'Mastering', email: 'studio@example.com', role: 'mastering' },
};

async function fill(site) {
  const token = site.secrets.ADMIN_TOKEN;
  const tool = (method, path, body, type) => fetch(site.base + path, { method, headers: { authorization: 'Bearer ' + token, 'content-type': type || 'application/json' },
    body: type ? body : JSON.stringify(body) }).then(async r => { if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`); return r.json(); });
  // one short generated sound for every track: the pictures need the rows, not the music
  const mp3 = readFileSync(tone(join(dir, 'a.mp3'), 6, 44100, 'libmp3lame', '-b:a', '128k')), flac = readFileSync(tone(join(dir, 'a.flac'), 6, 44100, 'flac'));
  const sql = [
    ...Object.entries({ artist: ARTIST, tagline: 'Slow electronic music from the coast.', shop: 'on', shop_env: 'live',   // as buyers see a real shop; there are no keys, nothing can be paid
      shop_track_price: '100',
      fan_price: '2400', fan_text: 'Twelve months of what I’m working on, before anyone else hears it.',
      first_steps: 'off', adm_menu: 'fold' })   // the admin as an artist sees it from day two on: first steps put away, menu folded
      .map(([k, v]) => `INSERT INTO settings(k, v) VALUES(${q(k)}, ${q(v)}) ON CONFLICT(k) DO UPDATE SET v=excluded.v`),
    ...REL.map((r, i) => ins('playlists', { id: r.id, slug: r.slug, title: r.title, kind: r.kind || 'release', artist: ARTIST, label: r.label || '', catno: r.catno || '',
      date: r.date || '', notes: r.notes || '', links: '[]', visibility: r.visibility, download: r.download, created: ago(60 - i), updated: ago(10 - i),
      tracklist: r.tracklist || null, price: r.price || null })),
  ];
  site.sql(sql.join(';\n'));
  let n = 0;
  for (const r of REL) for (const [title, sec, stage] of r.tracks) {
    const id = `${r.id.slice(3)}-${++n}`;
    r.ids = [...r.ids || [], id];
    await tool('PUT', `/api/tool/put?key=audio/${id}.mp3`, mp3, 'audio/mpeg');
    await tool('PUT', `/api/tool/put?key=audio/${id}.flac`, flac, 'audio/flac');
    await tool('POST', '/api/tool/track', { id, title, artist: ARTIST, duration: sec, src_ext: 'wav', codec: 'pcm', bits: 24, rate: 48000, peaks: peaks(n), path: `${r.slug}/${title}.wav`,
      fingerprint: 'why-' + id, release: r.slug, stage: stage || null, year: (r.date || '2026').slice(0, 4) });
  }
  for (const [i, [name, a, b]] of [['show-1', '0x2c3e50', '0xd0694a'], ['show-2', '0x1e2a24', '0x7fb069'], ['show-3', '0x2a2238', '0xb07cc6']].entries()) {   // pictures for the shows, drawn here
    const f = join(dir, name + '.jpg');
    ff('-f', 'lavfi', '-i', `gradients=s=480x480:c0=${a}:c1=${b}:x0=0:y0=0:x1=480:y1=480:seed=${i + 3}`, '-vf', `drawbox=x=${150 + i * 40}:y=${120 + i * 30}:w=${90 - i * 15}:h=${90 - i * 15}:color=0xe8e6df@0.9:t=fill`, '-frames:v', '1', '-q:v', '3', f);
    await tool('PUT', `/api/tool/put?key=covers/${name}.jpg`, readFileSync(f), 'image/jpeg');
  }
  const [ep, fans] = [REL[1], REL[2]], E = ep.id;
  const LINKS = [   // token, name, role, colour, download, stems, opened, ends in days
    ['why-label', 'Label A&R', 'label', '#d0694a', 1, 0, 13, null], ['why-master', 'Mastering', 'mastering', '#5b9bd5', 1, 1, 16, null],
    ['why-radio', 'Radio show', 'promoter', '#7fb069', 0, 0, 9, 10], ['why-book', 'Booking agent', 'agent', '#d4a53c', 0, 0, 6, null], ['why-friend', 'Jonas', 'friend', '#d9738f', 0, 0, 3, 40]];
  const PLAYS = [   // link, track (0-3), days ago, hours, share of the track heard
    ['why-radio', 3, 0, 2, 1], ['why-radio', 0, 0, 2.2, 1], ['why-label', 2, 0, 5, .43], ['why-label', 0, 0, 5.3, .54], ['why-book', 1, 1, 1, 1], ['why-master', 3, 1, 3, .33],
    ['why-master', 0, 1, 4, 1], ['why-master', 1, 1, 4.3, 1], ['why-label', 1, 2, 6, 1], ['why-label', 0, 2, 6.3, 1], ['why-friend', 1, 3, 9, .62], ['why-radio', 1, 3, 20, 1],
    ['why-book', 0, 4, 2, .81], ['why-master', 2, 4, 3, 1], ['why-label', 3, 5, 1, .2], ['why-friend', 2, 6, 8, 1]];
  const VOTES = [[0, 'why-label', 'in'], [0, 'why-master', 'in'], [0, 'why-radio', 'maybe'], [1, 'why-label', 'in'], [1, 'why-book', 'out'], [1, 'why-friend', 'out'],
    [2, 'why-label', 'in'], [2, 'why-master', 'maybe'], [2, 'why-radio', 'maybe'], [3, 'why-label', 'in'], [3, 'why-book', 'maybe'], [3, 'why-friend', 'out']];
  const NOTES = [[0, 'why-master', 'Mastering', 130, 'A little hot around here, I’ll pull the low mids back.'], [0, 'why-label', 'Label A&R', 245, 'This break is the moment. Keep it long.'],
    [1, 'why-radio', 'Radio show', 61, 'Would love to premiere this one.'], [2, 'why-label', 'Label A&R', 300, 'Could the outro be a minute shorter?']];
  const FANS = [['why-juno', 'Juno', 'juno@example.com', '#d4a53c'], ['why-lena', 'Lena', 'lena@example.com', '#d0694a'], ['why-tobi', 'Tobi', 'tobi@example.net', '#d9738f']];
  const CHAT = [['why-juno', 0, 4, 'The low end at 2:10 is unreal. Please keep it that rough.'], ['', 0, 3, 'Thanks! That part stays. The ending will change though.'],
    ['why-lena', 2, 2, 'Side Street on the walk home. Perfect.'], ['why-tobi', null, 0.6, 'Is this going to be a whole album?'], ['', null, 0.4, 'Probably an EP first. You’ll hear it here before anyone else.']];
  const CONTACTS = [['mira@example.com', 'Mira K.', 'DJ', 'requested', 'Resident at a small club by the river'], ['radio@example.com', 'Night Shift', 'Radio / podcast', 'requested', 'Weekly show, two hours, ambient and slow techno'],
    ['jonas@example.com', 'Jonas V.', 'DJ', 'promo', ''], ['press@example.com', 'Signal Zine', 'Press / writer', 'promo', ''], ['label@example.com', 'Low Tide Records', 'Label', 'promo', ''], ['ana@example.com', 'Ana R.', 'Promoter / venue', 'promo', '']];
  const SUBS = ['lena.h@example.com', 'tobi_k@example.org', 'mara.v@example.net', 'dj.north@example.com', 'ruth@example.com', 'kai.m@example.org', 'sam@example.net', 'ines@example.com',
    'pablo@example.com', 'noor@example.org', 'felix.b@example.com', 'yuki@example.net', 'olga@example.com', 'ben.t@example.org', 'clara@example.com', 'mo@example.net',
    'hanna@example.com', 'luca.r@example.org', 'zoe@example.com', 'arjun@example.net', 'mila@example.com', 'jan.p@example.org', 'sofia@example.com', 'emil@example.net',
    'rosa@example.com', 'theo@example.org', 'ada@example.com', 'nils@example.net', 'vera@example.com', 'omar@example.org', 'lia@example.com', 'max.s@example.net',
    'eva@example.com', 'tariq@example.org', 'ida@example.com', 'leon@example.net', 'nina.w@example.com', 'paul@example.org', 'greta@example.com', 'jo@example.net',
    'amir@example.com', 'lou@example.org', 'frida@example.com', 'hugo@example.net', 'mei@example.com', 'tom.a@example.org'];
  const T = i => ep.ids[i], dur = i => ep.tracks[i][1];
  site.sql([
    `UPDATE tracks SET sale=0 WHERE id IN (${[...ep.ids, ...fans.ids].map(q).join(',')})`,   // unreleased music is not for sale
    ...LINKS.map(([token, label, role, color, download, stems, hits, ends], i) => ins('shares', { token, playlist_id: E, label, download, hits, created: ago(20 - i), role, color, stems,
      expires: ends ? NOW + ends * DAY : null, created_by: 'admin' })),
    ...PLAYS.map(([share, t, d, hr, part], i) => { const at = ago(d, hr); return ins('listens', { id: 'why-l' + i, playlist_id: E, track_id: T(t), share, seconds: Math.round(dur(t) * part),
      maxpos: Math.round(dur(t) * part), dur: dur(t), done: part === 1 ? 1 : 0, created: at, updated: at + dur(t) * part }); }),
    ...VOTES.map(([t, s, v], i) => ins('votes', { playlist_id: E, track_id: T(t), voter: 's:' + s, v, updated: ago(3, i) })),
    ...NOTES.map(([t, share, name, at, text], i) => ins('feedback', { playlist_id: E, track_id: T(t), email: '', name, text, created: ago(2, i), at, share })),
    ...Object.values(PEOPLE).map((p, i) => ins('users', { id: 'why-team' + i, email: p.email, name: p.name, role: p.role, color: ['#b07cc6', '#4fb3a6', '#8a9a5b'][i], created: ago(30) })),
    ...Object.values(PEOPLE).map((p, i) => ins('user_access', { user_id: 'why-team' + i, playlist_id: E })),
    `INSERT OR IGNORE INTO roles(name, rights, created) VALUES('mastering', '{}', ${NOW + 60})`,
    `UPDATE roles SET releases=${q(JSON.stringify([E]))} WHERE name IN ('label', 'management', 'mastering')`,
    // the details of the first track, as an artist fills them in; sizes as a real master would have
    `UPDATE tracks SET bpm='118', key='A minor', genre='Ambient', isrc='XX-EXA-26-00001', notes='Written at dawn, recorded in one take on the old upright.', plays=214 WHERE id=${q(REL[0].ids[0])}`,
    `UPDATE tracks SET flac_size=CAST(duration * 88000 AS INT), mp3_size=CAST(duration * 40000 AS INT), plays=COALESCE(NULLIF(plays, 0), 40 + CAST(duration AS INT) % 90)`,
    ...Object.entries({ agent: [1, 0, 0, 1, 1, 0], label: [1, 1, 1, 1, 1, 1], management: [1, 1, 1, 1, 1, 1], mastering: [1, 1, 0, 0, 1, 0], press: [1, 0, 0, 0, 0, 0], other: [1, 0, 0, 0, 0, 0] })
      .map(([name, r]) => `UPDATE roles SET rights=${q(JSON.stringify({ listen: r[0], download: r[1], share: r[2], stats: r[3], chat: r[4], vote: r[5], stems: name === 'mastering' ? 1 : 0, playlists: 0 }))} WHERE name=${q(name)}`),
    ...FANS.map(([id, name, email, color]) => ins('users', { id, email, name, role: 'superfan', color, created: ago(50), fan_until: NOW + 300 * DAY })),
    ins('sessions', { token: 'why-fan-session-lena-0000', created: NOW, user_id: 'why-lena', ua: '' }),
    ...CHAT.map(([uid, t, d, text]) => ins('fan_msgs', { playlist_id: fans.id, track_id: t == null ? '' : fans.ids[t], user_id: uid, aud: 'fans', text, created: ago(d) })),
    ...CONTACTS.map(([email, name, role, status, note], i) => ins('contacts', { email, name, role, status, note, created: ago(i * 3) })),
    ...SUBS.map((email, i) => ins('subscribers', { email, status: i % 8 === 0 && i < 48 ? 'pending' : 'confirmed', token: 'why-sub' + i, source: 'site', created: ago(i * 2 + 1, 1),
      confirmed: i % 8 === 0 ? null : ago(i * 2 + 1) })),
    ...[['Boathouse warm-up, two hours', 'soundcloud', 'https://soundcloud.com/example-artist/boathouse-warm-up', 'Example Artist', '2026-08-22', 'show-1'],
      ['Guest mix for a radio show on the coast', 'mixcloud', 'https://www.mixcloud.com/example-artist/coast-radio-guest-mix/', 'Coast Radio', '2026-06-14', 'show-2'],
      ['Live in the old water tower', 'youtube', 'https://www.youtube.com/watch?v=example0001', 'Example Artist', '2026-04-30', 'show-3']]
      .map(([title, provider, url, by, date, pic], i) => ins('media', { kind: 'listen', title, by, date, url, provider, embed: '', thumb: `/media/c/${pic}.jpg`, note: '', artist: ARTIST, created: ago(10 + i) })),
  ].join(';\n'));
  return REL;
}

/* ------------------------------------------------------------------ the pictures
   Each: where to open (path), as whom (the owner, or a superfan), the window's width (820: the release page in one
   column, as the first pictures were; the admin pages wider, with their sidebar), what to do first, and what to cut out:
   one element or several (their outline together), at most `max` CSS pixels high. */
const FAN = 'why-fan-session-lena-0000';
const byText = (sel, text) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find(e => e.textContent.trim().startsWith(${JSON.stringify(text)}))`;
const VIEWS = [
  { name: 'listen', path: '/', do: `S.featId = 'rl-first'; await route();`, cut: ['.feat'] },
  { name: 'buy', path: '/p/first-light', do: `${byText('button', 'Buy ·')}.click();`, cut: ['#modal .sheet'], pad: 0 },
  { name: 'fans', path: '/p/sketches', as: FAN, cut: ['.main .tracks', `${byText('.panel', 'Superfan chat')}`] },
  { name: 'links', path: '/p/untitled-ep', do: `S.edit = true; await route(); await new Promise(r => setTimeout(r, 900)); document.querySelector('.lk-tog').click();`,
    cut: [`${byText('.panel', 'Private share links')}`] },
  { name: 'access', path: '/p/untitled-ep', cut: ['.head.top', '.main .tracks'] },
  { name: 'stats', path: '/p/untitled-ep', cut: ['details.plays'], max: 600, rows: '.pl-play' },
  { name: 'promo', path: '/admin/promo', width: 1100, cut: [`${byText('section', 'Contacts')}`] },
  { name: 'roles', path: '/admin/team', width: 1280, cut: [`${byText('section', 'Roles')}`] },
  { name: 'list', path: '/admin/newsletter', width: 1100, cut: [`${byText('section', 'Subscribers')}`], max: 560, rows: '.list > div' },
  { name: 'mix', path: '/p/live-at-the-boathouse', cut: ['.head.top', '.main .tracks', '.tl'] },
  { name: 'shows', path: '/', cut: ['#mixes .wrap'] },
  { name: 'tags', path: '/p/first-light', do: `document.querySelector('.row button.ic[title=Details]').click();`, cut: ['#modal .sheet'], pad: 0, max: 740, rows: '#modal .two, #modal label.f' },
  { name: 'pool', path: '/admin', width: 1100, drop: true, cut: ['.up-pop'], pad: 0 },   // last: it adds seven tracks to the site
];
const PAD = 12;   // the admin pages at 1100 px, as wide as the first pictures; Team at 1280, since narrower its roles table folds into cards

async function shoot(browser, v) {
  const ctx = await browser.newContext({ viewport: { width: v.width || 820, height: 1000 }, deviceScaleFactor: 2 });
  await ctx.addCookies([{ name: 'site_s', value: v.as || site.session, url: site.base }]);
  await ctx.addInitScript(() => { try { localStorage.setItem('site.theme', JSON.stringify('dark')); } catch {} });
  const page = await ctx.newPage(), errs = [];
  page.on('pageerror', e => errs.push(String(e))); page.on('console', m => m.type() === 'error' && errs.push(m.text()));
  page.on('requestfailed', r => errs.push('failed: ' + r.url()));
  await page.goto(site.base + v.path, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction("typeof S !== 'undefined' && S.site && document.querySelector('#app')?.children.length").catch(e => { throw new Error(`${v.name}: the page did not start: ${errs.join(' / ')}`); }); await page.waitForTimeout(1200);
  if (v.do) await page.evaluate(`(async () => { ${v.do} })()`);
  if (v.drop) {   // seven drafts dropped on the admin, as from a folder: they become loose tracks
    const files = POOL.map(([name, sec], i) => { const f = join(dir, name + '.mp3'); draft(f, sec, i);
      return { name: name + '.mp3', b64: readFileSync(f).toString('base64') }; });
    await page.evaluate(files => { const dt = new DataTransfer();
      for (const f of files) dt.items.add(new File([Uint8Array.from(atob(f.b64), c => c.charCodeAt(0))], f.name, { type: 'audio/mpeg' }));
      for (const t of ['dragenter', 'dragover', 'drop']) document.body.dispatchEvent(new DragEvent(t, { dataTransfer: dt, bubbles: true, cancelable: true })); }, files);
    await page.waitForFunction(n => typeof UP !== 'undefined' && UP && UP.files.length === n && UP.files.every(f => f.state === 'done'), POOL.length, { timeout: 120000 });
  }
  await page.waitForTimeout(1200);
  const out = {};
  for (const theme of ['dark', 'light']) {
    await page.evaluate(t => setTheme(t), theme);
    await page.waitForTimeout(500);
    const box = await page.evaluate(([cut, max, rows]) => {
      const els = cut.map(c => c.startsWith('[') || c.startsWith('(') ? eval(c) : document.querySelector(c));
      if (els.some(e => !e)) return { missing: cut.filter((c, i) => !els[i]) };
      const rs = els.map(e => e.getBoundingClientRect());
      const x = Math.min(...rs.map(r => r.left)), y = Math.min(...rs.map(r => r.top)), r = Math.max(...rs.map(r => r.right)), b = Math.max(...rs.map(r => r.bottom));
      // a long list ends on a whole row: the lowest row that still fits in `max`
      const end = max && b - y > max ? Math.max(y + 40, ...[...document.querySelectorAll(rows || '_')].map(e => e.getBoundingClientRect().bottom).filter(v => v <= y + max)) : b;
      return { x: x + scrollX, y: y + scrollY, width: r - x, height: end - y, cut: end < b };
    }, [v.cut, v.max, v.rows]);
    if (box.missing) throw new Error(`${v.name}: not on the page: ${box.missing.join(', ')}`);
    const pad = v.pad ?? PAD, clip = { x: Math.max(0, Math.round(box.x - pad)), y: Math.max(0, Math.round(box.y - pad)), width: Math.round(box.width + 2 * pad), height: Math.round(box.height + (box.cut ? 1 : 2) * pad) };   // a list cut short ends at its row's line
    const file = join(OUT, `${v.name}${theme === 'light' ? '-light' : ''}.jpg`);
    clip.width = Math.min(clip.width, page.viewportSize().width - clip.x);   // the browser trims a clip at the page's edge; say the size it writes
    await page.screenshot({ path: file, clip, fullPage: true, type: 'jpeg', quality: QUALITY });
    out[theme] = { file, w: clip.width * 2, h: clip.height * 2, kb: Math.round(statSync(file).size / 1024) };
  }
  if (errs.length) throw new Error(`${v.name}: ${errs.join('\n')}`);
  await ctx.close();
  return out;
}
/* a draft that swells and drops, each a little differently, so the waveforms look like music */
const draft = (path, sec, i) => ff('-f', 'lavfi', '-i', `aevalsrc=(0.06+0.42*abs(sin(t*${(0.19 + i * 0.037).toFixed(3)})*sin(t*0.047+${i})))*(sin(2*PI*${70 + i * 17}*t)+0.5*sin(2*PI*${140 + i * 9}*t)+0.3*sin(2*PI*${330 + i * 40}*t*(1+0.002*sin(t)))):s=44100:d=${sec}`,
  '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '96k', path);
const POOL = [['bounce 0412 night', 103], ['idea, bass only', 126], ['pad thing from 2019', 172], ['rough mix v2', 241], ['side b demo', 195], ['untitled 3', 149], ['voice memo melody', 218]];

/* ------------------------------------------------------------------ run */
const site = await startSite(dir, { vars: { RESEND_API_KEY: 'not-used', MAIL_FROM: 'Example Artist <music@example.com>' } });   // email "set up", so no warning shows; nothing is sent
try {
  await fill(site);
  if (serve) {
    writeFileSync(join(dir, 'site.json'), JSON.stringify({ front: site.base, session: site.session }));
    console.log(`filled: ${site.base}  cookie site_s=${site.session}  (${join(dir, 'site.json')})`);
    await new Promise(ok => process.on('SIGINT', ok));
  } else {
    for (const v of VIEWS.filter(v => !only.length || only.includes(v.name))) {
      const browser = await pw.chromium.launch({ channel: 'chromium' });   // one each: a page left open can hold the local site's connections
      const o = await shoot(browser, v);
      await browser.close();
      console.log(`${v.name.padEnd(7)} ${o.dark.w}x${o.dark.h}  dark ${o.dark.kb} KB, light ${o.light.kb} KB   viewWhy: ${o.dark.w}, ${o.dark.h}`);
    }
  }
} finally { await site.stop(); if (!serve) rmSync(dir, { recursive: true, force: true }); }
