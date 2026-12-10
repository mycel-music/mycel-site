/* Converts and sends one file, then ends. Made by upload.js. A classic worker, because the FLAC library needs importScripts().
   Memory is limited: at most BUFFERS buffers of PART bytes per file, used again and again (WebKit frees old ones late).
   When all of them are full or being sent, converting waits. The libraries (static/vendor/) are kept apart: each can be
   swapped for another build. The MP3 library must get its .wasm address from here; its own default is another website. */
const DIR = new URL('./', self.location.href).href;
self.FLAC_SCRIPT_LOCATION = DIR + 'vendor/';
const PART = 10 * 1024 * 1024, BUFFERS = 6, SPARE = 1 << 20, AT_ONCE = 2;
const API = '/api/admin/upload/', WEEK = 6 * 86400e3;   // R2 drops unfinished uploads after 7 days
let L, P;   // the two libraries' part, and upload-pcm.js

/* ---------------------------------------------------------------- errors: what upload.js shows, and whether trying again can help */
class Stop extends Error { constructor(code, message) { super(message); this.code = code; } }
const why = e => {
  if (e instanceof Stop) return { code: e.code, message: e.message };
  if (P && e instanceof P.Unsupported) return { code: 'unsupported', message: e.message };
  if (['NotReadableError', 'NotFoundError', 'SecurityError'].includes(e?.name)) return { code: 'unreadable', message: 'This file can’t be read any more. It may have been moved or changed, or this device may be out of storage. Choose it again.' };
  if (e?.name === 'QuotaExceededError') return { code: 'full', message: 'This device has no storage left. Free some space and try again.' };
  if (/out of memory|\bOOM\b/i.test(String(e?.message)) || (e instanceof RangeError && /allocation|buffer/i.test(e.message))) return { code: 'memory', message: 'This device ran out of memory. Close other tabs and try again.' };
  return { code: 'failed', message: 'This file could not be converted.', detail: String(e?.message || e) };
};

/* ---------------------------------------------------------------- what is already sent, kept in IndexedDB */
const store = (() => {
  const ask = (mode, fn) => new Promise((ok, no) => {
    const o = indexedDB.open('mycel-upload', 1);
    o.onupgradeneeded = () => o.result.createObjectStore('files');
    o.onerror = () => no(o.error);
    o.onsuccess = () => {
      const db = o.result, t = db.transaction('files', mode), r = fn(t.objectStore('files'));
      t.oncomplete = () => { db.close(); ok(r.result); };
      t.onabort = t.onerror = () => { db.close(); no(t.error); };
    };
  });
  return { get: k => ask('readonly', s => s.get(k)), put: (k, v) => ask('readwrite', s => s.put(v, k)), drop: k => ask('readwrite', s => s.delete(k)) };
})();

