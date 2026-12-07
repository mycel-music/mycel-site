/* A WAV or AIFF download made from the site's FLAC, piece by piece. Started by app.js (convertDownload) for one file.
   It fetches the FLAC with the site's tags in front of it (tags=id3), decodes it block by block with libFLAC (the library the
   upload uses) and writes each block out as it comes, so a long file never has to be in memory at once:
   - into a file in the browser's own storage on disk (the origin private file system, written with a sync handle, which
     only workers have): Chromium, Firefox, Safari on a Mac and on iPhone and iPad. The page then saves that file;
   - in a private window, where that storage is missing, into a Blob in pieces (Chromium keeps big Blobs on disk, Safari and
     Firefox in memory). On a phone that is only tried up to 600 MB.
   The samples are the FLAC's own whole numbers, so the file has exactly the master's samples. The tags go at the end: a
   LIST/INFO and an "id3 " chunk for WAV, an "ID3 " chunk for AIFF.
   In: { url, fmt: 'wav' | 'aiff', phone }. Out: { progress: 0…1 } now and then, then { done: { opfs | blob, name, size } }
   or { error }. */
const DIR = new URL('./', self.location.href).href;
self.FLAC_SCRIPT_LOCATION = DIR + 'vendor/';
const OUT = 4 << 20, AHEAD = 16 << 20, LOW = 8 << 20, PIECE = 16 << 20, HOUR = 3600e3, PHONE_MEMORY = 600e6, PREFIX = 'mycel-dl-';

class Said extends Error {}   // a message for the visitor, shown as it is
const mb = n => `${Math.round(n / 1e6)} MB`;
let drop = null;   // removes a file half made

onmessage = async e => {
  try { postMessage({ done: await make(e.data) }); }
  catch (er) {
    drop?.();
    postMessage({ error: er instanceof Said ? er.message
      : er?.name === 'QuotaExceededError' ? 'This device has no room left for the file. Free some space, or download the FLAC instead.'
      : `The file could not be made (${er?.message || er}). Try again, or download the FLAC instead.` });
  }
};

