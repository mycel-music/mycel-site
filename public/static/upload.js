/* The upload engine: chosen files → converted in this browser → on the site. No page of its own.
     const up = await import('/static/upload.js');
     const test = await up.selfTest();                 { ok, flac, mp3 }: run it before anyone picks files
     const q = new up.Queue();
     const job = q.add(file, { folder, release, original, known });   see Job
     job.on = e => …                                   what happens, see Job.tell()
     await job.finished                                the finished job, whatever its state
   upload-worker.js does the work, one worker per file; upload-pcm.js reads files. Nothing is sent as a stream (Safari can't):
   every part is one XMLHttpRequest. What is already sent is remembered in this browser, so choosing the same file again
   continues after the last finished part, also after a reload. */
import { sniff, skipId3, Unsupported, crc32 } from './upload-pcm.js';

const API = '/api/admin/upload/';
const newWorker = () => new Worker(new URL('./upload-worker.js', import.meta.url));
const token = n => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/* a worker that answers once */
const ask = (msg, handle) => new Promise((ok, no) => {
  const w = newWorker(), end = (fn, v) => { w.terminate(); fn(v); };
  w.onerror = e => { e.preventDefault?.(); end(no, new Error('Part of the upload could not be loaded. Reload the page and try again.')); };
  w.onmessage = ({ data }) => (data.error ? end(no, Object.assign(new Error(data.error.message), data.error)) : 'done' in data ? end(ok, data.done) : handle?.(data, w));
  w.postMessage(msg);
});

/* Does this browser make exactly the bytes it should? If someone put their own build of LAME on the site and it makes
   other bytes, its MP3 is checked instead (then `own` is true). Without the FLAC encoder the original is stored instead; without the
   MP3 encoder this browser can't upload. */
export async function selfTest() {
  try { const r = await ask({ test: 1 }, answerDecode); return { ok: r.flac && r.mp3, ...r }; } catch (e) { return { ok: false, flac: false, mp3: false, error: e.message }; }
}

/* What a file is recognised by: its size, a hash of its first and last megabyte, and a checksum of the whole file.
   The checksum is what tells apart files of equal length that begin and end alike (stems of one track, with silence at
   both ends). The same as fingerprint() in tools/mycel.py: either one recognises what the other uploaded. */
export async function fingerprint(file) {
  const M = 1 << 20, parts = [file.slice(0, M)];
  if (file.size > 2 * M) parts.push(file.slice(file.size - M));
  const h = new Uint8Array(await crypto.subtle.digest('SHA-1', await new Blob(parts).arrayBuffer()));
  let c = 0;
  for (let at = 0; at < file.size; at += 4 * M) c = crc32(new Uint8Array(await file.slice(at, at + 4 * M).arrayBuffer()), c);
  return `${file.size}-${Array.from(h, b => b.toString(16).padStart(2, '0')).join('').slice(0, 16)}-${c.toString(16).padStart(8, '0')}`;
}
/* Is the stored fingerprint this file's? Sites still hold the earlier, short form (no checksum) for files uploaded
   before: that one counts when size and both ends match. */
export const sameFile = (stored, fp) => !!stored && (stored === fp || stored === fp.split('-').slice(0, 2).join('-'));

/* every stored or removed file: [{ id, path, fingerprint, mp3_size, removed? }] */
export async function known() {
  const r = await fetch(API + 'known', { headers: { 'X-Site': '1' } }).catch(() => { throw Object.assign(new Error('The connection is lost. Try again.'), { code: 'connection' }); });
  if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'You are signed out. Sign in again.' : 'The site is not answering properly. Try again later.'), { code: r.status === 401 ? 'signed-out' : 'connection' });
  return r.json();
}

/* ---------------------------------------------------------------- tags
   Named and chosen as ffmpeg gives them to tools/mycel.py, so a track gets the same details from either. A damaged tag
   never stops an upload: what can be read is used. */