class Job {
  constructor(o) { Object.assign(this, o); this.sent = 0; this.kept = 0; this.told = 0; this.moving = new Map(); }
  async open() {
    let old = null;
    try { old = await store.get(this.key); } catch { this.noStore = true; }
    const keep = old && Date.now() - old.at < WEEK && (!this.target || old.id === this.target);
    this.st = keep ? old : { id: this.target || old?.id || this.newId, at: Date.now(), files: {} };
    await this.save();
  }
  /* saved one after another. If the browser can't keep this (private tab, storage full), the upload still goes on, but can't
     continue after a reload. */
  save() {
    if (this.noStore) return Promise.resolve();
    const copy = structuredClone(this.st);
    return (this.saving = (this.saving || Promise.resolve()).then(() => store.put(this.key, copy)).catch(() => {
      if (!this.noStore) postMessage({ note: 'no-resume' });
      this.noStore = true;
    }));
  }
  progress(force) {
    if (!force && performance.now() - this.told < 200) return;
    this.told = performance.now();
    let moving = 0; for (const n of this.moving.values()) moving += n;
    const m = { progress: { read: this.read || 0, sent: this.sent + moving, made: this.made || 0, copy: this.copy || 0 } };
    if (this.peaks) {
      const to = this.peaks.n ? Math.min(this.peaks.raw.length, Math.floor((this.peaks.n - 1) / this.peaks.per) + 1) : 0;
      m.progress.peaks = Array.from(this.peaks.raw.subarray(0, to)); m.progress.of = this.peaks.raw.length;
    }
    postMessage(m);
  }
  /* Does the site answer a small request right now? Asked only while large ones fail. */
  async answers() {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 8000);
    try { return (await fetch('/api/site', { cache: 'no-store', signal: c.signal })).ok; } catch { return false; } finally { clearTimeout(t); }
  }
  /* One request. Lost connections, stalls and server errors are tried again after a pause; a refusal is not. */
  async request(method, path, body, what) {
    const waits = this.waits || [2, 5, 10, 20, 30, 60];
    for (let n = 0; ; n++) {
      const r = await this.once(method, path, body, what);
      this.moving.delete(what);
      if (r.status >= 200 && r.status < 300 && r.json) { if (n) postMessage({ through: true }); return r.json; }   // after failed tries: say that it got through
      if (r.status === 401 || r.status === 403) throw new Stop('signed-out', 'You are signed out. Sign in again: the upload continues where it stopped.');
      if (r.status === 410 || r.status === 409) throw new Stop('expired', r.error);
      if (r.status === 507) throw new Stop('full', 'The site’s storage is full.');
      if (r.status >= 400 && r.status < 500 && ![408, 429].includes(r.status)) throw new Stop('refused', r.error || `The site refused this upload (${r.status}).`);
      /* held: the request did not arrive (no answer, or 408: the site waited for it in vain) for the third time in a row, yet the site
         answers a small question. Then the connection is not lost; something on the way holds large requests back (an ad blocker, a VPN). */
      const held = (!r.status || r.status === 408) && n >= Math.min(2, waits.length) && await this.answers();
      if (n >= waits.length) throw new Stop(held ? 'held' : 'connection', held ? 'It did not get through. The upload continues where it stopped.'
        : r.status ? 'The site is not answering properly. Try again later: the upload continues where it stopped.' : 'The connection is lost. Try again later: the upload continues where it stopped.');
      postMessage({ retry: { seconds: waits[n], lost: !r.status, held } });
      await new Promise(ok => setTimeout(ok, waits[n] * 1000));
    }
  }
  once(method, path, body, what) {
    return new Promise(ok => {
      const x = new XMLHttpRequest();
      let timer;
      const watch = ms => { clearTimeout(timer); timer = setTimeout(() => x.abort(), ms); };
      const end = status => {
        clearTimeout(timer);
        let j = null; try { j = JSON.parse(x.responseText); } catch {}
        ok({ status, json: j, error: j?.error });
      };
      x.open(method, API + path);
      x.setRequestHeader('X-Site', '1');
      if (typeof body === 'string') x.setRequestHeader('Content-Type', 'application/json');
      x.upload.onprogress = e => { watch(60e3); if (what) { this.moving.set(what, e.loaded); this.progress(); } };
      x.upload.onload = () => watch(120e3);
      x.onload = () => end(x.status);
      x.onerror = x.onabort = () => end(0);
      watch(60e3);
      x.send(body);
    });
  }
}

/* A fixed number of buffers for the whole file. */
class Pool {
  constructor() { this.made = 0; this.free = []; this.waiting = []; this.failed = null; }
  get() {
    if (this.failed) return Promise.reject(this.failed);
    if (this.free.length) return Promise.resolve(this.free.pop());
    if (this.made < BUFFERS) { this.made++; return Promise.resolve(new Uint8Array(PART)); }
    return new Promise((ok, no) => this.waiting.push({ ok, no }));
  }
  give(b) { const w = this.waiting.shift(); if (w) w.ok(b); else this.free.push(b); }
  fail(e) { this.failed = this.failed || e; for (const w of this.waiting.splice(0)) w.no(this.failed); }
  check() { if (this.failed) throw this.failed; }
}

/* ---------------------------------------------------------------- one stored file, sent in parts
   What was sent before is recognised by each part's checksum: converting gives the same bytes every time, so after an
   interruption only the missing parts are sent. A part that differs is sent again and replaces the old one. */
