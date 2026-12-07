/* Makes the short test files: generated sound only. */
import { writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const run = (...args) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...args]); if (r.status) throw new Error(String(r.stderr)); };

/* a moving tone with noise and changing loudness, so the waveform has a shape */
export function tone(path, seconds, rate, codec, ...more) {
  run('-f', 'lavfi', '-i', `aevalsrc=(0.25+0.2*sin(0.9*t))*sin(2*PI*(110+30*sin(0.3*t))*t)+0.1*sin(2*PI*1760*t)|(0.3+0.2*cos(0.7*t))*sin(2*PI*(112+30*sin(0.2*t))*t):s=${rate}:d=${seconds}`,
    '-f', 'lavfi', '-i', `anoisesrc=color=pink:amplitude=0.15:sample_rate=${rate}:duration=${seconds}:seed=7`,
    '-filter_complex', '[1:a]pan=stereo|c0=c0|c1=c0[n];[0:a][n]amix=inputs=2:normalize=0[a]', '-map', '[a]', '-c:a', codec, ...more, path);
  return path;
}

export function wav(path, bits, rate, channels, samples) {
  const w = bits / 8, b = Buffer.alloc(44 + samples.length * w);
  b.write('RIFF', 0); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(channels, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * channels * w, 28);
  b.writeUInt16LE(channels * w, 32); b.writeUInt16LE(bits, 34); b.write('data', 36); b.writeUInt32LE(samples.length * w, 40);
  samples.forEach((x, i) => b.writeIntLE(x, 44 + i * w, w));
  writeFileSync(path, b);
  return path;
}

/* worst-case samples for the FLAC library: every 16-bit value, long runs of 0 and -1, the extremes */
function edge(path, bits) {
  let seed = 1;
  const rnd = n => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  const top = 2 ** (bits - 1), v = [];
  for (let i = -32768; i < 32768; i++) v.push(bits === 16 ? i : i * 256 + (i & 255));
  const special = [0, 0, -1, -1, 1, 255, 256, -255, -256, -257, 0xff00 >> 1, top - 1, -top, 0x0100, 0x7f00, -0x7f00];
  for (let i = 0; i < 300000; i++) { const s = special[rnd(special.length)]; for (let k = rnd(4); k >= 0; k--) v.push(s); }
  if (v.length & 1) v.push(0);
  return wav(path, bits, 48000, 2, v);
}

const wave = (n, top) => Array.from({ length: n }, (_, i) => Math.round(top * Math.sin(i / 70) * Math.sin(i / 9000)));

export function makeFiles(dir) {
  const p = n => join(dir, n), out = [
    tone(p('s16.wav'), 10, 44100, 'pcm_s16le'), tone(p('s24.wav'), 10, 48000, 'pcm_s24le'), tone(p('s32.wav'), 10, 48000, 'pcm_s32le'), tone(p('f32.wav'), 10, 48000, 'pcm_f32le'),
    tone(p('s16.aiff'), 10, 44100, 'pcm_s16be'), tone(p('s24.aiff'), 10, 48000, 'pcm_s24be'), tone(p('sowt.aifc'), 10, 44100, 'pcm_s16le'),
    tone(p('hi88.wav'), 10, 88200, 'pcm_s24le'), tone(p('hi96.wav'), 10, 96000, 'pcm_s24le'), tone(p('mono.wav'), 10, 44100, 'pcm_s16le', '-ac', '1'),
    tone(p('rf64.wav'), 10, 44100, 'pcm_s24le', '-rf64', 'always'), edge(p('edge16.wav'), 16), edge(p('edge24.wav'), 24)];
  for (const n of [1, 6, 37]) out.push(wav(p(`odd44-${n}.wav`), 16, 44100, 2, wave(2 * (132300 + n), 12000)));
  for (const n of [1, 2, 3, 4, 5, 8, 9, 10, 11, 12]) out.push(wav(p(`odd48-${n}.wav`), 24, 48000, 1, wave(100000 + n, 3e6)));
  return out;
}
