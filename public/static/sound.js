/* The sound fingerprint: 512 numbers that say how a track sounds, made in this browser while it is uploaded.
   Not to be mixed up with fingerprint() in upload.js, which recognises a file by its bytes.

   How it is made (the same steps as Mycel's reference run in Python, so both give the same numbers):
   mono sound → 48 kHz → windows of 10 s, end to end (a last piece of 5 s or more is repeated to fill one, a shorter
   one is dropped) → the whole track brought to one loudness (below) → the listening half of CLAP on every window that
   is not silent → each result brought to length 1 → their mean, brought to length 1.

   Loudness (decided 11 Dec 2026). The model hears loudness: the same music 6 dB quieter gives other
   numbers. So every track is brought to one level first, LEVEL, measured as the RMS of its windows that are not
   silent. One gain for the whole track: a quiet intro stays quiet beside the rest. A nearly silent track is lifted
   by at most MAX_GAIN. The model's input is a loudness in dB per pitch and moment, so a gain is a plain shift of it,
   down to its floor (FLOOR): each window is kept in that form while the track streams by (64,064 numbers, as 16-bit),
   and the model runs once the track's level is known. Nothing of the sound itself is kept.

   The model is not part of the site's files (78 MB; a site's own files may have 25 MB each). It lies in the artist's
   own storage and comes from the site itself (/media/model/…, see soundModel() in the worker). The library
   (vendor/transformers.min.js) would otherwise fetch it from huggingface.co, and its runtime from cdn.jsdelivr.net:
   both are turned off here. Of the runtime's builds only the plain one is on the site; the library's default
   ("asyncify", 27 MB) is for graphics cards and too big for a site's files, so the plain one is named.

   Numbers of different models, or of different sizes of one model, are different measures: ID names this one and is
   stored with every fingerprint. Change MODEL, DTYPE or the steps above and ID must change too. */
export const MODEL = 'Xenova/larger_clap_music_and_speech', DTYPE = 'q8', ID = `${MODEL}@${DTYPE}-level-14dB`, DIM = 512;
export const BASE = '/media/model/';
const SR = 48000, WIN = 10 * SR, SILENT = 1e-3;
export const LEVEL = 0.2, MAX_GAIN = 10;   // RMS of the windows that sound; at most +20 dB
const FLOOR = -100, Q = 256;                 // the model input's floor in dB; 1/256 dB steps while kept

/* Mono 48 kHz from any rate: windowed sinc, 32 taps each side, Kaiser window. */
const tables = {};
export function resample(x, rate, to = SR) {
  if (rate === to) return x;
  const ratio = to / rate, n = Math.floor(x.length * ratio), out = new Float32Array(n);
  const cut = Math.min(1, ratio) * 0.95, half = 32, beta = 9, STEPS = 512;
  let table = tables[cut];
  if (!table) {
    const i0 = z => { let s = 1, t = 1; for (let k = 1; k < 25; k++) { t *= (z / (2 * k)) ** 2; s += t; } return s; }, den = i0(beta);
    table = tables[cut] = new Float32Array((half + 1) * STEPS + 1);
    for (let i = 0; i < table.length; i++) {
      const d = i / STEPS, a = Math.PI * d * cut, w = d >= half ? 0 : i0(beta * Math.sqrt(1 - (d / half) ** 2)) / den;
      table[i] = (a === 0 ? 1 : Math.sin(a) / a) * w * cut;
    }
  }
  for (let i = 0; i < n; i++) {
    const c = i / ratio, k0 = Math.floor(c); let s = 0;
    for (let k = Math.max(0, k0 - half + 1), end = Math.min(x.length - 1, k0 + half); k <= end; k++) {
      const d = Math.abs(c - k) * STEPS, j = d | 0;
      s += x[k] * (table[j] + (table[j + 1] - table[j]) * (d - j));
    }
    out[i] = s;
  }
  return out;
}

const rms = w => { let s = 0; for (let i = 0; i < w.length; i++) s += w[i] * w[i]; return Math.sqrt(s / w.length); };
const unit = v => { let s = 0; for (const a of v) s += a * a; s = Math.sqrt(s) || 1; for (let i = 0; i < v.length; i++) v[i] /= s; return v; };

/* Loads the library and the model, once. dir: where the site's static files are ('…/static/'). Throws when the model
   is not in the site's storage or this browser can't run it; the caller then simply goes on without a fingerprint. */