class Target {
  constructor(job, pool, ext) {
    this.job = job; this.pool = pool; this.ext = ext;
    const id = job.st.id;
    this.path = ext === 'mp3' || ext === 'flac' ? `audio/${id}.${ext}` : `originals/${id}.${ext}`;
    this.s = job.st.files[ext] = job.st.files[ext] || { parts: {} };
    this.s.up = this.s.up || Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
    this.crcs = [];   // [crc, length] of each part, in order
    this.size = 0;
  }
  q(extra = '') { return `?key=${encodeURIComponent(this.path)}&up=${this.s.up}${extra}`; }
  uploadId() { return `&uploadId=${encodeURIComponent(this.s.uploadId)}`; }
  async start() {
    // several parts may be ready at the same moment, but only one may open the upload
    if (!this.s.uploadId) this.starting = this.starting || this.job.request('POST', 'mpu/create' + this.q(), '{}').then(async r => { this.s.uploadId = r.uploadId; this.s.parts = {}; await this.job.save(); });
    await this.starting;
  }
  async part(n, b) {
    const crc = P.crc32(b), old = this.s.parts[n];
    this.crcs[n - 1] = [crc, b.length];
    if (this.s.uploadId && old && old.crc === crc && old.size === b.length) { this.job.kept += b.length; this.job.sent += b.length; this.job.progress(); return; }
    await this.start();
    const r = await this.job.request('PUT', `mpu/part${this.q(`${this.uploadId()}&n=${n}`)}`, b, `${this.ext}${n}`);
    this.s.parts[n] = { etag: r.etag, crc, size: b.length };
    this.job.sent += b.length;
    await this.job.save();
    this.job.progress();
  }
  /* a file of one part goes up in one request, but only at the end (commit): it replaces the old file at once */
  single(b) {
    this.crcs = [[P.crc32(b), b.length]];
    this.s.single = false;
    this.small = b;
  }
  get crc() { return this.crcs.reduce((a, [c, n]) => P.crcJoin(a, c, n), 0); }
  async commit(parts) {
    if (this.small) {
      await this.job.request('PUT', 'put' + this.q(), this.small, this.ext);
      this.job.sent += this.small.length;
      this.s.single = true;
      this.small = null;
    }
    if (this.s.single || this.s.done) return this.job.save();
    const list = Array.from({ length: parts }, (_, i) => ({ partNumber: i + 1, etag: this.s.parts[i + 1]?.etag }));
    await this.job.request('POST', `mpu/complete${this.q(this.uploadId())}`, JSON.stringify({ parts: list }));
    this.s.done = true;
    await this.job.save();
  }
}

/* what an encoder writes: filled into buffers; part 1 is kept back, because its header changes at the end */
class Output extends Target {
  async ready() {   // before each block: make sure all of its output has a place
    this.pool.check();
    if (!this.buf) { this.buf = await this.pool.get(); this.len = 0; this.n = 1; this.busy = new Set(); }
    if (PART - this.len < SPARE && !this.next) this.next = await this.pool.get();
  }
  write(b) {
    this.size += b.length;
    this.job.made = (this.job.made || 0) + b.length;
    for (let o = 0; o < b.length;) {
      if (this.len === PART) {
        if (!this.next) throw new Error('no buffer ready');
        this.put(this.n++, this.buf);
        this.buf = this.next; this.next = null; this.len = 0;
      }
      const k = Math.min(b.length - o, PART - this.len);
      this.buf.set(b.subarray(o, o + k), this.len);
      this.len += k; o += k;
    }
  }
  put(n, buf) {
    if (n === 1) { this.first = buf; return; }
    const before = this.job.slots.shift();   // at most AT_ONCE parts are on their way at the same time
    const p = (before || Promise.resolve()).then(() => { this.pool.check(); return this.part(n, buf); }).then(() => this.pool.give(buf), e => { this.pool.fail(e); });
    this.job.slots.push(p);
    this.busy.add(p); p.then(() => this.busy.delete(p));
  }
  async finish(patch) {
    await Promise.all([...this.busy]);
    this.pool.check();
    if (this.next) { this.pool.give(this.next); this.next = null; }
    if (!this.first) {
      const b = this.buf.subarray(0, this.len);
      patch(b);
      this.single(b);
      return 1;
    }
    await this.part(this.n, this.buf.subarray(0, this.len));
    this.pool.give(this.buf);
    patch(this.first);
    await this.part(1, this.first);
    this.pool.give(this.first);
    return this.n;
  }
}

/* a chosen file, sent as it is. Read in small pieces into one buffer. */
class Copy extends Target {
  async send(file) {
    const buf = await this.pool.get(), parts = Math.ceil(file.size / PART), STEP = 1 << 19;
    this.size = file.size;
    for (let n = 1; n <= parts; n++) {
      const a = (n - 1) * PART, end = Math.min(file.size, a + PART);
      for (let o = a; o < end; o += STEP) {
        const piece = new Uint8Array(await file.slice(o, Math.min(end, o + STEP)).arrayBuffer());
        if (piece.length !== Math.min(end, o + STEP) - o) throw new Stop('unreadable', 'This file changed while it was read. Choose it again.');
        buf.set(piece, o - a);
      }
      const b = buf.subarray(0, end - a);
      if (parts === 1) this.single(b); else await this.part(n, b);
    }
    if (parts > 1) this.pool.give(buf);   // a small file keeps its buffer until it is sent
    return parts;
  }
}

/* ---------------------------------------------------------------- MP3: the first frame
   The encoder writes no gapless information, so an "Info" frame goes in front: frame count, size, how many samples to skip
   at the start and the end, and checksums. Its place is kept free at the start and filled in at the end. */