const str = (b, enc) => {
  const t = new TextDecoder(enc).decode(b), end = t.indexOf('\0');
  return (end < 0 ? t : t.slice(0, end)).trim();
};
const latin = b => Array.from(b, x => String.fromCharCode(x)).join('').split('\0')[0].trim();
const utf8 = b => { try { return new TextDecoder('utf-8', { fatal: true }).decode(b).split('\0')[0].trim(); } catch { return latin(b); } };
const id3Text = (code, b) => (code === 0 ? latin(b) : code === 3 ? str(b, 'utf-8') : b[0] === 0xfe && b[1] === 0xff ? str(b.subarray(2), 'utf-16be') : b[0] === 0xff && b[1] === 0xfe ? str(b.subarray(2), 'utf-16le') : str(b, code === 2 ? 'utf-16be' : 'utf-16le'));
const ID3 = { TIT2: 'title', TPE1: 'artist', TPE4: 'tpe4', TBPM: 'tbpm', TKEY: 'tkey', TSRC: 'tsrc', TCON: 'genre', TDRC: 'date', TYER: 'year', TALB: 'album', TRCK: 'track',
  TT2: 'title', TP1: 'artist', TP4: 'tpe4', TBP: 'tbpm', TKE: 'tkey', TRC: 'tsrc', TCO: 'genre', TYE: 'year', TAL: 'album', TRK: 'track' };
const RIFF = { INAM: 'title', IART: 'artist', IGNR: 'genre', ICRD: 'date', IPRD: 'album', IPRT: 'track', ITRK: 'track' };
const GENRES = ('Blues,Classic Rock,Country,Dance,Disco,Funk,Grunge,Hip-Hop,Jazz,Metal,New Age,Oldies,Other,Pop,R&B,Rap,Reggae,Rock,Techno,Industrial,Alternative,Ska,Death Metal,Pranks,Soundtrack,' +
  'Euro-Techno,Ambient,Trip-Hop,Vocal,Jazz+Funk,Fusion,Trance,Classical,Instrumental,Acid,House,Game,Sound Clip,Gospel,Noise').split(',');

function parseId3(b, tags, pic) {
  const ver = b[3], whole = b[5] & 128, n4 = (o, safe) => (safe ? (b[o] & 127) << 21 | (b[o + 1] & 127) << 14 | (b[o + 2] & 127) << 7 | (b[o + 3] & 127) : (b[o] << 24 | b[o + 1] << 16 | b[o + 2] << 8 | b[o + 3]) >>> 0);
  const unsync = x => { const out = new Uint8Array(x.length); let k = 0; for (let i = 0; i < x.length; i++) { out[k++] = x[i]; if (x[i] === 255 && x[i + 1] === 0) i++; } return out.subarray(0, k); };
  if (ver < 2 || ver > 4) return;
  if (whole && ver < 4) { const head = b.subarray(0, 10), rest = unsync(b.subarray(10)); b = new Uint8Array(10 + rest.length); b.set(head); b.set(rest, 10); }
  let o = 10;
  if (b[5] & 64 && ver > 2) o += ver === 4 ? n4(o, true) : n4(o) + 4;
  const head = ver === 2 ? 6 : 10;
  while (o + head <= b.length && b[o]) {
    const id = latin(b.subarray(o, o + (ver === 2 ? 3 : 4))), size = ver === 2 ? b[o + 3] << 16 | b[o + 4] << 8 | b[o + 5] : n4(o + 4, ver === 4);
    let d = b.subarray(o + head, o + head + size);
    if (o + head + size > b.length) break;
    if (ver === 4) { const fl = b[o + 9]; if (fl & 1) d = d.subarray(4); if (fl & 2 || whole) d = unsync(d); if (fl & 12) d = d.subarray(0, 0); }
    if (d.length > 1) {
      if (id === 'TXXX' || id === 'TXX') {
        const code = d[0], wide = code === 1 || code === 2;
        let z = 1; while (z < d.length && (d[z] || (wide && d[z + 1]))) z += wide ? 2 : 1;
        const k = id3Text(code, d.subarray(1, z)).toLowerCase();
        if (k && !(k in tags)) tags[k] = id3Text(code, d.subarray(z + (wide ? 2 : 1)));
      } else if (id === 'APIC' || id === 'PIC') {
        const code = d[0], wide = code === 1 || code === 2;
        let z = 1; if (id === 'PIC') z = 4; else { while (z < d.length && d[z]) z++; z++; }
        z++;   // which picture it is (front, back, …)
        while (z < d.length && (d[z] || (wide && d[z + 1]))) z += wide ? 2 : 1;
        if (!pic.blob) pic.blob = new Blob([d.subarray(z + (wide ? 2 : 1)).slice()]);
      } else if (ID3[id] && !(ID3[id] in tags)) tags[ID3[id]] = id3Text(d[0], d.subarray(1));
    }
    o += head + size;
  }
  if (!tags.date && tags.year) tags.date = tags.year;
  const g = /^\(?(\d+)\)?$/.exec(tags.genre || '');
  if (g && GENRES[+g[1]]) tags.genre = GENRES[+g[1]];
}

