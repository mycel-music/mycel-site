/* Story video: a part of a track as an upright video (1080 × 1920, the size of a phone story), made in the browser.
   The picture is the cover, the title and the waveform of that part, which fills as the music plays; the sound is the
   part itself. Nothing is sent anywhere: the site's own MP3 is read, and the video is put together on this device.

   Loaded only when someone opens the dialog (import('/static/story.js')). It knows nothing about the page: app.js hands
   it the colours, the fonts, the cover and the words.

   storyWays()                         → 'codecs' | 'record' | null   how this browser can make the video
   storyAudio(url, { start, len, duration })  → AudioBuffer           that part of the MP3, at 48 kHz
   storyPeaks(url, { start, len, duration }, per, signal)  → Float32Array   how loud that part is, per values a second
   storyBars(buffer | peaks, n)        → [0…1]                        the bars of the waveform
   storyDraw(g, scene, at)             draws one picture; at = 0…1, how far the part has played
   storyMake(canvas, scene, pcm, { way, on, signal })  → Blob (video/mp4)

   scene: { cover: Image, title, artist, host, start, len, bars, bg, fg, mut, wave, waveOn, head, mono }

   Two ways to make it. 'codecs' (WebCodecs) encodes picture by picture, as fast as the device can, and the file is
   written by vendor/mp4-muxer.mjs. 'record' is for browsers without it: the canvas and the sound are recorded while
   they play, so it takes as long as the part is. */

export const STORY = { w: 1080, h: 1920, fps: 30, rate: 48000 };
const VIDEO = ['avc1.640028', 'avc1.4d0028', 'avc1.42e028'], AUDIO = 'mp4a.40.2';
const RECORD = ['video/mp4;codecs="avc1.640028,mp4a.40.2"', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4'];
const vConf = codec => ({ codec, width: STORY.w, height: STORY.h, bitrate: 5e6, framerate: STORY.fps, avc: { format: 'avc' } });
const aConf = { codec: AUDIO, numberOfChannels: 2, sampleRate: STORY.rate, bitrate: 192000 };

async function videoCodec() {
  if (!('VideoEncoder' in window && 'AudioEncoder' in window && 'VideoFrame' in window && 'AudioData' in window)) return null;
  try {
    if (!(await AudioEncoder.isConfigSupported(aConf)).supported) return null;
    for (const c of VIDEO) if ((await VideoEncoder.isConfigSupported(vConf(c))).supported) return c;
  } catch {}
  return null;
}
const recordType = () => 'MediaRecorder' in window && HTMLCanvasElement.prototype.captureStream ? RECORD.find(t => MediaRecorder.isTypeSupported(t)) || null : null;
export async function storyWays() { return await videoCodec() ? 'codecs' : recordType() ? 'record' : null; }

/* The part of the MP3 that is needed, not the whole file (a two-hour mix has 280 MB). The site's MP3s have a constant
   bit rate, so a time is a place in the file once the tag in front is skipped. A little more is read before and after,
   because a decoder needs a moment to find its footing, and cut away again. */
async function read(url, { start, len, duration }, rate, signal) {
  const head = await fetch(url, { headers: { range: 'bytes=0-9' }, signal });
  if (!head.ok) throw new Error('The audio could not be read.');
  const total = +(/\/(\d+)$/.exec(head.headers.get('content-range') || '') || [])[1] || 0, b = new Uint8Array(await head.arrayBuffer());
  if (!total || !duration) throw new Error('The audio could not be read.');
  const tag = b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33 ? 10 + (b[5] & 16 ? 10 : 0) + ((b[6] & 127) << 21 | (b[7] & 127) << 14 | (b[8] & 127) << 7 | b[9] & 127) : 0;
  const per = (total - tag) / duration;
  const from = tag + Math.floor(Math.max(0, start - 1) * per), to = Math.min(total, tag + Math.ceil((start + len + 1) * per)) - 1;
  const res = await fetch(url, { headers: { range: `bytes=${from}-${to}` }, signal });
  if (!res.ok) throw new Error('The audio could not be read.');
  const AC = window.OfflineAudioContext || window.webkitOfflineAudioContext, ctx = new AC(2, rate, rate);
  /* Safari decodes a piece only if it begins with a whole frame: the first place where a frame starts and the next
     one follows where the first says it ends */
  const d = new Uint8Array(await res.arrayBuffer()), at = frameStart(d);
  if (at < 0) throw new Error('The audio could not be read.');
  const all = await new Promise((ok, no) => { const p = ctx.decodeAudioData(d.slice(at).buffer, ok, () => no(new Error('The audio could not be read.'))); if (p?.then) p.then(ok, () => no(new Error('The audio could not be read.'))); });
  const skip = Math.max(0, Math.round((start - (from + at - tag) / per) * rate));
  return { ctx, all, skip, n: Math.max(0, Math.min(Math.round(len * rate), all.length - skip)) };
}
export async function storyAudio(url, part) {
  const { ctx, all, skip, n } = await read(url, part, STORY.rate);
  if (n < STORY.rate) throw new Error('This part is too short to make a video of.');
  const out = ctx.createBuffer(2, n, STORY.rate), fin = Math.round(.1 * STORY.rate), fout = Math.round(.6 * STORY.rate);
  for (let c = 0; c < 2; c++) {
    const d = out.getChannelData(c); d.set(all.getChannelData(Math.min(c, all.numberOfChannels - 1)).subarray(skip, skip + n));
    for (let i = 0; i < fin; i++) d[i] *= i / fin;                    // no click at the start,
    for (let i = 0; i < fout; i++) d[n - 1 - i] *= i / fout;          // and the end fades out
  }
  return out;
}
/* The close-up of a long file: how loud a stretch is, `per` values a second (0…1), from the sound itself. The site
   keeps 600 to 1000 peaks a track, which in a two-hour mix is one every seven seconds or more. Decoded at 8 kHz: for
   loudness that is enough, and three minutes then need 12 MB of memory, not 70. */
export async function storyPeaks(url, part, per = 2, signal) {
  const rate = 8000, { all, skip, n } = await read(url, part, rate, signal), win = rate / per, out = new Float32Array(Math.floor(n / win));
  const l = all.getChannelData(0), r = all.getChannelData(all.numberOfChannels > 1 ? 1 : 0);
  for (let i = 0; i < out.length; i++) { let m = 0; for (let j = skip + i * win, e = j + win; j < e; j += 2) { const v = Math.max(Math.abs(l[j]), Math.abs(r[j])); if (v > m) m = v; } out[i] = m; }
  return out;
}

/* MPEG-1 Layer III, which is what the site's MP3s are: where a frame starts, and how long its header says it is */
const MP3_KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0], MP3_RATE = [44100, 48000, 32000, 0];
function frameStart(d) {
  const size = i => d[i] === 0xff && (d[i + 1] & 0xfe) === 0xfa ? Math.floor(144000 * MP3_KBPS[d[i + 2] >> 4] / (MP3_RATE[d[i + 2] >> 2 & 3] || Infinity)) + (d[i + 2] >> 1 & 1) : 0;
  for (let i = 0; i < d.length - 4; i++) { const n = size(i); if (n > 4 && i + n < d.length - 4 && size(i + n) > 4) return i; }
  return -1;
}