const DELAY = 576;
const infoSize = rate => Math.floor(144 * 320000 / rate);
function infoFrame(b, len, channels, rate, size, samples, musicCrc) {
  const v = new DataView(b.buffer, b.byteOffset, len), at = 4 + (channels === 1 ? 17 : 32);
  const frames = Math.round((size - len) * rate / (144 * 320000));
  const pad = Math.max(0, Math.min(4095, frames * 1152 - DELAY - samples));
  const put = (o, t) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };
  b.fill(0, 0, len);
  for (let i = 0; i < 4; i++) b[i] = b[len + i];   // the same header as the first real frame
  b[2] &= ~2;   // without the padding byte
  put(at, 'Info');
  v.setUint32(at + 4, 15); v.setUint32(at + 8, frames); v.setUint32(at + 12, size);
  for (let i = 0; i < 100; i++) b[at + 16 + i] = Math.floor(i * 256 / 100);
  put(at + 120, 'LAME     ');
  b[at + 129] = 1;     // constant bitrate
  b[at + 140] = 255;   // bitrate, 255 = that or more
  b[at + 141] = DELAY >> 4; b[at + 142] = ((DELAY & 15) << 4) | (pad >> 8); b[at + 143] = pad & 255;
  v.setUint32(at + 148, size);
  v.setUint16(at + 152, musicCrc);
  v.setUint16(at + 154, P.crc16(b.subarray(0, at + 154)));
}

/* ---------------------------------------------------------------- the encoders */
async function libs() {
  if (!L) {
    P = await import(DIR + 'upload-pcm.js');
    try { importScripts(DIR + 'vendor/libflac.min.wasm.js', DIR + 'vendor/WasmMediaEncoder.min.js'); } catch { throw new Stop('load', 'Part of the upload could not be loaded. Reload the page and try again.'); }
    L = true;
  }
}
const flacReady = () => new Promise((ok, no) => {
  if (Flac.isReady()) return ok();
  const t = setTimeout(() => no(new Stop('load', 'The FLAC encoder could not be loaded.')), 30e3);
  Flac.on('ready', () => { clearTimeout(t); ok(); });
});

async function mp3Encoder(f, write) {
  const rate = f.rate <= 48000 ? f.rate : f.rate % 44100 ? 48000 : 44100, len = infoSize(rate);
  if (![32000, 44100, 48000].includes(rate)) throw new P.Unsupported(`This file’s sample rate (${f.rate / 1000} kHz) can’t be read here. Export it with 44.1 or 48 kHz.`);
  const enc = await WasmMediaEncoder.createEncoder('audio/mpeg', DIR + 'vendor/mp3.wasm');
  enc.configure({ channels: f.channels, sampleRate: f.rate, bitrate: 320, outputSampleRate: rate });
  let crc = 0, size = len;
  const out = b => { crc = P.crc16(b, crc); size += b.length; write(b); };
  write(new Uint8Array(len));
  return {
    rate,
    encode: ch => out(enc.encode(ch)),
    finish: () => out(enc.finalize()),
    patch: b => infoFrame(b, len, f.channels, rate, size, Math.round(f.frames * rate / f.rate), crc),
  };
}

async function flacEncoder(f, write) {
  await flacReady();
  let info = null;
  const enc = Flac.create_libflac_encoder(f.rate, f.channels, f.outBits, 8, f.frames, false, 0);
  if (!enc || Flac.init_encoder_stream(enc, b => { write(b); }, m => { info = m; }) !== 0) throw new Error('the FLAC encoder did not start');
  return {
    encode(pcm, frames) { if (!Flac.FLAC__stream_encoder_process_interleaved(enc, pcm, frames)) throw new Error(`the FLAC encoder stopped (${Flac.FLAC__stream_encoder_get_state(enc)})`); },
    finish() {
      if (!Flac.FLAC__stream_encoder_finish(enc)) throw new Error('the FLAC encoder could not finish');
      Flac.FLAC__stream_encoder_delete(enc);
    },
    patch(b) {   // STREAMINFO: frame sizes and the MD5 of the samples are only known at the end
      if (!info || (b[4] & 127) !== 0) throw new Error('the FLAC header is missing');
      const put24 = (o, v) => { b[o] = v >> 16; b[o + 1] = v >> 8; b[o + 2] = v; };
      put24(12, info.min_framesize); put24(15, info.max_framesize);
      for (let i = 0; i < 16; i++) b[26 + i] = parseInt(info.md5sum.substr(i * 2, 2), 16);
    },
  };
}