export async function open(dir, base = BASE) {
  const T = await import(dir + 'vendor/transformers.min.js'), wasm = T.env.backends.onnx.wasm;
  wasm.wasmPaths = { mjs: dir + 'vendor/ort-wasm-simd-threaded.mjs', wasm: dir + 'vendor/ort-wasm-simd-threaded.wasm' };
  wasm.numThreads = 1;   // more would need two headers on the whole admin page (cross-origin isolation); not set
  wasm.proxy = false;
  T.env.allowRemoteModels = false; T.env.allowLocalModels = true; T.env.localModelPath = base;
  const processor = await T.AutoProcessor.from_pretrained(MODEL);
  const net = await T.ClapAudioModelWithProjection.from_pretrained(MODEL, { dtype: DTYPE });
  const embed = async w => { const { audio_embeds } = await net(await processor(w)); return unit(Float32Array.from(audio_embeds.data)); };
  /* a window in the model's input form, kept small until the track's gain is known */
  const keep = async w => { const f = (await processor(w)).input_features, k = new Int16Array(f.data.length);
    for (let i = 0; i < k.length; i++) k[i] = Math.max(-32768, Math.min(32767, Math.round(f.data[i] * Q)));
    return { dims: f.dims, k, T: f.constructor }; };
  const hear = async ({ dims, k, T }, off) => { const d = new Float32Array(k.length);
    for (let i = 0; i < k.length; i++) { const v = k[i] / Q; d[i] = v <= FLOOR ? v : Math.max(FLOOR, v + off); }
    const { audio_embeds } = await net({ input_features: new T('float32', d, dims) }); return unit(Float32Array.from(audio_embeds.data)); };

  /* fed in pieces, as the upload passes the decoded sound along: nothing is kept but ten seconds at a time
       const s = sound.stream(rate, channels);  await s.push(piece, frames);  …  const { vector, windows, silent } = await s.finish();
     piece: mono, the mean of the file's channels. channels: how many the file has. The numbers depend on how loud the
     sound is (6 dB less and the same music is only 0.92 alike), so the level must be the reference's: that run read
     files with ffmpeg, which adds two channels and divides by √2, not by 2. A stereo file is therefore taken 3 dB up. */
  function stream(rate, channels = 1) {
    const need = 10 * rate, buf = new Float32Array(need), gain = channels === 2 ? Math.SQRT2 : 1;
    let at = 0, n = 0, silent = 0, first = null, power = 0;
    const kept = [];
    const fit = x => { const r = resample(x, rate), w = new Float32Array(WIN); w.set(r.subarray(0, WIN)); if (r.length < WIN) w.fill(r[r.length - 1] || 0, r.length); return w; };
    const take = async w => {
      n++;
      const r = rms(w);
      if (r < SILENT) { silent++; first ??= w; return; }
      power += r * r; kept.push(await keep(w));
    };
    return {
      async push(piece, len = piece.length) {
        for (let i = 0; i < len;) {
          const k = Math.min(need - at, len - i);
          if (gain === 1) buf.set(piece.subarray(i, i + k), at); else for (let j = 0; j < k; j++) buf[at + j] = piece[i + j] * gain;
          at += k; i += k;
          if (at === need) { await take(fit(buf)); at = 0; }
        }
      },
      async finish() {
        if (at >= need / 2 || !n) {
          const rest = buf.slice(0, at), w = new Float32Array(need);
          if (at) for (let i = 0; i < need; i++) w[i] = rest[i % at];
          await take(fit(w));
        }
        if (!kept.length) return { vector: await embed(first), windows: n, silent, gain: 1 };   // a track of silence still gets its numbers
        const gain = Math.min(MAX_GAIN, LEVEL / Math.sqrt(power / kept.length)), off = 20 * Math.log10(gain);
        let sum = null;
        while (kept.length) { const v = await hear(kept.shift(), off); sum ??= new Float32Array(v.length); for (let a = 0; a < v.length; a++) sum[a] += v[a]; }
        return { vector: unit(sum), windows: n, silent, gain };
      },
    };
  }
  return { id: ID, stream };
}

/* 512 numbers ↔ the text they are sent and stored as (little-endian 32-bit floats, base64) */
export function pack(v) {
  const b = new Uint8Array(new Float32Array(v).buffer); let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s);
}
export function unpack(t) {
  const s = atob(t), b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return new Float32Array(b.buffer);
}
export const likeness = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