/* n bars, 0…1, the loudest one 1: from the sound itself, or (before the sound is read) from a stretch of the peaks the site keeps */
export function storyBars(src, n) {
  const out = new Array(n).fill(0);
  if (Array.isArray(src)) { for (let i = 0; i < n; i++) out[i] = src.length ? src[Math.min(src.length - 1, Math.floor(i / n * src.length))] || 0 : 0; }
  else {
    const l = src.getChannelData(0), r = src.getChannelData(src.numberOfChannels > 1 ? 1 : 0), per = l.length / n;
    for (let i = 0; i < n; i++) { let m = 0; for (let j = Math.floor(i * per), e = Math.floor((i + 1) * per); j < e; j += 8) { const v = Math.max(Math.abs(l[j]), Math.abs(r[j])); if (v > m) m = v; } out[i] = m; }
  }
  const top = Math.max(...out) || 1;
  return out.map(v => v / top);
}

const clock = s => { s = Math.max(0, Math.floor(s)); const m = Math.floor(s / 60); return (m >= 60 ? Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
/* one line that fits: first smaller, then cut with … */
function fit(g, text, weight, size, least, family, width) {
  for (; size > least; size -= 2) { g.font = `${weight} ${size}px ${family}`; if (g.measureText(text).width <= width) return text; }
  g.font = `${weight} ${least}px ${family}`;
  while (text.length > 1 && g.measureText(text + '…').width > width) text = text.slice(0, -1).trimEnd();
  return text + '…';
}
/* The picture. One shape serves stories, Reels, Shorts and TikTok, which all take 1080 × 1920: everything stays clear of
   the top 240 and the bottom 430 pixels and of the right edge, where those apps put their own buttons and captions. */
const X = 120, TOP = 240, W = 840, BAR = 6, GAP = 4;
export const STORY_BARS = Math.floor((W + GAP) / (BAR + GAP));
export function storyDraw(g, s, at) {
  g.fillStyle = s.bg; g.fillRect(0, 0, STORY.w, STORY.h);
  const im = s.cover, iw = im?.naturalWidth || im?.width || 0, ih = im?.naturalHeight || im?.height || 0;
  if (iw && ih) { const side = Math.min(iw, ih); g.drawImage(im, (iw - side) / 2, (ih - side) / 2, side, side, X, TOP, W, W); }
  else {   // no size of its own (a drawn picture without one, in Safari): it is drawn into the square as it is
    g.fillStyle = s.wave; g.fillRect(X, TOP, W, W);
    if (im?.complete) try { g.drawImage(im, X, TOP, W, W); } catch {}
  }
  g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  g.fillStyle = s.fg; g.fillText(fit(g, s.title, 500, 64, 44, s.head, W), X, TOP + 942);
  g.fillStyle = s.mut; if (s.artist) g.fillText(fit(g, s.artist, 400, 40, 32, s.head, W), X, TOP + 1004);
  const mid = TOP + 1120, tall = 140, n = s.bars.length;
  for (let i = 0; i < n; i++) {
    const bh = Math.max(BAR, s.bars[i] * tall);
    g.fillStyle = (i + .5) / n <= at ? s.waveOn : s.wave;
    g.fillRect(X + i * (BAR + GAP), mid - bh / 2, BAR, bh);
  }
  g.font = `400 30px ${s.mono}`; g.fillStyle = s.mut;
  g.fillText(clock(s.start + at * s.len), X, TOP + 1250);
  if (s.host) { g.textAlign = 'right'; g.fillText(fit(g, s.host, 400, 30, 22, s.mono, W - 160), X + W, TOP + 1250); g.textAlign = 'left'; }
}

const wait = ms => new Promise(r => setTimeout(r, ms));
const stopped = () => Object.assign(new Error('stopped'), { name: 'AbortError' });

export async function storyMake(canvas, scene, pcm, { way, on = () => {}, signal } = {}) {
  canvas.width = STORY.w; canvas.height = STORY.h;
  const g = canvas.getContext('2d'), len = pcm.length / STORY.rate, s = { ...scene, len };
  return way === 'record' ? record(canvas, g, s, pcm, on, signal) : encode(canvas, g, s, pcm, on, signal);
}

async function encode(canvas, g, s, pcm, on, signal) {
  const codec = await videoCodec(); if (!codec) throw new Error('This browser can’t make the video.');
  const { Muxer, ArrayBufferTarget } = await import('/static/vendor/mp4-muxer.mjs');
  const mux = new Muxer({ target: new ArrayBufferTarget(), fastStart: 'in-memory', firstTimestampBehavior: 'offset',
    video: { codec: 'avc', width: STORY.w, height: STORY.h, frameRate: STORY.fps }, audio: { codec: 'aac', numberOfChannels: 2, sampleRate: STORY.rate } });
  let fail = null;
  const venc = new VideoEncoder({ output: (c, m) => mux.addVideoChunk(c, m), error: e => { fail ||= e; } });
  const aenc = new AudioEncoder({ output: (c, m) => mux.addAudioChunk(c, m), error: e => { fail ||= e; } });
  const check = () => { if (fail) throw fail; if (signal?.aborted) throw stopped(); };
  try {
    venc.configure(vConf(codec)); aenc.configure(aConf);
    const L = pcm.getChannelData(0), R = pcm.getChannelData(1), step = STORY.rate;   // the sound, a second at a time
    for (let i = 0; i < pcm.length; i += step) {
      const n = Math.min(step, pcm.length - i), data = new Float32Array(n * 2);
      data.set(L.subarray(i, i + n), 0); data.set(R.subarray(i, i + n), n);
      const a = new AudioData({ format: 'f32-planar', sampleRate: STORY.rate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(i / STORY.rate * 1e6), data });
      aenc.encode(a); a.close(); check();
    }
    const frames = Math.floor(s.len * STORY.fps), us = 1e6 / STORY.fps;
    for (let i = 0; i < frames; i++) {
      storyDraw(g, s, i / frames);
      const f = new VideoFrame(canvas, { timestamp: Math.round(i * us), duration: Math.round(us) });
      venc.encode(f, { keyFrame: i % (STORY.fps * 2) === 0 }); f.close();
      while (venc.encodeQueueSize > 3) { await wait(2); check(); }
      if (i % 5 === 0) { on(i / frames); await wait(0); }   // the page stays alive, and Stop can be pressed
      check();
    }
    await venc.flush(); await aenc.flush(); check();
    mux.finalize(); on(1);
    return new Blob([mux.target.buffer], { type: 'video/mp4' });
  } finally { for (const e of [venc, aenc]) try { if (e.state !== 'closed') e.close(); } catch {} }
}

async function record(canvas, g, s, pcm, on, signal) {
  const type = recordType(); if (!type) throw new Error('This browser can’t make the video.');
  const ac = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: STORY.rate });
  try {
    await ac.resume();
    const src = ac.createBufferSource(), out = ac.createMediaStreamDestination(); src.buffer = pcm; src.connect(out);
    storyDraw(g, s, 0);
    const stream = canvas.captureStream(STORY.fps); stream.addTrack(out.stream.getAudioTracks()[0]);
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 5e6, audioBitsPerSecond: 192000 }), parts = [];
    rec.ondataavailable = e => e.data.size && parts.push(e.data);
    const done = new Promise((ok, no) => { rec.onstop = ok; rec.onerror = e => no(e.error || new Error('The recording failed.')); });
    rec.start(); const t0 = ac.currentTime + .05; src.start(t0);
    await new Promise((ok, no) => {
      const tick = () => {
        if (signal?.aborted) return no(stopped());
        const at = Math.min(1, Math.max(0, (ac.currentTime - t0) / s.len));
        storyDraw(g, s, at); on(at);
        at >= 1 ? ok() : requestAnimationFrame(tick);
      };
      tick();
    }).finally(() => { try { src.stop(); } catch {} if (rec.state !== 'inactive') rec.stop(); });
    await done;
    return new Blob(parts, { type: 'video/mp4' });
  } finally { ac.close().catch(() => {}); }
}