/* ---------------------------------------------------------------- the sources that need a decoder */
/* FLAC: decoded block by block. FileReaderSync exists only in workers. */
async function openFlac(file) {
  await flacReady();
  const rd = new FileReaderSync(), CH = 1 << 20, out = [];
  let pos = 0, chunk = new Uint8Array(0), at = 0, info = null, err = null, lost = null;
  const damaged = new P.Unsupported('This FLAC file is damaged. Export it again.');
  const dec = Flac.create_libflac_decoder(true);
  const st = Flac.init_decoder_stream(dec, want => {
    if (at === chunk.length) {
      if (pos >= file.size) return { buffer: null, readDataLength: 0, error: false };
      try { chunk = new Uint8Array(rd.readAsArrayBuffer(file.slice(pos, pos + CH))); } catch (e) { lost = e; return { buffer: null, readDataLength: 0, error: true }; }
      pos += chunk.length; at = 0;
    }
    const b = chunk.slice(at, at + want); at += b.length;
    return { buffer: b, readDataLength: b.length, error: false };
  }, (data, f) => {
    const ch = data.map(d => (f.bitsPerSample === 16 ? new Int16Array(d.buffer, 0, f.blocksize) : new Int32Array(d.buffer, 0, f.blocksize)));
    const pcm = new Int32Array(f.blocksize * ch.length);
    for (let c = 0; c < ch.length; c++) for (let i = 0, o = c; i < f.blocksize; i++, o += ch.length) pcm[o] = ch[c][i];
    out.push({ pcm, frames: f.blocksize });
  }, () => { err = damaged; }, m => { if (m && m.sampleRate) info = m; });
  if (st !== 0) throw new Error(`the FLAC decoder did not start (${st})`);
  while (!info) if (!Flac.FLAC__stream_decoder_process_single(dec) || err || lost || Flac.FLAC__stream_decoder_get_state(dec) === 4) throw lost || damaged;
  if (![16, 24].includes(info.bitsPerSample)) throw new P.Unsupported(`${info.bitsPerSample}-bit FLAC can’t be read here. Export it with 16 or 24 bits.`);
  if (info.channels !== 1 && info.channels !== 2) throw new P.Unsupported(`This file has ${info.channels} channels. Export it in stereo or mono.`);
  if (!info.total_samples) throw new P.Unsupported('This FLAC file does not say how long it is. Export it again.');
  const f = { rate: info.sampleRate, channels: info.channels, bits: info.bitsPerSample, outBits: info.bitsPerSample, frames: info.total_samples, codec: 'flac', clipped: 0 };
  return [f, (async function* () {
    for (;;) {
      const ok = Flac.FLAC__stream_decoder_process_single(dec);
      if (lost || err || !ok) throw lost || err || damaged;
      while (out.length) yield out.shift();
      if (Flac.FLAC__stream_decoder_get_state(dec) === 4) break;
    }
    if (!Flac.FLAC__stream_decoder_finish(dec)) throw damaged;   // the MD5 in its header does not match
    Flac.FLAC__stream_decoder_delete(dec);
  })()];
}

/* MP3: neither library decodes it, so the page does, 20 seconds at a time (Safari has no decoder in workers). Only for the waveform. */
let decoded;
const decode = (data, rate) => new Promise((ok, no) => { decoded = { ok, no }; postMessage({ decode: { data, rate } }, [data]); });
/* Every MP3 decoder is 529 samples late. Some browsers take that out (WebKit), some don't (Chromium, Firefox). It is
   measured with a short MP3 that has one click in a known place, so it doesn't depend on the browser's name. → 0 or 529 */
async function decoderShift() {
  const CLICK = 6000, x = new Float32Array(1152 * 12), got = [];
  x[CLICK] = 0.9;
  const enc = await WasmMediaEncoder.createEncoder('audio/mpeg', DIR + 'vendor/mp3.wasm');
  enc.configure({ channels: 1, sampleRate: 44100, bitrate: 320, outputSampleRate: 44100 });
  got.push(enc.encode([x]).slice()); got.push(enc.finalize().slice());
  const pcm = await decode(await new Blob(got).arrayBuffer(), 44100);
  let top = 0;
  for (let i = 1; i < pcm.length; i++) if (Math.abs(pcm[i]) > Math.abs(pcm[top])) top = i;
  const late = top - CLICK - DELAY;   // what is left once the encoder's own delay is taken off
  return Math.abs(late) < Math.abs(late - 529) ? 529 : 0;
}

