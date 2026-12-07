/* Reads audio files in slices and works out what the site stores about them. Used by upload-worker.js and by the tests.
   Works on anything with .size and .slice(a, b).arrayBuffer() (File, Blob). Only one slice is in memory at a time. */

/* ---------------------------------------------------------------- checksums */
const table = poly => new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? poly ^ (n >>> 1) : n >>> 1; return n; });
const T32 = table(0xedb88320), T16 = table(0xa001);
export function crc32(b, c = 0) { c = ~c; for (let i = 0; i < b.length; i++) c = T32[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; }
export function crc16(b, c = 0) { for (let i = 0; i < b.length; i++) c = T16[(c ^ b[i]) & 255] ^ (c >>> 8); return c; }
/* the CRC-32 of two pieces put together, from each piece's own CRC (as zlib's crc32_combine does it) */
export function crcJoin(a, b, lenB) {
  if (!lenB) return a;
  const times = (m, v) => { let r = 0; for (let i = 0; v; v >>>= 1, i++) if (v & 1) r ^= m[i]; return r >>> 0; };
  const square = m => m.map(v => times(m, v));
  let m = [0xedb88320]; for (let i = 0; i < 31; i++) m.push(2 ** i);   // one zero bit
  for (let i = 0; i < 3; i++) m = square(m);                           // one zero byte
  for (let n = lenB; n; n = Math.floor(n / 2)) { if (n % 2) a = times(m, a); m = square(m); }
  return (a ^ b) >>> 0;
}

/* ---------------------------------------------------------------- what kind of file it is */
export class Unsupported extends Error {}
const bytes = async (file, a, n) => new Uint8Array(await file.slice(a, Math.min(file.size, a + n)).arrayBuffer());
const view = async (file, a, n) => { const b = await bytes(file, a, n); return new DataView(b.buffer); };
const text = (b, o, n = 4) => String.fromCharCode(...b.subarray(o, o + n));
const tag = (v, o) => text(new Uint8Array(v.buffer), o);
const id3Size = b => (text(b, 0, 3) === 'ID3' ? 10 + ((b[6] & 127) << 21 | (b[7] & 127) << 14 | (b[8] & 127) << 7 | (b[9] & 127)) + (b[5] & 16 ? 10 : 0) : 0);

/* where the audio starts after ID3 tags at the front (some files have more than one) */
export async function skipId3(file) {
  let at = 0;
  for (let i = 0; i < 4; i++) { const b = await bytes(file, at, 10), n = b.length === 10 ? id3Size(b) : 0; if (!n) break; at += n; }
  return at;
}

/* 'wav', 'aiff', 'flac' or 'mp3'; anything else is refused with what to do about it. It looks inside the file, not at its name. */
export async function sniff(file) {
  if (!file.size) throw new Unsupported('This file is empty.');
  const b = await bytes(file, 0, 12), a = text(b, 0), form = text(b, 8);
  if ((a === 'RIFF' || a === 'RF64') && form === 'WAVE') return 'wav';
  if (a === 'FORM' && (form === 'AIFF' || form === 'AIFC')) return 'aiff';
  const at = await skipId3(file);
  if (text(await bytes(file, at, 4), 0) === 'fLaC') {
    if (at) throw new Unsupported('This FLAC file has an MP3 tag in front of it. Export it again as FLAC or WAV.');
    return 'flac';
  }
  if (await findMp3(file, at) >= 0) return 'mp3';
  if (text(b, 4) === 'ftyp') throw new Unsupported('M4A files can’t be read here. Use WAV, AIFF, FLAC or MP3.');
  throw new Unsupported('This isn’t a file the upload can read. Use WAV, AIFF, FLAC or MP3.');
}

/* ---------------------------------------------------------------- WAV and AIFF */
/* AIFF writes its sample rate as an 80-bit float. */
function float80(v, o) {
  const e = (v.getUint16(o) & 0x7fff) - 16383;
  return v.getUint32(o + 2) * 2 ** (e - 31) + v.getUint32(o + 6) * 2 ** (e - 63);
}

export async function openPcm(file) {
  const head = await view(file, 0, 12);
  if (head.byteLength < 12) throw new Unsupported('This file is too short to be audio.');
  const kind = tag(head, 0), form = tag(head, 8), rf64 = kind === 'RF64';   // RF64: a WAV over 4 GB
  const wav = kind === 'RIFF' || rf64, f = { float: false, le: wav };
  let pos = 12, start = -1, length = 0, big = 0, block = 0;
  while (pos + 8 <= file.size) {
    const h = await view(file, pos, 8), id = tag(h, 0), body = pos + 8;
    let size = h.getUint32(4, wav);
    if (id === 'ds64' && rf64) {
      const v = await view(file, body, 16);
      if (v.byteLength === 16) big = Number(v.getBigUint64(8, true));
    } else if (id === 'fmt ' && wav) {
      const v = await view(file, body, Math.min(size, 40));
      if (v.byteLength < 16) throw new Unsupported('This WAV file is damaged.');
      let code = v.getUint16(0, true);
      f.channels = v.getUint16(2, true); f.rate = v.getUint32(4, true); block = v.getUint16(12, true); f.bits = v.getUint16(14, true);
      if (code === 0xfffe && v.byteLength >= 26) code = v.getUint16(24, true);   // "extensible": the real code is further on
      if (code !== 1 && code !== 3) throw new Unsupported('This WAV file is compressed. Export it as a normal (PCM) WAV.');
      f.float = code === 3;
    } else if (id === 'COMM' && !wav) {
      const v = await view(file, body, Math.min(size, 22));
      if (v.byteLength < (form === 'AIFC' ? 22 : 18)) throw new Unsupported('This AIFF file is damaged.');
      f.channels = v.getUint16(0); f.bits = v.getUint16(6); f.rate = float80(v, 8);
      const c = form === 'AIFC' ? tag(v, 18) : 'NONE';
      if (c === 'sowt') f.le = true;
      else if (c === 'fl32' || c === 'FL32') f.float = true;
      else if (c !== 'NONE' && c !== 'twos') throw new Unsupported('This AIFF file is compressed. Export it as a normal (PCM) AIFF.');
    } else if (id === 'data' && wav && start < 0) {
      if (rf64 && size === 0xffffffff) size = big;
      start = body;
      length = size && (rf64 || size !== 0xffffffff) ? size : file.size - body;   // recorders leave 0 or the maximum if they never got to finish
      if (length !== size) size = length;
    } else if (id === 'SSND' && !wav && start < 0) {
      const v = await view(file, body, 8);
      if (v.byteLength < 8) break;
      start = body + 8 + v.getUint32(0);
      length = size - 8 - v.getUint32(0);
    }
    pos = body + size + (size & 1);
  }
  if (!f.rate || start < 0) throw new Unsupported('There is no audio in this file, or the file is damaged.');
  if (f.channels !== 1 && f.channels !== 2) throw new Unsupported(`This file has ${f.channels} channels. Export it in stereo or mono.`);
  if (f.float ? f.bits !== 32 : ![16, 24, 32].includes(f.bits)) throw new Unsupported(`${f.bits}-bit ${f.float ? 'float ' : ''}audio can’t be read here. Export it with 16, 24 or 32 bits.`);
  f.frame = f.channels * f.bits / 8;
  if (block && block !== f.frame) throw new Unsupported('This WAV file is damaged.');
  f.start = start;
  f.frames = Math.max(0, Math.floor(Math.min(length, file.size - start) / f.frame));
  if (!f.frames) throw new Unsupported('There is no audio in this file, or the file is damaged.');
  f.cut = length > file.size - start;   // the header promises more audio than there is
  f.outBits = f.bits === 16 ? 16 : 24;
  f.codec = `pcm_${f.float ? 'f' : 's'}${f.bits}${f.le ? 'le' : 'be'}`;
  f.clipped = 0;
  return f;
}

/* Samples come out as Int32, interleaved: 16-bit files as 16-bit values, everything else as 24-bit. */
export async function* readPcm(file, f, perSlice = 65536) {
  for (let at = 0; at < f.frames; at += perSlice) {
    const frames = Math.min(perSlice, f.frames - at);
    const v = await view(file, f.start + at * f.frame, frames * f.frame);
    if (v.byteLength !== frames * f.frame) throw new Error('The file changed while it was read.');
    const n = frames * f.channels, pcm = new Int32Array(n), le = f.le;
    if (f.float) {
      for (let i = 0; i < n; i++) {
        const s = Math.round(v.getFloat32(i * 4, le) * 8388608);
        if (s > 8388607 || s < -8388608) f.clipped++;
        pcm[i] = s > 8388607 ? 8388607 : s < -8388608 ? -8388608 : s;
      }
    } else if (f.bits === 16) {
      for (let i = 0; i < n; i++) pcm[i] = v.getInt16(i * 2, le);
    } else if (f.bits === 24) {
      for (let i = 0, o = 0; i < n; i++, o += 3) pcm[i] = le ? (v.getInt8(o + 2) << 16) | v.getUint16(o, true) : (v.getInt8(o) << 16) | v.getUint16(o + 1);
    } else {
      for (let i = 0; i < n; i++) pcm[i] = v.getInt32(i * 4, le) >> 8;
    }
    yield { pcm, frames };
  }
}

/* ---------------------------------------------------------------- MP3: where its frames are */
const BR1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], BR2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
export function mp3Frame(b, o) {
  if (o + 4 > b.length || b[o] !== 0xff || (b[o + 1] & 0xe6) !== 0xe2) return null;   // layer III only
  const v = b[o + 1] >> 3 & 3, br = b[o + 2] >> 4, sr = b[o + 2] >> 2 & 3;
  if (v === 1 || !br || br === 15 || sr === 3) return null;
  const one = v === 3, rate = [44100, 48000, 32000][sr] / (one ? 1 : v === 2 ? 2 : 4), kbps = (one ? BR1 : BR2)[br];
  return { rate, channels: b[o + 3] >> 6 === 3 ? 1 : 2, one, samples: one ? 1152 : 576, size: Math.floor((one ? 144000 : 72000) * kbps / rate) + (b[o + 2] >> 1 & 1) };
}
/* the first frame that another one follows, within 64 KB of `from`; -1 if there is none */
async function findMp3(file, from) {
  const b = await bytes(file, from, 1 << 17);
  for (let i = 0; i < Math.min(b.length, 65536); i++) {
    const f = mp3Frame(b, i);
    if (!f) continue;
    const g = mp3Frame(b, i + f.size);
    if (g ? g.rate === f.rate : from + i + f.size === file.size) return from + i;
  }
  return -1;
}
/* Walks over all frames. Returns the format, the length without the encoder's padding, and pieces of about 20 seconds
   (each with a few frames before it, because MP3 frames borrow data from earlier ones) to decode one at a time. */