function parseVorbis(b, tags) {
  const v = new DataView(b.buffer, b.byteOffset, b.length);
  let o = 4 + v.getUint32(0, true);
  const n = v.getUint32(o, true);
  o += 4;
  for (let i = 0; i < n && o + 4 <= b.length; i++) {
    const len = v.getUint32(o, true), t = new TextDecoder().decode(b.subarray(o + 4, o + 4 + len)), eq = t.indexOf('=');
    o += 4 + len;
    if (eq < 1) continue;
    const k = t.slice(0, eq).toLowerCase(), x = t.slice(eq + 1).trim();
    if (x) tags[k] = k in tags ? `${tags[k]};${x}` : x;   // ffmpeg joins repeated ones
  }
}

const bytesOf = async (file, a, n) => new Uint8Array(await file.slice(a, Math.min(file.size, a + n)).arrayBuffer());
const MAX_TAG = 32 << 20;   // bigger tags (huge pictures) are left out

/* → { tags, cover: Blob or null } */
export async function readTags(file, kind) {
  const tags = {}, pic = { blob: null };
  try {
    kind = kind || await sniff(file);
    if (kind === 'mp3') {
      const end = await skipId3(file);
      if (end && end <= MAX_TAG) parseId3(await bytesOf(file, 0, end), tags, pic);
      const v1 = file.size > 128 ? await bytesOf(file, file.size - 128, 128) : new Uint8Array(0);
      if (latin(v1.subarray(0, 3)) === 'TAG') {   // the old kind at the end: only where the new one says nothing
        const put = (k, a, b) => { const t = latin(v1.subarray(a, b)); if (t && !tags[k]) tags[k] = t; };
        put('title', 3, 33); put('artist', 33, 63); put('date', 93, 97);
        if (!tags.genre && GENRES[v1[127]]) tags.genre = GENRES[v1[127]];
      }
    } else if (kind === 'flac') {
      for (let o = 4, last = false; !last && o + 4 <= file.size;) {
        const h = await bytesOf(file, o, 4), type = h[0] & 127, size = h[1] << 16 | h[2] << 8 | h[3];
        last = !!(h[0] & 128);
        if (type === 4 || (type === 6 && !pic.blob)) {
          const b = await bytesOf(file, o + 4, size), v = new DataView(b.buffer);
          if (type === 4) parseVorbis(b, tags);
          else { let p = 4; p += 4 + v.getUint32(p); p += 4 + v.getUint32(p); p += 16; pic.blob = new Blob([b.slice(p + 4, p + 4 + v.getUint32(p))]); }
        }
        o += 4 + size;
      }
    } else {
      const le = kind === 'wav', info = {}, id3 = {};
      for (let o = 12; o + 8 <= file.size;) {
        const h = new DataView((await bytesOf(file, o, 8)).buffer), id = latin(new Uint8Array(h.buffer, 0, 4)), body = o + 8;
        let size = h.getUint32(4, le);
        if (id === 'data' && le && (!size || size === 0xffffffff)) break;   // RF64, or never finished: nothing to find after it
        if (/^id3$/i.test(id) && size <= MAX_TAG) parseId3(await bytesOf(file, body, size), id3, pic);
        else if (le && id === 'LIST' && size < 1 << 20) {
          const b = await bytesOf(file, body, size), v = new DataView(b.buffer);
          if (latin(b.subarray(0, 4)) === 'INFO') for (let p = 4; p + 8 <= b.length;) {
            const k = latin(b.subarray(p, p + 4)), n = v.getUint32(p + 4, true), t = utf8(b.subarray(p + 8, p + 8 + n));
            if (RIFF[k] && t) info[RIFF[k]] = t;
            p += 8 + n + (n & 1);
          }
        } else if (!le && (id === 'NAME' || id === 'AUTH') && size < 1 << 16) info[id === 'NAME' ? 'title' : 'artist'] = utf8(await bytesOf(file, body, size));
        o = body + size + (size & 1);
      }
      Object.assign(tags, info, id3);
    }
  } catch { /* damaged tags: keep what was read */ }
  for (const k of Object.keys(tags)) if (!tags[k]) delete tags[k];
  return { tags, cover: pic.blob && pic.blob.size ? pic.blob : null };
}