/* each decoded piece of the music itself (without what the file says to skip), and how far that is: each(piece, part 0–1) */
async function mp3Pieces(file, f, each) {
  const shift = await decoderShift();
  let at = 0;
  for (const p of f.pieces) {
    const want = p.lead + p.frames, got = await decode(await file.slice(p.from, p.to).arrayBuffer(), f.rate);
    const x = new Float32Array(p.frames), from = p.lead - shift;
    if (got.length < want - 4 * 1152) throw new P.Unsupported('This MP3 file is damaged. Export it again.');
    x.set(got.subarray(Math.max(0, from), from + p.frames), Math.max(0, -from));
    const a = Math.max(0, f.skip - at), b = Math.min(p.frames, f.skip + f.frames - at);
    at += p.frames;
    await each(b > a ? x.subarray(a, b) : null, at / (f.skip + f.frames));
  }
}
const mp3Peaks = (job, file, f, snd) => mp3Pieces(file, f, async (x, part) => {
  if (x) { job.peaks.push(x); if (snd) await snd.push(x); }
  job.read = part;
  job.progress();
});

/* ---------------------------------------------------------------- the sound fingerprint (sound.js)
   Made from the same decoded sound as the waveform, ten seconds at a time. It is an extra: whatever goes wrong here
   (the model is not in the site's storage, this browser can't run it, it runs out of memory), the upload goes on
   without it and the track can get its fingerprint later (Admin → Storage). → null, or { push, finish } */
let Snd;
async function listener(rate, channels) {
  try {
    const M = await import(DIR + 'sound.js');
    Snd = Snd || await M.open(DIR);
    const s = Snd.stream(rate, channels);
    let dead = false;
    return {
      async push(x, n) { if (!dead) try { await s.push(x, n); } catch { dead = true; } },
      async finish() {
        if (dead) return null;
        try { const r = await s.finish(); return { model: Snd.id, vec: M.pack(r.vector), windows: r.windows, silent: r.silent }; } catch { return null; }
      },
    };
  } catch { return null; }
}
/* a track that is already on the site: its stored MP3 is read, nothing is uploaded but the 512 numbers (by upload.js) */
async function listen({ url }) {
  await libs();
  const r = await fetch(url, { headers: { 'X-Site': '1' } }).catch(() => null);
  if (!r || !r.ok) throw new Stop(r && r.status === 401 ? 'signed-out' : 'connection', r && r.status === 401 ? 'You are signed out. Sign in again.' : 'This track’s audio could not be read from the site.');
  const file = await r.blob(), f = await P.openMp3(file), snd = await listener(f.rate, f.channels);
  if (!snd) throw new Stop('load', 'The listening model could not be loaded in this browser.');
  await mp3Pieces(file, f, async (x, part) => { if (x) await snd.push(x); postMessage({ progress: { read: part } }); });
  const sound = await snd.finish();
  if (!sound) throw new Stop('memory', 'This browser could not finish listening to this track.');
  return sound;
}

/* ---------------------------------------------------------------- one file from start to end */
const breathe = () => new Promise(ok => { const c = new MessageChannel(); c.port1.onmessage = () => ok(); c.port2.postMessage(0); });