export async function openMp3(file) {
  const first = await findMp3(file, await skipId3(file)), CH = 1 << 20;
  if (first < 0) throw new Unsupported('There is no audio in this file, or the file is damaged.');
  let base = first, b = await bytes(file, base, CH), pos = first, n = 0, f0 = null, skip = 0, pad = 0, info = false, bad = 0;
  const near = [], cuts = [];
  for (;;) {
    if (pos + 4 > base + b.length || pos < base) { base = pos; b = await bytes(file, base, CH); }
    if (b.length < 4 || pos - base + 4 > b.length) break;
    const f = mp3Frame(b, pos - base);
    if (!f || (f0 && f.rate !== f0.rate)) {   // not a frame: the tags at the end, or damage. Look a little further on.
      const next = text(b, pos - base, 3) === 'TAG' || text(b, pos - base, 8) === 'APETAGEX' ? -1 : await findMp3(file, pos + 1);
      if (next < 0) break;
      bad++; pos = next;
      continue;
    }
    if (pos + f.size > file.size) break;   // the last frame is cut off
    if (!f0) {
      f0 = f;
      const x = await bytes(file, pos, f.size), at = 4 + (f.one ? (f.channels === 1 ? 17 : 32) : f.channels === 1 ? 9 : 17), t = text(x, at);
      if (t === 'Xing' || t === 'Info') {   // holds no music, but says how much silence the encoder added
        const flags = x[at + 7], l = at + 8 + (flags & 1 ? 4 : 0) + (flags & 2 ? 4 : 0) + (flags & 4 ? 100 : 0) + (flags & 8 ? 4 : 0);
        info = true;
        skip = 529;   // how late any MP3 decoder is
        if (l + 24 <= x.length && x[l]) { skip += x[l + 21] << 4 | x[l + 22] >> 4; pad = (x[l + 22] & 15) << 8 | x[l + 23]; }
        pos += f.size;
        continue;
      }
    }
    near.push([n, pos]); if (near.length > 12) near.shift();
    if (n % Math.ceil(20 * f.rate / f.samples) === 0) cuts.push({ frame: n, at: pos, from: near[0][1], lead: n - near[0][0] });
    n++; pos += f.size;
  }
  const total = n * (f0?.samples || 0), end = info ? Math.min(total, total - pad + 529) : total;
  if (end - skip <= 0) throw new Unsupported('There is no audio in this file, or the file is damaged.');
  const pieces = cuts.map((c, i) => {
    const next = cuts[i + 1] || { frame: n, at: pos };
    return { from: c.from, to: next.at, lead: c.lead * f0.samples, frames: (next.frame - c.frame) * f0.samples };
  });
  return { rate: f0.rate, channels: f0.channels, bits: 24, codec: 'mp3', frames: end - skip, skip, pieces, bad };
}