async function make({ url, fmt, phone }) {
  try { importScripts(DIR + 'vendor/libflac.min.wasm.js'); } catch { throw new Said('Part of the page could not be loaded. Reload it and try again.'); }
  const flacReady = new Promise((ok, no) => {
    if (Flac.isReady()) return ok();
    const t = setTimeout(() => no(new Said('The FLAC decoder could not be loaded. Reload the page and try again.')), 30e3);
    Flac.on('ready', () => { clearTimeout(t); ok(); });
  });
  /* The FLAC is asked for in pieces of PIECE bytes, the next one only when it is needed: Safari takes in a whole answer as
     fast as the line brings it, however slowly the page reads it (on a 65 MB/s line its page held 600 MB for a 90-minute
     file, and more when the page read slower). The first answer, the whole file, counts the download on the site and gives
     the file name; it is only read for its first piece and then stopped. The rest are range requests (resume), which the
     site does not count again. */
  const r = await fetch(url);
  if (!r.ok) throw new Said((await r.json().catch(() => ({}))).error || 'Download failed');
  const cd = /filename\*=UTF-8''([^;]+)/.exec(r.headers.get('content-disposition') || '');
  const name = cd ? decodeURIComponent(cd[1]).replace(/\.flac$/, '.' + fmt) : 'track.' + fmt;
  const etag = r.headers.get('etag');

  /* what has come in and not been decoded yet */
  let reader = r.body.getReader(), first = true, at = 0, total = +r.headers.get('content-length') || Infinity, buffered = 0, ended = false;
  const q = [];
  const next = async () => {   // the next piece, as a reader
    const p = await fetch(url, { headers: { range: `bytes=${at}-${Math.min(at + PIECE, total) - 1}` } });
    if (p.status !== 206 || p.headers.get('etag') !== etag) throw new Said('The file changed on the site while it was being made. Try again.');
    total = +/\/(\d+)$/.exec(p.headers.get('content-range'))[1];
    return p.body.getReader();
  };
  const fill = async (until = AHEAD) => {
    while (!ended && buffered < until) {
      if (!reader) reader = await next();
      const { value, done } = await reader.read();
      if (value?.length) { q.push(value); buffered += value.length; at += value.length; }
      if (done || at >= total) { ended = first && done || at >= total; reader = null; first = false; }
      else if (first && at >= PIECE) { reader.cancel().catch(() => {}); first = false; reader = null; }
    }
  };
  const take = n => {   // the next n bytes, or fewer at the end
    const out = new Uint8Array(Math.min(n, buffered));
    for (let o = 0; o < out.length;) {
      const k = Math.min(q[0].length, out.length - o);
      out.set(q[0].subarray(0, k), o); o += k;
      if (k === q[0].length) q.shift(); else q[0] = q[0].subarray(k);
    }
    buffered -= out.length;
    return out;
  };

  /* the site's tags come first, as an ID3 block; its size is in its own header */
  await fill(10);
  let id3 = null;
  const top = take(10);
  if (top[0] === 0x49 && top[1] === 0x44 && top[2] === 0x33) {
    const n = 10 + ((top[6] & 127) << 21 | (top[7] & 127) << 14 | (top[8] & 127) << 7 | (top[9] & 127));
    await fill(n);
    id3 = new Uint8Array(n); id3.set(top); id3.set(take(n - 10), 10);
  } else { q.unshift(top); buffered += top.length; }   // a site from before: no tags in front
  await flacReady;

  /* libFLAC asks for bytes while it decodes and can't wait, so it is only run while plenty are here (or all of them) */
  let info = null, bad = false, sink = null, frames = 0, told = 0, B = 2, aiff = fmt === 'aiff';
  const dec = Flac.create_libflac_decoder(true);   // true: checks the MD5 of the samples at the end
  const st = Flac.init_decoder_stream(dec, want => {
    if (!buffered) return { buffer: null, readDataLength: 0, error: !ended };
    const b = take(want);
    return { buffer: b, readDataLength: b.length, error: false };
  }, (data, f) => {
    const ch = data.map(d => (f.bitsPerSample === 16 ? new Int16Array(d.buffer, 0, f.blocksize) : new Int32Array(d.buffer, 0, f.blocksize)));
    sink.samples(ch, f.blocksize);
    frames += f.blocksize;
  }, () => { bad = true; }, m => { if (m && m.sampleRate) info = m; });
  if (st !== 0) throw new Error(`the FLAC decoder did not start (${st})`);
  const damaged = () => new Said('The FLAC on the site could not be read. Download the FLAC instead.');
  const step = () => { if (!Flac.FLAC__stream_decoder_process_single(dec) || bad) throw damaged(); return Flac.FLAC__stream_decoder_get_state(dec) !== 4; };

  await fill();
  while (!info) { if (!step()) throw damaged(); if (!info && !ended && buffered < LOW) await fill(); }
  const chs = info.channels, bits = info.bitsPerSample, n = info.total_samples;
  if (![16, 24].includes(bits) || !n) throw damaged();
  B = bits / 8;
  const len = n * chs * B, pad = len % 2, tags = id3 ? tagChunks(id3, aiff) : [], more = tags.reduce((x, y) => x + y.length, 0);
  const head = header(chs, n, info.sampleRate, bits, aiff, len + pad + more), size = head.length + len + pad + more;
  sink = await open(size, phone);
  sink.write(head);

  for (let going = true; going;) {
    if (!ended && buffered < LOW) await fill();
    going = step();
    if (performance.now() - told > 250) { told = performance.now(); postMessage({ progress: frames / n }); }
  }
  if (!Flac.FLAC__stream_decoder_finish(dec)) throw damaged();   // the samples' MD5 does not match the FLAC's header
  Flac.FLAC__stream_decoder_delete(dec);
  if (frames !== n) throw damaged();
  if (pad) sink.write(new Uint8Array(1));
  for (const t of tags) sink.write(t);
  return { ...sink.close(), name, size };

  /* where the file goes: storage on disk if this browser has it and gives it room, else a Blob (not on a phone above 600 MB) */
  async function open(size, phone) {
    let root = null, h = null, room = true;
    try {
      root = await navigator.storage.getDirectory();
      if (!self.FileSystemSyncAccessHandle) throw new Error('no sync handle');
    } catch { root = null; }
    if (root) {
      for await (const [k, x] of root.entries()) {   // files from earlier downloads that were not removed
        if (!k.startsWith(PREFIX)) continue;
        try { if (Date.now() - (await x.getFile()).lastModified > HOUR) await root.removeEntry(k); } catch {}
      }
      const est = await navigator.storage.estimate?.().catch(() => null);
      room = !est?.quota || est.quota - (est.usage || 0) >= size + 20e6;
    }
    if (root && room) {
      const file = PREFIX + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + fmt;
      h = await (await root.getFileHandle(file, { create: true })).createSyncAccessHandle();
      h.truncate(0);
      let pos = 0;
      drop = () => { try { h.close(); } catch {} root.removeEntry(file).catch(() => {}); };
      return buffered_(b => { pos += h.write(b, { at: pos }); }, () => { h.flush(); h.close(); drop = null; return { opfs: file }; });
    }
    if (phone && size > PHONE_MEMORY) throw new Said(root ? `This device has no room for the file (${mb(size)}). Free some space, or download the FLAC instead.`
      : `This file (${mb(size)}) is too big to make in a private window on a phone. Open the page in a normal window, or download the FLAC instead.`);
    const parts = [];
    return buffered_(b => parts.push(new Blob([b.slice()])), () => ({ blob: new Blob(parts, { type: aiff ? 'audio/aiff' : 'audio/wav' }) }));
  }
  /* samples and other bytes gather in one buffer, which goes out when full */
  function buffered_(out, end) {
    const u = new Uint8Array(OUT);
    let o = 0;
    const flush = () => { if (o) out(u.subarray(0, o)); o = 0; };
    return {
      write(b) { if (o + b.length > OUT) flush(); if (b.length > OUT) out(b); else { u.set(b, o); o += b.length; } },
      samples(ch, k) {
        const c = ch.length;
        if (o + k * c * B > OUT) flush();
        if (B === 2) for (let i = 0; i < k; i++) for (let j = 0; j < c; j++) { const x = ch[j][i]; if (aiff) { u[o] = x >> 8; u[o + 1] = x; } else { u[o] = x; u[o + 1] = x >> 8; } o += 2; }
        else for (let i = 0; i < k; i++) for (let j = 0; j < c; j++) { const x = ch[j][i]; if (aiff) { u[o] = x >> 16; u[o + 1] = x >> 8; u[o + 2] = x; } else { u[o] = x; u[o + 1] = x >> 8; u[o + 2] = x >> 16; } o += 3; }
      },
      close() { flush(); return end(); },
    };
  }
}