async function convert(job, pool) {
  const { file } = job, kind = await P.sniff(file);
  let f, src;
  if (kind === 'mp3') f = await P.openMp3(file);
  else if (kind === 'flac') [f, src] = await openFlac(file);
  else { f = await P.openPcm(file); src = P.readPcm(file, f); }
  job.peaks = new P.Peaks(f.rate, f.frames);
  const snd = job.sound ? await listener(f.rate, f.channels) : null;
  postMessage({ format: { kind, codec: f.codec, bits: Math.min(24, f.bits), float: !!f.float, rate: f.rate, channels: f.channels, seconds: f.frames / f.rate, cut: !!f.cut } });

  const pcm = kind === 'wav' || kind === 'aiff', makeFlac = pcm && !job.noFlac;
  const files = {}, counts = {}, full = {};
  // what goes up as it is (after the converting): known from the start, so the page counts it in the size and the time left
  job.copy = kind === 'mp3' || kind === 'flac' || (pcm && (job.original || job.noFlac)) ? file.size : 0;
  if (kind === 'mp3') {
    await mp3Peaks(job, file, f, snd);
  } else {
    const mp3 = files.mp3 = new Output(job, pool, 'mp3'), flac = makeFlac ? files.flac = new Output(job, pool, 'flac') : null;
    await mp3.ready(); if (flac) await flac.ready();
    const me = await mp3Encoder(f, b => mp3.write(b)), fe = flac && await flacEncoder(f, b => flac.write(b));
    const scale = 2 ** (f.outBits - 1);
    let done = 0, last = performance.now(), a, b, mono;
    for await (const s of src) {
      const n = s.frames;
      await mp3.ready(); if (flac) await flac.ready();
      if (fe) fe.encode(s.pcm, n);
      if (!mono || mono.length < n) { a = new Float32Array(n); b = new Float32Array(n); mono = new Float32Array(n); }
      if (f.channels === 1) for (let i = 0; i < n; i++) a[i] = mono[i] = s.pcm[i] / scale;
      else for (let i = 0, o = 0; i < n; i++, o += 2) { a[i] = s.pcm[o] / scale; b[i] = s.pcm[o + 1] / scale; mono[i] = (a[i] + b[i]) / 2; }
      me.encode(f.channels === 1 ? [a.subarray(0, n)] : [a.subarray(0, n), b.subarray(0, n)]);
      job.peaks.push(mono, n);
      if (snd) await snd.push(mono, n);
      done += n;
      job.read = done / f.frames;
      if (performance.now() - last > 100) { last = performance.now(); job.progress(); await breathe(); }
    }
    if (done !== f.frames) throw kind === 'flac' ? new P.Unsupported('This FLAC file is damaged. Export it again.') : new Error(`${done} of ${f.frames} frames read`);
    await mp3.ready(); me.finish();
    if (fe) { await flac.ready(); fe.finish(); counts.flac = await flac.finish(fe.patch); }
    counts.mp3 = await mp3.finish(me.patch);
  }
  const wave = job.peaks.finish(), sound = snd ? await snd.finish() : null;
  job.read = 1;
  job.progress(true);

  // sent as they are: MP3 and FLAC files, and the original if it is wanted (or if this browser can't make the FLAC)
  if (kind === 'mp3' || kind === 'flac') { files[kind] = new Copy(job, pool, kind); counts[kind] = await files[kind].send(file); }
  if (pcm && (job.original || job.noFlac)) { files[kind] = new Copy(job, pool, kind); counts[kind] = await files[kind].send(file); }

  for (const [ext, t] of Object.entries(files)) full[ext] = { size: t.size, crc: t.crc, parts: counts[ext] };
  const result = { ...wave, codec: f.codec, bits: Math.min(24, f.float ? 24 : f.bits), rate: f.rate, clipped: f.clipped || 0, files: full,
    original: pcm && full[kind] ? kind : null, ...(sound && { sound }) };
  return [result, files];
}

/* Puts the track on the site. The cover goes first. job.meta may still change until then (see upload.js). */
async function register(job, r) {
  const m = job.meta, name = job.cover && (job.st.cover || (job.st.cover = job.coverName));
  if (name) {
    for (const [suffix, blob] of [['', job.cover.large], ['_s', job.cover.small]]) await job.request('PUT', `put?key=covers/${name}${suffix}.jpg`, blob);
    await job.save();
  }
  return job.request('POST', 'track', JSON.stringify({ ...m, id: job.st.id, duration: r.duration, peaks: r.peaks, codec: r.codec, bits: r.bits, rate: r.rate,
    mp3_size: r.files.mp3.size, mp3_crc: r.files.mp3.crc, ...(r.files.flac && { flac_size: r.files.flac.size, flac_crc: r.files.flac.crc }),
    ...(r.original && { original: { ext: r.original, size: r.files[r.original].size, crc: r.files[r.original].crc } }), ...(name && { cover: name }), ...(r.sound && { sound: r.sound }) }));
}

/* cancelled: the site drops the parts it has, and this browser forgets about the file */
async function drop(key) {
  const old = await store.get(key).catch(() => null);
  if (!old) return;
  const job = new Job({ key, waits: [2] });
  job.st = old;
  for (const ext of Object.keys(old.files)) {
    const t = new Target(job, null, ext);
    if (t.s.uploadId && !t.s.done) await job.request('POST', `mpu/abort${t.q(t.uploadId())}`, '{}').catch(() => {});
  }
  await store.drop(key);
}

let current;
async function run(o) {
  await libs();
  const job = current = new Job(o);
  job.slots = [];
  for (let i = 0; i < AT_ONCE; i++) job.slots.push(Promise.resolve());
  for (let again = false; ; again = true) {
    await job.open();
    postMessage({ id: job.st.id });
    const pool = new Pool();
    try {
      let r = job.st.result, files = {};
      if (!r || Object.keys(r.files).some(x => job.st.files[x].single === false)) {   // a small file not sent yet has to be made again
        delete job.st.result;
        [r, files] = await convert(job, pool);
        job.st.result = r;
        await job.save();
      }
      // only now do the new files replace anything, and registering follows right away
      for (const ext of Object.keys(r.files)) await (files[ext] || new Target(job, pool, ext)).commit(r.files[ext].parts);
      const track = await register(job, r);
      await job.saving;
      await store.drop(job.key).catch(() => {});
      return { ...r, ...track, buffers: pool.made, kept: job.kept };
    } catch (e) {
      await Promise.allSettled(job.slots);
      if (e.code !== 'expired' || again) throw e;
      await job.saving;   // the site no longer knows this upload: start the file again, once
      job.newId = job.st.id;
      await store.drop(job.key).catch(() => {});
      Object.assign(job, { sent: 0, kept: 0, made: 0, copy: 0, read: 0, peaks: null, saving: null });
      job.moving.clear();
    }
  }
}