/* ---------------------------------------------------------------- the waveform
   The sync tool lets ffmpeg make a mono copy at 4,000 Hz and takes 600 peaks from it. This does the same calculation
   (ffmpeg's resampler: a windowed sinc, 32 taps at the lower rate, cutoff 0.97, Kaiser window with beta 9, the audio mirrored at both
   ends), so a track gets the same waveform and length from either. */
const OUT = 4000;
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
function bessel(x) { let s = 1, t = 1; for (let k = 1; k < 60; k++) { t *= (x / (2 * k)) ** 2; s += t; if (t < s * 1e-17) break; } return s; }

export class Peaks {
  constructor(rate, frames) {
    const g = gcd(rate, OUT), factor = Math.min(1, OUT * 0.97 / rate);
    this.up = OUT / g; this.down = rate / g;   // output sample n lies at n × down / up
    this.taps = Math.ceil(32 / factor);
    this.mid = (this.taps - 1) >> 1;
    this.bank = Array.from({ length: this.up }, (_, ph) => {
      const t = new Float64Array(this.taps); let sum = 0;
      for (let i = 0; i < this.taps; i++) {
        const x = Math.PI * (i - this.mid - ph / this.up) * factor, w = 2 * x / (factor * this.taps * Math.PI);
        sum += t[i] = (x ? Math.sin(x) / x : 1) * bessel(9 * Math.sqrt(Math.max(1 - w * w, 0)));
      }
      return t.map(v => v / sum);
    });
    // how many samples ffmpeg makes: it mirrors half of what is left over at the end
    const at = n => Math.floor(n * this.down / this.up), count = room => Math.max(0, Math.ceil((room + 1) * this.up / this.down));
    const inside = count(frames - this.taps + this.mid), left = frames - (at(inside) - this.mid), extra = (Math.min(left, this.taps) + 1) >> 1;
    this.count = count(frames + extra - this.taps + this.mid);
    this.frames = frames;
    this.per = Math.max(1, Math.floor(this.count / 600));
    this.raw = new Int32Array(Math.min(600, Math.ceil(this.count / this.per)));
    this.n = 0;
    this.buf = new Float64Array(this.taps * 4 + 262144); this.len = 0; this.first = 0; this.seen = 0;   // buf[0] is input sample `first`
  }
  /* mono samples from -1 to 1 */
  push(x, len = x.length) {
    for (let o = 0; o < len;) {
      const k = Math.min(len - o, 65536);
      if (!this.seen) {   // keep room in front for the mirrored start
        this.first = -this.mid; this.len = this.mid;
      }
      this.buf.set(x.subarray(o, o + k), this.len);
      this.len += k; this.seen += k; o += k;
      this.run();
    }
  }
  run(end = false) {
    if (!this.ready) {
      if (this.seen <= this.mid && !end) return;
      for (let i = 1; i <= this.mid; i++) this.buf[this.mid - i] = this.buf[this.mid + Math.min(i, Math.max(0, this.seen - 1))];
      this.ready = true;
    }
    for (; this.n < this.count; this.n++) {
      const pos = this.n * this.down, at = Math.floor(pos / this.up), s = at - this.mid - this.first;
      if (s + this.taps > this.len) break;
      const t = this.bank[pos % this.up]; let v = 0;
      for (let i = 0; i < t.length; i++) v += t[i] * this.buf[s + i];
      v = Math.max(-32768, Math.min(32767, Math.round(v * 32768)));
      const p = Math.floor(this.n / this.per), a = Math.abs(v);
      if (p < this.raw.length && a > this.raw[p]) this.raw[p] = a;
    }
    const gone = Math.min(this.len, Math.floor(this.n * this.down / this.up) - this.mid - this.first);
    if (gone > 0) { this.buf.copyWithin(0, gone, this.len); this.len -= gone; this.first += gone; }
  }
  finish() {
    const real = this.len;
    for (let i = 0; i < this.taps && this.len < this.buf.length; i++) this.buf[this.len++] = this.buf[Math.max(0, real - 1 - i)];
    this.run(true);
    return { peaks: Peaks.scale(this.raw), duration: this.count / OUT };
  }
  /* from 0 to 100, as the site stores them; halves go to the even number, as in Python */
  static scale(raw) {
    const top = Math.max(1, ...raw);
    return Array.from(raw, v => { const x = v * 100 / top, r = Math.floor(x); return x - r === 0.5 ? r + (r & 1) : Math.round(x); });
  }
}