/* the header in front of the samples. more: what follows the header (samples, pad byte, tags) */
function header(ch, n, rate, bits, aiff, more) {
  const B = bits / 8, len = n * ch * B, b = new Uint8Array(aiff ? 54 : 44), v = new DataView(b.buffer);
  const str = (o, x) => { for (let i = 0; i < x.length; i++) b[o + i] = x.charCodeAt(i); };
  if (aiff) {
    str(0, 'FORM'); v.setUint32(4, 46 + more); str(8, 'AIFF'); str(12, 'COMM'); v.setUint32(16, 18); v.setUint16(20, ch); v.setUint32(22, n);
    v.setUint16(26, bits);
    const e = Math.floor(Math.log2(rate)), m = rate / 2 ** e;   // the sample rate as an 80-bit extended float
    v.setUint16(28, 16383 + e); v.setUint32(30, Math.floor(m * 2 ** 31) >>> 0); v.setUint32(34, Math.floor((m * 2 ** 31 % 1) * 2 ** 32) >>> 0);
    str(38, 'SSND'); v.setUint32(42, 8 + len); v.setUint32(46, 0); v.setUint32(50, 0);
  } else {
    str(0, 'RIFF'); v.setUint32(4, 36 + more, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
    v.setUint16(22, ch, true); v.setUint32(24, rate, true); v.setUint32(28, rate * ch * B, true); v.setUint16(32, ch * B, true);
    v.setUint16(34, bits, true); str(36, 'data'); v.setUint32(40, len, true);
  }
  return b;
}

/* The ID3 block's text frames, for a WAV's LIST/INFO chunk: ID3v2.3, text in Latin-1 or UTF-16 with a BOM (as the site writes it) */
function id3Text(b) {
  const out = {}, size = 10 + ((b[6] & 127) << 21 | (b[7] & 127) << 14 | (b[8] & 127) << 7 | (b[9] & 127));
  for (let o = 10; o + 10 <= size && b[o];) {
    const id = String.fromCharCode(...b.subarray(o, o + 4)), n = b[o + 4] << 24 | b[o + 5] << 16 | b[o + 6] << 8 | b[o + 7], d = b.subarray(o + 10, o + 10 + n);
    const txt = x => (d[0] === 1 ? new TextDecoder('utf-16le').decode(x.subarray(2)) : String.fromCharCode(...x)).replace(/\0+$/, '');
    if (id[0] === 'T' && id !== 'TXXX') out[id] = txt(d.subarray(1));
    if (id === 'COMM') { const w = d[0] === 1, rest = d.subarray(4); let i = 0; while (i < rest.length && (w ? rest[i] || rest[i + 1] : rest[i])) i += w ? 2 : 1; out.COMM = txt(rest.subarray(i + (w ? 2 : 1))); }
    o += 10 + n;
  }
  return out;
}
/* RIFF chunks after the audio: LIST/INFO (what Windows Explorer shows; UTF-8, as ffmpeg writes it) and the ID3 block as an
   "id3 " chunk, which iTunes, Traktor, Rekordbox and Serato read. AIFF gets the ID3 block as an "ID3 " chunk. */
function tagChunks(id3, aiff) {
  const te = new TextEncoder(), parts = [];
  const chunk = (id, body) => { const hd = new Uint8Array(8), v = new DataView(hd.buffer); for (let i = 0; i < 4; i++) hd[i] = id.charCodeAt(i); v.setUint32(4, body.length, !aiff); parts.push(hd, body); if (body.length % 2) parts.push(new Uint8Array(1)); };
  if (!aiff) {
    const f = id3Text(id3), info = [['INAM', f.TIT2], ['IART', f.TPE1], ['IPRD', f.TALB], ['ITRK', f.TRCK], ['ICRD', f.TYER], ['IGNR', f.TCON], ['ICMT', f.COMM]].filter(([, x]) => x);
    if (info.length) {
      const sub = info.flatMap(([k, x]) => { const t = te.encode(x + '\0'), hd = new Uint8Array(8), v = new DataView(hd.buffer); for (let i = 0; i < 4; i++) hd[i] = k.charCodeAt(i); v.setUint32(4, t.length, true); return t.length % 2 ? [hd, t, new Uint8Array(1)] : [hd, t]; });
      const body = new Uint8Array(4 + sub.reduce((n, x) => n + x.length, 0)); body.set(te.encode('INFO')); let o = 4; for (const x of sub) { body.set(x, o); o += x.length; }
      chunk('LIST', body);
    }
  }
  chunk(aiff ? 'ID3 ' : 'id3 ', id3);
  return parts;
}