/* ---------------------------------------------------------------- the self-test: one second of a fixed sound
   Whole numbers only (sines may differ between browsers). Both encoders must give exactly these bytes; they are the same
   in Chromium, Firefox, WebKit. People may replace LAME (vendor/mp3.wasm, see /third-party) with their own build, which
   may give other bytes. So if that file is not the one Mycel ships, its MP3 is checked instead: ownBuildWorks(). */
const EXPECT = { flac: 3898488109, mp3: 3156227513 }, SHIPPED_MP3_WASM = 2267643669;   // the last one: CRC-32 of vendor/mp3.wasm
async function ownBuildWorks(b, ref) {
  const f = await P.openMp3(new Blob([b]));   // whole frames, and the Info frame's count and padding fit them
  if (f.rate !== 44100 || f.channels !== 2 || f.bad || f.frames !== ref.length) return false;
  const pcm = await decode(b.slice(infoSize(44100)).buffer, 44100), from = 8000, n = 20000;
  if (pcm.length < from + n + 2400) return false;
  let best = -1, late = 0, rr = 0;
  for (let i = from; i < from + n; i++) rr += ref[i] * ref[i];
  for (let lag = 0; lag < 2400; lag++) {
    let rp = 0, pp = 0;
    for (let i = from; i < from + n; i++) { const y = pcm[i + lag]; rp += ref[i] * y; pp += y * y; }
    const c = pp ? rp / Math.sqrt(rr * pp) : 0;
    if (c > best) { best = c; late = lag; }
  }
  // the sound comes back, and as late as the Info frame says (some browsers take out the decoder's 529 samples)
  return best > 0.98 && (late === DELAY || late === DELAY + 529);
}
async function selfTest() {
  await libs();
  const f = { rate: 44100, channels: 2, outBits: 16, frames: 44100 }, pcm = new Int32Array(88200), scale = 32768;
  let seed = 1;
  for (let i = 0; i < 44100; i++) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    const tri = Math.abs((i * 440) % 44100 - 22050) - 11025;
    pcm[i * 2] = tri + (seed >>> 20) - 2048; pcm[i * 2 + 1] = (tri >> 1) - (seed >>> 21);
  }
  const all = async (make, run) => {
    const got = []; let size = 0;
    const e = await make(f, b => { got.push(b.slice()); size += b.length; });
    run(e); e.finish();
    const b = new Uint8Array(size); let o = 0;
    for (const g of got) { b.set(g, o); o += g.length; }
    e.patch(b);
    made = b;
    return P.crc32(b);
  };
  let made, own = false, works = false;
  const res = { flac: null, mp3: null };
  try { res.flac = await all(flacEncoder, e => e.encode(pcm, 44100)); } catch (e) { res.flacError = String(e?.message || e); }
  try {
    const a = new Float32Array(44100), b = new Float32Array(44100);
    for (let i = 0; i < 44100; i++) { a[i] = pcm[i * 2] / scale; b[i] = pcm[i * 2 + 1] / scale; }
    res.mp3 = await all(mp3Encoder, e => e.encode([a, b]));
    works = res.mp3 === EXPECT.mp3;
    if (!works) {
      const r = await fetch(DIR + 'vendor/mp3.wasm');
      own = r.ok && P.crc32(new Uint8Array(await r.arrayBuffer())) !== SHIPPED_MP3_WASM;
      if (own) works = await ownBuildWorks(made, a.map((x, i) => (x + b[i]) / 2));
    }
  } catch (e) { res.mp3Error = String(e?.message || e); }
  return { flac: res.flac === EXPECT.flac, mp3: works, own, got: res };
}

self.onmessage = async ({ data }) => {
  if (data.pcm) return decoded.ok(data.pcm);
  if (data.pcmError) return decoded.no(new P.Unsupported('This browser can’t read this MP3 file.'));
  if (data.meta) { if (current) Object.assign(current.meta, data.meta); return; }
  try {
    postMessage({ done: data.test ? await selfTest() : data.drop ? await drop(data.drop) || true : data.listen ? await listen(data.listen) : await run(data.job) });
  } catch (e) { postMessage({ error: why(e) }); }
};