export function niceTitle(name, tags = {}) {
  return tags.title || name.replace(/\.[^.]*$/, '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim() || 'Untitled';
}

/* what the site stores about a track, from its tags (the same fields as push() in tools/mycel.py) */
export function metaOf(file, tags, path) {
  const ext = (/\.([^.]+)$/.exec(file.name) || [])[1] || '';
  return { path: path || file.webkitRelativePath || file.name, title: niceTitle(file.name, tags), artist: tags.artist || null, remixer: tags.remixer || tags.tpe4 || null,
    bpm: tags.tbpm || tags.bpm || null, key: tags.initialkey || tags.tkey || null, isrc: tags.isrc || tags.tsrc || null, year: (tags.date || '').slice(0, 4) || null,
    genre: tags.genre || null, lyrics: tags.lyrics || null, src_ext: ext.toLowerCase().replace('wave', 'wav') };
}

/* both sizes of a cover as JPEG, or null if the picture can't be read */
export async function coverSizes(blob) {
  let bmp;
  try {
    bmp = await createImageBitmap(blob);
    const make = max => new Promise((ok, no) => {
      const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
      const g = c.getContext('2d');
      g.fillStyle = '#fff';   // JPEG has no transparency
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(bmp, 0, 0, c.width, c.height);
      c.toBlob(b => (b ? ok(b) : no(new Error('no picture'))), 'image/jpeg', 0.9);
    });
    return { large: await make(1400), small: await make(480) };
  } catch { return null; } finally { bmp?.close?.(); }
}

/* a piece of an MP3 (see mp3Peaks in the worker), as mono */
async function decodePiece({ data, rate }) {
  const C = window.OfflineAudioContext || window.webkitOfflineAudioContext, a = await new C(1, 1, rate).decodeAudioData(data);
  const x = a.getChannelData(0), out = new Float32Array(x.length);
  if (a.numberOfChannels === 1) out.set(x);
  else { const y = a.getChannelData(1); for (let i = 0; i < x.length; i++) out[i] = (x[i] + y[i]) / 2; }
  return out;
}

const answerDecode = async (data, w) => {
  if (!data.decode) return;
  try { const pcm = await decodePiece(data.decode); w.postMessage({ pcm }, [pcm.buffer]); } catch { w.postMessage({ pcmError: 1 }); }
};

/* The sound fingerprint of a track that is already on the site, from its stored MP3 (see listen() in the worker), saved
   with the track. on(part): how far it is, 0–1. Rejects with { code, message } like an upload. */
export async function listen(id, on) {
  const sound = await ask({ listen: { url: '/media/s/' + id } }, (data, w) => { if (data.progress) on?.(data.progress.read); else return answerDecode(data, w); });
  const r = await fetch(`/api/admin/sound/track/${id}`, { method: 'PUT', headers: { 'X-Site': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(sound) }).catch(() => null);
  if (!r || !r.ok) throw Object.assign(new Error(r && r.status === 401 ? 'You are signed out. Sign in again.' : 'The fingerprint could not be saved. Try again.'), { code: r && r.status === 401 ? 'signed-out' : 'connection' });
  return sound;
}

/* ---------------------------------------------------------------- the queue */
/* One file. Options:
     folder / release   where the track goes: a private playlist by name, or a release by its address
     path               what to remember as its path (otherwise the chosen folder's path, or the file name)
     original           keep the WAV or AIFF too
     known              what to do with a file that is already on the site: 'skip' (default), 'replace' its audio, or 'new'
     replace            the id of a track whose audio this file replaces, whatever it is called
     title, artist, …   details that win over the tags
   States: waiting, checking, working, done, skipped, failed, cancelled. */
export class Job {
  constructor(queue, file, opts) {
    Object.assign(this, { queue, file, opts, state: 'waiting', on: null });
    this.renew();
  }
  renew() { this.finished = new Promise(ok => { this.end = ok; }); }
  /* on({ type, … }): state, details (tags and cover are read), format, progress { read, sent, made, copy, peaks, of },
     retry { seconds, lost, held }, through (a request got through after failed tries), note ('no-resume': can't continue after a reload) */
  tell(type, more = {}) { try { this.on?.({ type, job: this, ...more }); } catch (e) { console.error(e); } }
  set(state) {
    if (this.state === 'cancelled') return;
    this.state = state;
    this.tell('state', { state });
    if (['done', 'skipped', 'failed', 'cancelled'].includes(state)) this.end(this);
  }
  /* details changed while the file is being sent: counts until the track is registered */
  edit(details) { Object.assign(this.opts, details); if (this.meta) Object.assign(this.meta, details); this.worker?.postMessage({ meta: details }); }
  retry() { if (this.state === 'failed') { this.error = null; this.renew(); this.set('waiting'); this.queue.next(); } }
  /* cancel() also makes the site drop what it already has; with keep, the same file continues later */
  async cancel({ keep = false } = {}) {
    if (['done', 'skipped', 'cancelled'].includes(this.state)) return;
    this.set('cancelled');
    this.kill?.();
    if (!keep && this.key) await withLock(this.key, () => ask({ drop: this.key }), true).catch(() => {});
  }
  async run() {
    const { file, opts } = this;
    this.set('checking');
    const kind = await sniff(file);
    this.fingerprint = await fingerprint(file);
    const list = await known(), old = list.find(k => sameFile(k.fingerprint, this.fingerprint) && !k.removed && k.mp3_size);
    this.old = old || null;
    this.removed = !old && list.some(k => k.removed && sameFile(k.fingerprint, this.fingerprint));   // deleted on the site before; choosing it here is deliberate
    const how = opts.known || 'skip';
    if (old && how === 'skip' && !opts.replace) return this.set('skipped');
    const target = opts.replace || (old && how === 'replace' ? old.id : null);
    const { tags, cover } = await readTags(file, kind), own = {};
    for (const k of ['title', 'artist', 'remixer', 'bpm', 'key', 'isrc', 'year', 'genre', 'lyrics', 'stage', 'folder', 'release']) if (opts[k] !== undefined) own[k] = opts[k];
    this.meta = { ...metaOf(file, tags, opts.path), ...own, fingerprint: this.fingerprint };
    this.cover = cover && await coverSizes(cover);
    if (this.state === 'cancelled') return;
    this.tell('details', { meta: this.meta, cover: this.cover });
    this.key = `${target || how === 'new' && `new:${this.meta.path}` || 'file'}|${this.fingerprint}|${opts.original ? 'original' : 'compact'}${this.queue.noFlac ? '|noflac' : ''}`;
    this.set('working');
    this.result = await withLock(this.key, () => new Promise((ok, no) => {
      if (this.state === 'cancelled') return ok(null);
      const w = this.worker = newWorker(), end = (fn, v) => { w.terminate(); this.worker = this.kill = null; fn(v); };
      this.kill = () => end(ok, null);
      w.onerror = e => { e.preventDefault?.(); end(no, Object.assign(new Error('Part of the upload could not be loaded, or this device ran out of memory. Reload the page and try again.'), { code: 'load' })); };
      w.onmessage = async ({ data }) => {
        if (data.error) return end(no, Object.assign(new Error(data.error.message), data.error));
        if (data.done) return end(ok, data.done);
        if (data.decode) await answerDecode(data, w);
        else if (data.id) this.id = data.id;
        else if (data.format) this.tell('format', { format: this.format = data.format });
        else if (data.progress) this.tell('progress', data.progress);
        else if (data.retry) this.tell('retry', data.retry);
        else if (data.through) this.tell('through');
        else if (data.note) this.tell('note', { note: data.note });
      };
      w.postMessage({ job: { file, key: this.key, target, newId: token(6), original: !!opts.original, noFlac: this.queue.noFlac, meta: this.meta,
        cover: this.cover, coverName: token(8), waits: this.queue.waits, sound: !!this.queue.sound } });
    }));
    if (this.result) this.set('done');
  }
}

/* one upload at a time per file, in all tabs. The same file twice in one batch meets its own lock: say so truthfully */
const held = new Set();
function withLock(key, fn, wait = false) {
  if (!navigator.locks) return fn();
  return navigator.locks.request('mycel-upload|' + key, { ifAvailable: !wait }, async lock => {
    if (!lock) throw Object.assign(new Error(held.has(key) ? 'The same file is in this upload twice. It is uploaded once.' : 'This file is already being uploaded in another tab.'), { code: 'busy' });
    held.add(key);
    try { return await fn(); } finally { held.delete(key); }
  });
}

export class Queue {
  /* atOnce: 2 files on a computer, 1 on a phone or tablet (A0 only measured one at a time there)
     sound: also make each track's sound fingerprint (sound.js; the caller knows whether the model is in the site's storage) */
  constructor({ atOnce, noFlac = false, waits, sound = false } = {}) {
    this.atOnce = atOnce || (matchMedia('(pointer: coarse)').matches ? 1 : 2);
    Object.assign(this, { noFlac, waits, sound, jobs: [] });
    document.addEventListener('visibilitychange', this.awake = () => this.wake());
  }
  add(file, opts = {}) {
    const job = new Job(this, file, { ...opts });
    this.jobs.push(job);
    queueMicrotask(() => this.next());   // so the caller can set job.on first
    return job;
  }
  get busy() { return this.jobs.filter(j => ['checking', 'working'].includes(j.state)).length; }
  next() {
    for (const job of this.jobs) {
      if (this.busy >= this.atOnce) break;
      if (job.state !== 'waiting') continue;
      job.run().catch(e => {
        job.worker = job.kill = null;
        const gone = ['NotReadableError', 'NotFoundError'].includes(e?.name);
        job.error = { code: e instanceof Unsupported ? 'unsupported' : gone ? 'unreadable' : e.code && typeof e.code === 'string' ? e.code : 'failed', detail: e.detail,
          message: gone ? 'This file can’t be read any more. It may have been moved or changed, or this device may be out of storage. Choose it again.' : e.message };
        job.set('failed');
      }).finally(() => this.next());
    }
    this.wake();
  }
  /* keeps the screen on while something is uploading; the browser lets go of it whenever the page is hidden */
  async wake() {
    const want = this.busy > 0 && document.visibilityState === 'visible';
    if (want && !this.lock && !this.asking) {
      this.asking = true;
      try {
        this.lock = await navigator.wakeLock?.request('screen') || null;
        this.lock?.addEventListener('release', () => { this.lock = null; });
      } catch {}
      this.asking = false;
      if (!this.busy) this.wake();
    } else if (!want && this.lock) { const l = this.lock; this.lock = null; l.release().catch(() => {}); }
  }
}
