/* Tags at download (A5a): fresh tags from the database in front of the stored audio, in single files, resumed (range)
   downloads and zips, for browser uploads (no tags inside, or the uploaded file's own) and for files made like the laptop
   tool's (`mycel.py sync` + `mycel.py tag`: old tags and a cover inside).
     PLAYWRIGHT=<folder of playwright-core> node tools/upload_test/tags.mjs
   Starts an empty local site; uploads in Chromium; reads every tag back with ffprobe (and the ID3 URL frame with a small
   reader of its own); checks the audio is the stored audio, byte for byte and decoded; edits a title and downloads again;
   checks every zip with Python's zipfile.testzip(); checks the tagged FLAC still decodes in WebKit and Chromium (how WAV
   and AIFF are made). A5b: WAV and AIFF made by the page in WebKit, Chromium and Firefox (tags, cover, LIST/INFO, the master's
   exact samples), a bought WAV, the check before you offer, "Tags OK" from the data. Needs wrangler, ffmpeg, python3 and playwright-core with its browsers; downloads nothing.
   Not checked here: Cloudflare's 10 ms CPU limit and its limit on reads per request (only on a real site). */
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, utimesSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { startSite, root } from './site.mjs';
import { tone } from './files.mjs';

const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT ? resolve(process.env.PLAYWRIGHT) : 'playwright-core');
const dir = mkdtempSync(join(tmpdir(), 'mycel-tags-'));
let bad = 0, count = 0;
const check = (ok, name, note = '') => { count++; if (!ok) bad++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${note ? `  (${note})` : ''}`); return !!ok; };
const sh = (cmd, ...args) => { const r = spawnSync(cmd, args, { maxBuffer: 2 ** 31 - 1 }); if (r.status) throw new Error(`${cmd}: ${r.stderr}`); return r.stdout; };
const ff = (...args) => sh('ffmpeg', '-v', 'error', '-nostdin', '-y', ...args);
const md5 = b => createHash('md5').update(b).digest('hex');

/* ---------------------------------------------------------------- files */
const up = join(dir, 'upload'), laptop = join(dir, 'Laptop Folder');
mkdirSync(up); mkdirSync(laptop);
ff('-f', 'lavfi', '-i', 'testsrc=s=900x900:d=1', '-frames:v', '1', join(dir, 'cover.jpg'));
ff('-f', 'lavfi', '-i', 'testsrc2=s=500x500:d=1', '-frames:v', '1', join(dir, 'single.jpg'));
ff('-f', 'lavfi', '-i', 'mandelbrot=s=320x320', '-frames:v', '1', join(dir, 'old.jpg'));
// a big picture inside a file: more bytes before the audio than one request may work through (then the zip sends the stored file)
ff('-f', 'lavfi', '-i', 'nullsrc=s=2400x2400,geq=random(1)*255:random(2)*255:random(3)*255', '-frames:v', '1', '-q:v', '1', join(dir, 'huge.jpg'));
const oldTags = ['-metadata', 'title=An Old Title', '-metadata', 'artist=Someone Else', '-metadata', 'album=Old Album', '-metadata', 'genre=Polka', '-metadata', 'date=1999'];
const pic = p => ['-i', p, '-map', '0:a', '-map', '1:v', '-c:v', 'copy', '-disposition:v', 'attached_pic'];
const A = tone(join(up, 'a plain.wav'), 21, 44100, 'pcm_s16le');
tone(join(dir, 'x.wav'), 19, 44100, 'pcm_s16le');
const B = join(up, 'b tagged.mp3'), C = join(up, 'c tagged.flac'), E = join(up, 'e huge cover.flac');
ff('-i', join(dir, 'x.wav'), ...pic(join(dir, 'old.jpg')), ...oldTags, '-c:a', 'libmp3lame', '-b:a', '320k', '-id3v2_version', '3', B);
ff('-i', join(dir, 'x.wav'), ...pic(join(dir, 'old.jpg')), ...oldTags, C);
ff('-i', join(dir, 'x.wav'), ...pic(join(dir, 'huge.jpg')), ...oldTags, E);
const D = tone(join(laptop, 'd laptop.wav'), 47, 48000, 'pcm_s24le');   // the laptop tool skips files under 30 s
utimesSync(D, Date.now() / 1000 - 600, Date.now() / 1000 - 600);   // the laptop tool leaves files alone that changed a moment ago

const site = await startSite(dir);
const sql = q => {
  const r = spawnSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--persist-to', site.state, '-c', 'wrangler.example.jsonc', '--json', '--command', q], { cwd: root, encoding: 'utf8' });
  if (r.status) throw new Error(r.stdout + r.stderr);
  return JSON.parse(r.stdout)[0].results;
};
const get = async (path, headers = {}, method = 'GET') => {
  const r = await fetch(site.base + path, { method, headers: { cookie: 'site_s=' + site.session, ...headers } });
  return { status: r.status, headers: r.headers, buf: Buffer.from(await r.arrayBuffer()) };
};
const api = site.api;
const rows = async () => Object.fromEntries((await api('GET', '/api/admin/backup')).tables.tracks.map(t => [t.id, t]));
const stored = (id, fmt) => { const p = join(dir, `stored-${id}.${fmt}`); return site.object(`audio/${id}.${fmt}`, p) ? readFileSync(p) : null; };
const save = (name, buf) => { const p = join(dir, name); writeFileSync(p, buf); return p; };
const probe = p => JSON.parse(sh('ffprobe', '-v', 'error', '-show_format', '-show_streams', '-of', 'json', p));
const tagsOf = p => Object.fromEntries(Object.entries(probe(p).format.tags || {}).map(([k, v]) => [k.toLowerCase(), v]));
const pcm = p => md5(sh('ffmpeg', '-v', 'error', '-i', p, '-map', '0:a', '-f', 's32le', 'pipe:1'));

/* a small reader of our own, to see the frames and blocks ffprobe doesn't show (WOAR, the picture type) */
function readId3(b) {
  if (b.toString('latin1', 0, 3) !== 'ID3') return null;
  const size = (b[6] & 127) << 21 | (b[7] & 127) << 14 | (b[8] & 127) << 7 | (b[9] & 127), out = { ver: b[3], size: 10 + size, frames: {} };
  for (let o = 10; o + 10 <= 10 + size && b[o];) {
    const id = b.toString('latin1', o, o + 4), n = b.readUInt32BE(o + 4);
    (out.frames[id] ||= []).push(b.subarray(o + 10, o + 10 + n));
    o += 10 + n;
  }
  return out;
}
function readFlac(b) {
  if (b.toString('latin1', 0, 4) !== 'fLaC') return null;
  const out = { blocks: [] };
  let o = 4, last = 0;
  while (!last) { last = b[o] & 128; const type = b[o] & 127, n = b.readUIntBE(o + 1, 3); out.blocks.push({ type, data: b.subarray(o + 4, o + 4 + n) }); o += 4 + n; }
  out.size = o;
  const vc = out.blocks.find(x => x.type === 4)?.data;
  if (vc) { let p = 4 + vc.readUInt32LE(0); const k = vc.readUInt32LE(p); p += 4; out.comments = []; for (let i = 0; i < k; i++) { const n = vc.readUInt32LE(p); out.comments.push(vc.toString('utf8', p + 4, p + 4 + n)); p += 4 + n; } }
  return out;
}
/* where the audio starts in a stored file, worked out here independently of the site */
const audioAt = (b, fmt) => { if (fmt === 'flac') return readFlac(b).size; let at = 0; while (b.toString('latin1', at, at + 3) === 'ID3') at += readId3(b.subarray(at)).size + (b[at + 5] & 16 ? 10 : 0); return at; };
const testzip = p => spawnSync('python3', ['-I', '-c', 'import sys, zipfile\nz = zipfile.ZipFile(sys.argv[1])\nprint(z.testzip() or "good", len(z.namelist()))', p], { encoding: 'utf8' }).stdout.trim();
const unzip = p => JSON.parse(spawnSync('python3', ['-I', '-c', 'import sys, zipfile, json, base64\nz = zipfile.ZipFile(sys.argv[1])\nprint(json.dumps({n: base64.b64encode(z.read(n)).decode() for n in z.namelist()}))', p], { encoding: 'utf8', maxBuffer: 2 ** 31 - 1 }).stdout);

/* ---------------------------------------------------------------- what each file should say */
const SITE_URL = site.base + '/';
function expectFor(t, album, n, total) {
  const a = album;
  return { title: t.title, artist: t.artist || a.artist, album: a.title, album_artist: a.artist, track: `${n}/${total}`, date: t.year || a.date, label: a.label,
    catno: a.catno, isrc: t.isrc, bpm: t.bpm, key: t.key, remixer: t.remixer, genre: t.genre, comment: a.credit, url: SITE_URL, cover: a.coverSize };
}
/* compares what ffprobe (and our reader) sees with what should be there → list of differences */
function compareTags(buf, fmt, want) {
  const p = save('probe.' + fmt, buf), got = tagsOf(p), diff = [];
  const same = (name, v, w) => { if ((v ?? '') !== (w ?? '')) diff.push(`${name}: got ${JSON.stringify(v)}, expected ${JSON.stringify(w)}`); };
  const [n, total] = want.track.split('/');
  if (fmt === 'mp3') {
    const id3 = readId3(buf);
    if (!id3 || id3.ver !== 3) diff.push('no ID3v2.3 at the start');
    same('title', got.title, want.title); same('artist', got.artist, want.artist); same('album', got.album, want.album); same('album artist', got.album_artist, want.album_artist);
    same('track', got.track, want.track); same('date', got.date, want.date); same('label (TPUB)', got.publisher, want.label || undefined);
    same('catalogue number (TXXX)', got.catalognumber, want.catno || undefined); same('ISRC (TSRC)', got.tsrc, want.isrc || undefined);
    same('BPM (TBPM)', got.tbpm, want.bpm || undefined); same('key (TKEY)', got.tkey, want.key || undefined); same('remixer (TPE4)', got.tpe4, want.remixer || undefined);
    same('genre', got.genre, want.genre || undefined); same('credits (COMM, English)', got['comment-eng'], want.comment || undefined);
    const woar = id3?.frames.WOAR?.[0]?.toString('latin1');
    same('site address (WOAR)', woar, want.url);
    const apic = id3?.frames.APIC?.[0];
    if (want.cover) { if (!apic || apic[0] !== 0 || apic.toString('latin1', 1, 11) !== 'image/jpeg' || apic[12] !== 3) diff.push('APIC missing or not a front cover'); }
    else if (apic) diff.push('a cover where none should be');
    if (id3 && Object.keys(id3.frames).some(k => !['TIT2', 'TPE1', 'TALB', 'TPE2', 'TRCK', 'TYER', 'TDAT', 'TPUB', 'TXXX', 'TSRC', 'TBPM', 'TKEY', 'TPE4', 'TCON', 'COMM', 'WOAR', 'APIC'].includes(k))) diff.push('other frames: ' + Object.keys(id3.frames));
  } else {
    const f = readFlac(buf), c = Object.fromEntries((f?.comments || []).map(x => [x.slice(0, x.indexOf('=')).toUpperCase(), x.slice(x.indexOf('=') + 1)]));
    if (!f) diff.push('not a FLAC');
    if (f && f.blocks.some(b => ![0, 4, 6].includes(b.type))) diff.push('other blocks: ' + f.blocks.map(b => b.type));
    same('title', got.title, want.title); same('artist', got.artist, want.artist); same('album', got.album, want.album); same('album artist', got.album_artist, want.album_artist);
    same('track', got.track, n); same('TRACKTOTAL', c.TRACKTOTAL, total); same('date', got.date, want.date);
    same('LABEL', c.LABEL, want.label || undefined); same('ORGANIZATION', c.ORGANIZATION, want.label || undefined); same('CATALOGNUMBER', c.CATALOGNUMBER, want.catno || undefined);
    same('ISRC', c.ISRC, want.isrc || undefined); same('BPM', c.BPM, want.bpm || undefined); same('INITIALKEY', c.INITIALKEY, want.key || undefined);
    same('REMIXER', c.REMIXER, want.remixer || undefined); same('genre', got.genre, want.genre || undefined); same('comment', got.comment, want.comment || undefined); same('URL', c.URL, want.url);
    for (const k of ['TITLE', 'ARTIST', 'ALBUM', 'ALBUMARTIST', 'TRACKNUMBER', 'DATE', 'GENRE', 'COMMENT']) if (got[k.toLowerCase()] === undefined && c[k] === undefined && want[{ ALBUMARTIST: 'album_artist', TRACKNUMBER: 'track' }[k] || k.toLowerCase()]) diff.push(k + ' missing');
    const picBlock = f?.blocks.find(b => b.type === 6)?.data;
    if (want.cover && (!picBlock || picBlock.readUInt32BE(0) !== 3 || picBlock.readUInt32BE(4 + 4 + 10 + 4) !== want.cover)) diff.push('PICTURE missing, not a front cover or wrong width');
  }
  const v = probe(p).streams.find(s => s.codec_type === 'video');
  if (want.cover) { if (!v || v.width !== want.cover) diff.push(`cover read back as ${v ? v.width + ' px' : 'nothing'}, expected ${want.cover} px`); }
  else if (v) diff.push('a cover where none should be');
  return diff;
}
/* the tagged file is the stored audio after the new tags: bytes, and decoded samples */
function compareAudio(buf, fmt, raw) {
  const H = fmt === 'mp3' ? readId3(buf).size : readFlac(buf).size, at = audioAt(raw, fmt), diff = [];
  if (!buf.subarray(H).equals(raw.subarray(at))) diff.push('audio bytes differ from the stored file');
  if (fmt === 'flac' && !buf.subarray(8, 42).equals(raw.subarray(8, 42))) diff.push('STREAMINFO differs');
  if (pcm(save('t.' + fmt, buf)) !== pcm(save('r.' + fmt, raw))) diff.push('decoded samples differ');
  return diff;
}

try {
  /* ---------------------------------------------------------------- upload, like an artist would */
  console.log('uploads');
  const browser = await pw.chromium.launch({ channel: 'chromium' });
  const ctx = await browser.newContext();
  await ctx.addCookies([{ name: 'site_s', value: site.session, url: site.front, httpOnly: true, sameSite: 'Lax' }]);
  const page = await ctx.newPage();
  await page.goto(site.front + '/legal');
  await page.evaluate(async () => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.id = 'f'; document.body.append(i); window.up = await import('/static/upload.js'); });
  await page.setInputFiles('#f', [A, B, C, E]);
  const jobs = await page.evaluate(async () => {
    const q = new window.up.Queue(), js = [...document.getElementById('f').files].map(f => q.add(f, { path: f.name }));
    await Promise.all(js.map(j => j.finished));
    return js.map(j => ({ state: j.state, id: j.result?.id, error: j.error?.message }));
  });
  check(jobs.every(j => j.state === 'done'), 'four files uploaded in the browser', JSON.stringify(jobs.filter(j => j.state !== 'done')));
  const [a, b, c, e] = jobs.map(j => j.id);
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ site: site.base, token: site.secrets.ADMIN_TOKEN, folders: [laptop] }));
  const tool = (...args) => spawnSync('python3', [join(root, 'tools', 'mycel.py'), ...args], { env: { ...process.env, MYCEL_CONFIG: join(dir, 'config.json') }, encoding: 'utf8' });
  const sync = tool('sync');
  let all = await rows();
  const d = Object.values(all).find(t => t.path?.includes('d laptop'))?.id;
  check(sync.status === 0 && d, 'one file synced with mycel.py', d ? '' : (sync.stdout + sync.stderr).slice(-400));

  /* covers, releases and a playlist */
  const putCover = async (file, name) => {
    for (const suffix of ['', '_s']) await fetch(`${site.base}/api/admin/img/${name}${suffix}.jpg`, { method: 'PUT', headers: { 'X-Site': '1', cookie: 'site_s=' + site.session, 'content-type': 'image/jpeg' }, body: readFileSync(join(dir, file)) });
    return name;
  };
  const newList = async (kind, fields, tracks, cover) => {
    const p = await api('POST', '/api/admin/playlist', { kind, title: fields.title });
    const q = await api('POST', `/api/admin/playlist/${p.id}`, { visibility: 'public', download: 'free', ...fields, tracks });
    if (cover) await api('POST', '/api/admin/cover', { kind: 'playlist', id: p.id, name: cover });
    return { ...p, ...q };
  };
  // the laptop tool's way: a release tagged with `mycel.py tag` (old tags and a cover inside the stored files)
  const lap = await newList('release', { title: 'Laptop Release', artist: 'Test Artist', date: '2020' }, [d], await putCover('old.jpg', 'oldcover01'));
  const tagged = tool('tag', lap.slug);
  check(tagged.status === 0, 'mycel.py tag wrote old tags into the stored files', tagged.status ? tagged.stderr.slice(-300) : '');
  all = await rows();
  check(readId3(stored(d, 'mp3'))?.frames.APIC && readFlac(stored(d, 'flac'))?.blocks.some(x => x.type === 6), 'the laptop file now has a cover inside');

  const REL = { title: 'Tëst Release – Ünïcode', artist: 'Test Artist', label: 'Test Label', catno: 'TST001', date: '2025-03-04', credit: 'Mastered by Mäx Mustermann', coverSize: 900 };
  const SINGLE = { title: 'Earlier Single', artist: 'Test Artist', date: '2024-01-01', coverSize: 500 };
  const rel = await newList('release', REL, [a, b, c, d], await putCover('cover.jpg', 'relcover01'));
  const single = await newList('release', SINGLE, [b], await putCover('single.jpg', 'sglcover01'));
  const pl = await newList('playlist', { title: 'Test Playlist' }, [b, e]);
  await newList('release', { title: 'Secret Earlier Release', artist: 'Test Artist', date: '2023-01-01', visibility: 'private' }, [b]);   // not out: never named in a file
  await api('POST', `/api/admin/track/${a}`, { title: 'Ä Title — with ünïcode', artist: '', bpm: '128', key: 'Am', isrc: 'DEA000000002', genre: 'Techno', remixer: 'Some Remixer' });
  await api('POST', `/api/admin/track/${b}`, { title: 'Bee Track', artist: 'Guest Artist', year: '2023', genre: '' });
  await api('POST', `/api/admin/track/${c}`, { title: 'Sea Track', artist: '' });
  await api('POST', `/api/admin/track/${d}`, { title: 'Dee Track', artist: '' });
  await api('POST', `/api/admin/track/${e}`, { title: 'Eee Track', artist: 'Another One' });
  all = await rows();
  const relOrder = [a, b, c, d], lossless = id => all[id].flac_size > 0;
  const want = (id, album, n, total) => expectFor(all[id], album, n, total);

  /* ---------------------------------------------------------------- what registration found */
  console.log('\nwhere the audio starts, found when a file is registered');
  for (const [id, name] of [[a, 'browser WAV'], [b, 'uploaded MP3 with tags'], [c, 'uploaded FLAC with tags'], [e, 'uploaded FLAC, huge cover'], [d, 'laptop tool, after mycel.py tag']]) {
    const t = all[id], issues = [];
    for (const fmt of ['mp3', 'flac']) {
      if (!t[fmt + '_size']) continue;
      const raw = stored(id, fmt), at = audioAt(raw, fmt);
      if (t[fmt + '_at'] !== at) issues.push(`${fmt}_at ${t[fmt + '_at']}, should be ${at}`);
      const acrc = (await import('node:zlib')).crc32(raw.subarray(at));
      if (t[fmt + '_acrc'] !== null && t[fmt + '_acrc'] !== acrc) issues.push(`${fmt}_acrc wrong`);
      if (t[fmt + '_acrc'] === null && !(id === e && fmt === 'flac')) issues.push(`${fmt}_acrc not found`);
      if (fmt === 'flac' && Buffer.from(t.flac_info || '', 'base64').toString('hex') !== raw.subarray(8, 42).toString('hex')) issues.push('flac_info wrong');
    }
    check(!issues.length, name, issues.join('; '));
  }
  check(all[e].flac_acrc === null && all[e].flac_at > 2e6, 'huge cover: too many bytes before the audio to work out its CRC in one request', `at ${all[e].flac_at}`);

  /* ---------------------------------------------------------------- single files from the release */
  console.log('\nsingle downloads from the release');
  const single1 = {};
  for (const [i, id] of relOrder.entries()) {
    for (const fmt of lossless(id) ? ['mp3', 'flac'] : ['mp3']) {
      const r = await get(`/dl/${id}?p=${rel.slug}&fmt=${fmt}`), raw = stored(id, fmt);
      single1[id + fmt] = r.buf;
      const diff = [...compareTags(r.buf, fmt, want(id, REL, i + 1, 4)), ...compareAudio(r.buf, fmt, raw)];
      if (r.headers.get('content-length') !== String(r.buf.length)) diff.push('content-length wrong');
      check(r.status === 200 && !diff.length, `${all[id].title} (${fmt})`, diff.join('; '));
    }
  }
  check(!single1[b + 'mp3'].includes(Buffer.from('An Old Title')) && !single1[c + 'flac'].includes(Buffer.from('An Old Title')), 'the old tags inside uploaded files are gone');
  const retag = await get(`/dl/${d}?p=${rel.slug}&fmt=flac&as=retag`);
  check(retag.buf.equals(stored(d, 'flac')), '?as=retag still gives the stored file as it is (for mycel.py tag)');

  /* ---------------------------------------------------------------- resume */
  console.log('\nrange requests (resume)');
  for (const fmt of ['mp3', 'flac']) {
    const full = single1[a + fmt], L = full.length, H = fmt === 'mp3' ? readId3(full).size : readFlac(full).size;
    const ranges = [[0, 9], [5, H + 100], [H - 1, H], [H, H + 4999], [H + 777, L - 1], [L - 10, null], [null, 1000], [0, null], [3, L + 5000]];
    const bad = [];
    for (const [s, z] of ranges) {
      const spec = `bytes=${s ?? ''}-${z ?? ''}`, r = await get(`/dl/${a}?p=${rel.slug}&fmt=${fmt}`, { range: spec });
      const from = s ?? L - z, to = s === null ? L - 1 : Math.min(z ?? L - 1, L - 1);
      if (r.status !== 206 || !r.buf.equals(full.subarray(from, to + 1)) || r.headers.get('content-range') !== `bytes ${from}-${to}/${L}`) bad.push(`${spec}: ${r.status} ${r.headers.get('content-range')} ${r.buf.length} bytes`);
    }
    const past = await get(`/dl/${a}?p=${rel.slug}&fmt=${fmt}`, { range: `bytes=${L}-` });
    if (past.status !== 416) bad.push(`past the end: ${past.status}`);
    const head = await get(`/dl/${a}?p=${rel.slug}&fmt=${fmt}`, {}, 'HEAD');
    if (head.headers.get('content-length') !== String(L) || head.headers.get('accept-ranges') !== 'bytes') bad.push('HEAD');
    const again = await get(`/dl/${a}?p=${rel.slug}&fmt=${fmt}`);
    if (!again.buf.equals(full) || again.headers.get('etag') !== head.headers.get('etag')) bad.push('a second download differs');
    check(!bad.length, `${fmt}: ${ranges.length} ranges, past the end, HEAD and a second download are the same bytes`, bad.join('; '));
  }

  /* ---------------------------------------------------------------- zips */
  console.log('\nzips');
  const zipCheck = async (path, label, expect) => {
    const r = await get(path), p = save('z.zip', r.buf), t = testzip(p);
    check(r.status === 200 && t.startsWith('good'), `${label}: zipfile.testzip()`, `${r.status} ${t}`);
    const files = Object.fromEntries(Object.entries(unzip(p)).map(([k, v]) => [k, Buffer.from(v, 'base64')]));
    const diff = expect(files);
    check(!diff.length, `${label}: every file is what it should be`, diff.join('; '));
    return files;
  };
  const byName = (files, id) => Object.entries(files).find(([k]) => k.includes(all[id].title))?.[1];
  for (const fmt of ['mp3', 'flac']) {
    await zipCheck(`/dl/zip?p=${rel.slug}&fmt=${fmt}`, `release (${fmt})`, files => relOrder.flatMap(id => {
      const f = fmt === 'flac' && lossless(id) ? 'flac' : 'mp3', got = byName(files, id);
      return got && got.equals(single1[id + f]) ? [] : [`${all[id].title}: not the same as its single download`];
    }).concat(files['cover.jpg']?.equals(readFileSync(join(dir, 'cover.jpg'))) ? [] : ['cover.jpg']));
  }

  /* the playlist: the release a track first came out on; the playlist's name only for a track on no release */
  console.log('\nfrom a playlist');
  {
    const r = await get(`/dl/${b}?p=${pl.slug}&fmt=mp3`), diff = compareTags(r.buf, 'mp3', want(b, SINGLE, 1, 1));
    check(!diff.length && !r.buf.includes(Buffer.from('Secret Earlier')), 'a track from the playlist is tagged with the public release it first came out on (album, number, cover), not an earlier private one', diff.join('; '));
    const own = site.object(`covers/${all[e].cover}.jpg`, join(dir, 'own.jpg')) && probe(join(dir, 'own.jpg')).streams[0].width;
    const r2 = await get(`/dl/${e}?p=${pl.slug}&fmt=flac`), diff2 = [...compareTags(r2.buf, 'flac', want(e, { title: 'Test Playlist', artist: 'Test Artist', coverSize: own }, 2, 2)), ...compareAudio(r2.buf, 'flac', stored(e, 'flac'))];
    check(!diff2.length, 'a track on no release is tagged with the playlist; a huge cover inside is replaced in a single download', diff2.join('; '));
    await zipCheck(`/dl/zip?p=${pl.slug}&fmt=flac`, 'playlist (FLAC)', files => {
      const out = [], bee = byName(files, b), eee = byName(files, e);
      if (!bee || compareTags(bee, 'mp3', want(b, SINGLE, 1, 1)).length) out.push('Bee Track tags');
      if (!eee || !eee.equals(stored(e, 'flac'))) out.push('Eee Track (huge cover) should go out as stored, its CRC is not known');
      return out;
    });
  }

  /* ---------------------------------------------------------------- a bought zip */
  console.log('\na bought zip (FLAC + MP3)');
  sql(`UPDATE tracks SET sale=1`);
  sql(`INSERT INTO orders(token, status, env, kind, playlist_id, title, tier, cents, currency, email, created, paid, expires) VALUES('testorder1', 'paid', 'sandbox', 'release', '${rel.id}', 'x', 'lossless', 100, 'EUR', 'buyer@example.com', 0, 0, 9e9)`);
  await zipCheck('/dl/order/testorder1/zip?fmt=flac', 'bought release', files => {
    const out = [];
    for (const id of relOrder) for (const [dirName, f] of [['FLAC/', lossless(id) ? 'flac' : 'mp3'], ['MP3/', 'mp3']]) {
      const got = Object.entries(files).find(([k]) => k.startsWith(dirName) && k.includes(all[id].title))?.[1];
      if (!got || !got.equals(single1[id + f])) out.push(`${dirName}${all[id].title}`);
    }
    return out;
  });
  const bought = await get(`/dl/order/testorder1/t/${c}?fmt=flac`);
  check(bought.buf.equals(single1[c + 'flac']), 'a bought single file is the same as the free one');

  /* ---------------------------------------------------------------- an edit shows in the next download */
  console.log('\nan edited title');
  await api('POST', `/api/admin/track/${c}`, { title: 'Sea Track (Edited)' });
  await api('POST', `/api/admin/playlist/${rel.id}`, { label: 'Another Label' });
  all = await rows();
  const REL2 = { ...REL, label: 'Another Label' };
  for (const fmt of ['mp3', 'flac']) {
    const r = await get(`/dl/${c}?p=${rel.slug}&fmt=${fmt}`), diff = [...compareTags(r.buf, fmt, want(c, REL2, 3, 4)), ...compareAudio(r.buf, fmt, stored(c, fmt))];
    check(!diff.length, `single ${fmt}: new title and label`, diff.join('; '));
  }
  await zipCheck(`/dl/zip?p=${rel.slug}&fmt=flac`, 'release zip after the edit', files => {
    const got = byName(files, c);
    return got ? compareTags(got, 'flac', want(c, REL2, 3, 4)) : ['Sea Track (Edited) missing'];
  });

  /* ---------------------------------------------------------------- files from before A5 */
  console.log('\nfiles registered before A5 (nothing known yet): found on the first download');
  sql('UPDATE tracks SET mp3_at=NULL, mp3_acrc=NULL, flac_at=NULL, flac_acrc=NULL, flac_info=NULL');
  sql('DELETE FROM cover_crc');
  await zipCheck(`/dl/zip?p=${rel.slug}&fmt=flac`, 'release zip, first time', files => relOrder.flatMap(id => {
    const f = lossless(id) ? 'flac' : 'mp3', got = byName(files, id);
    return got && compareTags(got, f, want(id, REL2, relOrder.indexOf(id) + 1, 4)).length === 0 ? [] : [all[id].title];
  }));
  const after = await rows();
  check(relOrder.every(id => lossless(id) ? after[id].flac_at !== null && after[id].flac_acrc !== null && after[id].flac_info : after[id].mp3_at !== null && after[id].mp3_acrc !== null), 'saved on the tracks for next time');
  check(sql('SELECT COUNT(*) AS n FROM cover_crc')[0].n >= 1, 'the cover’s CRC is saved');
  sql('UPDATE tracks SET mp3_at=NULL, mp3_acrc=NULL, flac_at=NULL, flac_acrc=NULL, flac_info=NULL');
  const one = await get(`/dl/${d}?p=${rel.slug}&fmt=flac`);
  check(!compareTags(one.buf, 'flac', want(d, REL2, 4, 4)).length && !compareAudio(one.buf, 'flac', stored(d, 'flac')).length, 'a single download of a file from before A5 (laptop tool, old cover inside)');

  /* ---------------------------------------------------------------- WAV and AIFF are made from the FLAC in the browser */
  console.log('\nthe tagged FLAC decodes in the browser (WAV and AIFF are made from it)');
  for (const engine of ['webkit', 'chromium']) {
    const br = engine === 'chromium' ? browser : await pw.webkit.launch();
    const cx = await br.newContext();
    await cx.addCookies([{ name: 'site_s', value: site.session, url: site.front, httpOnly: true, sameSite: 'Lax' }]);
    const pg = await cx.newPage();
    await pg.goto(site.front + '/legal');
    const res = await pg.evaluate(async urls => {
      const out = [];
      for (const u of urls) {
        const b = await (await fetch(u)).arrayBuffer();
        try { const x = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(b); out.push(x.length + ':' + x.numberOfChannels); } catch (er) { out.push('error ' + er.message); }
      }
      return out;
    }, [`/dl/${a}?p=${rel.slug}&fmt=flac&as=wav`, `/dl/${a}?p=${rel.slug}&fmt=flac&as=retag`, `/dl/${d}?p=${rel.slug}&fmt=flac&as=aiff`, `/dl/${d}?p=${rel.slug}&fmt=flac&as=retag`]);
    check(!res.some(x => x.startsWith('error')) && res[0] === res[1] && res[2] === res[3], `${engine}: tagged FLAC decodes to as many samples as the stored one`, res.join(', '));
    if (br !== browser) await br.close();
  }

  /* ---------------------------------------------------------------- A5b: WAV and AIFF with tags */
  console.log('\nWAV and AIFF made in the browser, with tags (A5b)');
  {
    const id3 = await get(`/dl/${a}?p=${rel.slug}&fmt=flac&as=wav&tags=id3`), mp3 = await get(`/dl/${a}?p=${rel.slug}&fmt=mp3`);
    const n = readId3(id3.buf)?.size;
    check(n && id3.buf.subarray(0, n).equals(mp3.buf.subarray(0, readId3(mp3.buf).size)) && id3.buf.subarray(n).equals(single1[a + 'flac'].length === id3.buf.length - n ? single1[a + 'flac'] : await get(`/dl/${a}?p=${rel.slug}&fmt=flac`).then(r => r.buf)),
      'tags=id3: the same ID3 block as the MP3’s, then the tagged FLAC');
    const old = await get(`/dl/${a}?p=${rel.slug}&fmt=flac&as=wav`);
    check(old.buf.toString('latin1', 0, 4) === 'fLaC', 'without tags=id3 (a page from before) the plain tagged FLAC, as before');
  }
  const riff = (b, aiff) => {   // the chunks, and whether the sizes add up
    const out = {}, rd = o => aiff ? b.readUInt32BE(o) : b.readUInt32LE(o);
    let o = 12; while (o + 8 <= b.length) { const id = b.toString('latin1', o, o + 4), n = rd(o + 4); out[id] = b.subarray(o + 8, o + 8 + n); o += 8 + n + (n & 1); }
    return { chunks: out, ok: o === b.length && rd(4) + 8 === b.length };
  };
  const wavWant = { [a]: [want(a, REL2, 1, 4), 'a plain WAV (16 bit)'], [d]: [want(d, REL2, 4, 4), 'laptop file (24 bit, 48 kHz)'] };
  for (const engine of ['webkit', 'chromium', 'firefox']) {
    const br = engine === 'chromium' ? await pw.chromium.launch({ channel: 'chromium' }) : await pw[engine].launch();
    const cx = await br.newContext({ acceptDownloads: true });
    await cx.addCookies([{ name: 'site_s', value: site.session, url: site.front, httpOnly: true, sameSite: 'Lax' }]);
    const pg = await cx.newPage(), errs = [];
    pg.on('pageerror', er => errs.push(er.message));
    await pg.goto(`${site.front}/p/${rel.slug}`); await pg.waitForSelector('.row');
    for (const [id, [w, label]] of Object.entries(wavWant)) for (const fmt of ['wav', 'aiff']) {
      const dl = pg.waitForEvent('download', { timeout: 120000 });
      await pg.evaluate(([i, sl, f]) => { const x = document.createElement('a'); x.href = `/dl/${i}?p=${sl}&fmt=${f}`; document.body.append(x); x.click(); x.remove(); }, [id, rel.slug, fmt]);
      const file = join(dir, `${engine}-${id}.${fmt}`); await (await dl).saveAs(file);
      const buf = readFileSync(file), diff = [], got = tagsOf(file), r = riff(buf, fmt === 'aiff');
      if (!r.ok) diff.push('chunk sizes do not add up');
      const tag = r.chunks[fmt === 'aiff' ? 'ID3 ' : 'id3 '];
      // the reference through the same address as the page: the site's address is inside the tags
      const ref = Buffer.from(await (await fetch(`${site.front}/dl/${id}?p=${rel.slug}&fmt=mp3`, { headers: { cookie: 'site_s=' + site.session } })).arrayBuffer()), refId3 = ref.subarray(0, readId3(ref).size);
      if (!tag || !tag.equals(refId3)) diff.push('ID3 chunk is not the MP3’s ID3 block');
      for (const [k, v] of [['title', w.title], ['artist', w.artist], ['album', w.album], ['date', w.date], ['track', w.track]]) if (got[k] !== v) diff.push(`${k}: got ${JSON.stringify(got[k])}, expected ${JSON.stringify(v)}`);
      if (fmt === 'wav') {   // LIST/INFO, for Windows Explorer
        const list = r.chunks.LIST, info = {};
        if (list?.toString('latin1', 0, 4) === 'INFO') for (let o = 4; o + 8 <= list.length;) { const k = list.toString('latin1', o, o + 4), n = list.readUInt32LE(o + 4); info[k] = list.toString('utf8', o + 8, o + 8 + n).replace(/\0+$/, ''); o += 8 + n + (n & 1); }
        for (const [k, v] of [['INAM', w.title], ['IART', w.artist], ['IPRD', w.album], ['ITRK', w.track], ['ICRD', String(w.date).slice(0, 4)], ['IGNR', w.genre || undefined], ['ICMT', w.comment || undefined]]) if (info[k] !== v) diff.push(`LIST ${k}: got ${JSON.stringify(info[k])}, expected ${JSON.stringify(v)}`);
      }
      const v = probe(file).streams.find(x => x.codec_type === 'video');
      if (!v || v.width !== w.cover) diff.push(`cover ${v ? v.width : 'missing'}`);
      if (pcm(file) !== pcm(save('st.flac', stored(id, 'flac')))) diff.push('samples differ from the stored FLAC');
      check(!diff.length && !errs.length, `${engine}: ${fmt.toUpperCase()} of the ${label}: tags, cover, LIST/INFO, chunk sizes, the master’s exact samples`, [...diff, ...errs].join('; '));
    }
    await br.close();
  }
  {   // a bought file: same tags (the order's own address)
    const br = await pw.webkit.launch(), cx = await br.newContext({ acceptDownloads: true }), pg = await cx.newPage();
    await pg.goto(`${site.front}/order/testorder1`); await pg.waitForSelector('a[href*="/dl/order/"]');
    const dl = pg.waitForEvent('download', { timeout: 120000 });
    await pg.evaluate(i => { const x = document.createElement('a'); x.href = `/dl/order/testorder1/t/${i}?fmt=wav`; document.body.append(x); x.click(); x.remove(); }, a);
    const file = join(dir, 'bought.wav'); await (await dl).saveAs(file);
    const got = tagsOf(file);
    check(got.title === all[a].title && got.album === REL2.title && pcm(file) === pcm(save('st.flac', stored(a, 'flac'))), 'a bought WAV (WebKit): tags and the master’s samples', JSON.stringify(got));
    await br.close();
  }

  /* ---------------------------------------------------------------- A5b: the check before you offer, and "Tags OK" */
  console.log('\nthe check before you offer and “Tags OK” (A5b)');
  {
    const pg = await (await browser.newContext()).newPage();
    await pg.goto(site.front + '/legal');
    await pg.waitForFunction(() => typeof S !== 'undefined' && S.site);
    const res = await pg.evaluate(() => {
      const titles = ['05_Init_160BPM_v3', 'Init 160 BPM', 'Track v2', 'Song.wav', '05 - Init', '05Init', 'Ä Title — with ünïcode', 'Love 2-Step', '99 Problems', 'Final Countdown', 'Bee Track'];
      const flagged = titles.filter(t => FILE_LIKE.test(t));
      const all = offerIssues({ kind: 'release' }, [{ id: 'x', title: 'a_b', artist: '', notag: true }]).map(i => i.what);
      const none = offerIssues({ kind: 'release', cover: 'c', date: '2025', artist: 'A' }, [{ id: 'x', title: 'Fine', artist: '' }]).length;
      const pl = offerIssues({ kind: 'playlist', cover: 'c' }, []).length;
      return { flagged, all, none, pl };
    });
    check(JSON.stringify(res.flagged) === JSON.stringify(['05_Init_160BPM_v3', 'Init 160 BPM', 'Track v2', 'Song.wav', '05 - Init', '05Init']), 'titles that look like file names, and ones that don’t', res.flagged.join(' | '));
    check(JSON.stringify(res.all) === JSON.stringify(['cover', 'date', 'title', 'notag']) && res.none === 0 && res.pl === 0, 'what the check lists (no cover, no date, a file-name title, a file without fresh tags); nothing when all is there; a playlist needs no date', JSON.stringify(res));
    sql(`UPDATE tracks SET flac_at=-1 WHERE id='${c}'`);
    const sh = await api('GET', '/api/admin/shop'), mine = sh.playlists.find(p => p.id === rel.id);
    check(mine.tracks.find(t => t.id === c).notag === true && mine.tracks.filter(t => t.notag).length === 1 && !('tags_ok' in mine), 'Shop knows which file keeps its old tags; the hand-set “Tags OK” is gone');
    sql(`UPDATE tracks SET flac_at=NULL WHERE id='${c}'`);
    const note = tool('tag', '--dry-run', lap.slug);
    check(note.stdout.includes('Not needed any more'), 'mycel.py tag says it is no longer needed', (note.stdout + note.stderr).slice(-200));
  }
  await browser.close();
} catch (er) {
  console.log(er.stack);
  bad++;
} finally {
  site.stop();
  if (!process.env.KEEP) rmSync(dir, { recursive: true, force: true });
  console.log(`\n${count - bad} of ${count} checks passed${bad ? `, ${bad} failed` : ''}`);
  process.exit(bad ? 1 : 0);
}
