/* A QR code for a short text (a link), drawn as SVG. One job: "Open it on your phone" after an upload.
   Byte mode, error correction level L, versions 1 to 9 (up to 230 bytes), which is plenty for a private link.
   No library: the rules are ISO/IEC 18004's, written out. Check a change with tools/upload_test/qr.mjs, which has
   a phone's reader (macOS's own) read the picture back. */

/* per version: data bytes in one block, error correction bytes per block, number of blocks; the middles of the alignment marks */
const VER = [null, [19, 7, 1], [34, 10, 1], [55, 15, 1], [80, 20, 1], [108, 26, 1], [68, 18, 2], [78, 20, 2], [97, 24, 2], [116, 30, 2]];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46]];

/* arithmetic in GF(256), the field the error correction is worked in */
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const mul = (a, b) => a && b ? EXP[LOG[a] + LOG[b]] : 0;

/* the error correction bytes for one block of data */
function correction(data, n) {
  let gen = [1];
  for (let i = 0; i < n; i++) { const next = new Array(gen.length + 1).fill(0); for (let j = 0; j < gen.length; j++) { next[j] ^= gen[j]; next[j + 1] ^= mul(gen[j], EXP[i]); } gen = next; }
  const rem = new Array(n).fill(0);
  for (const d of data) { const f = d ^ rem.shift(); rem.push(0); for (let j = 0; j < n; j++) rem[j] ^= mul(gen[j + 1], f); }
  return rem;
}

/* the 15 bits that say level L and the mask, and the 18 bits that say the version (7 and up) */
function formatBits(mask) { const d = (1 << 3) | mask; let r = d << 10; for (let i = 14; i >= 10; i--) if (r >> i & 1) r ^= 0x537 << (i - 10); return ((d << 10) | r) ^ 0x5412; }
function versionBits(v) { let r = v << 12; for (let i = 17; i >= 12; i--) if (r >> i & 1) r ^= 0x1f25 << (i - 12); return (v << 12) | r; }

const MASKS = [(r, c) => (r + c) % 2 === 0, (r, c) => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
  (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2 === 0, (r, c) => (r * c) % 2 + (r * c) % 3 === 0, (r, c) => ((r * c) % 2 + (r * c) % 3) % 2 === 0, (r, c) => ((r + c) % 2 + (r * c) % 3) % 2 === 0];

/* how hard a finished picture is to read, by the standard's four rules; the mask with the lowest number is used */
function penalty(m, n) {
  let p = 0, dark = 0;
  for (let a = 0; a < n; a++) for (const line of [i => m[a][i], i => m[i][a]]) {
    let run = 1;
    for (let i = 1; i <= n; i++) { if (i < n && line(i) === line(i - 1)) run++; else { if (run >= 5) p += run - 2; run = 1; } }
    for (let i = 0; i + 10 < n; i++) { const s = Array.from({ length: 11 }, (_, k) => line(i + k) ? 1 : 0).join(''); if (s === '10111010000' || s === '00001011101') p += 40; }
  }
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { if (m[r][c]) dark++; if (r + 1 < n && c + 1 < n && m[r][c] === m[r][c + 1] && m[r][c] === m[r + 1][c] && m[r][c] === m[r + 1][c + 1]) p += 3; }
  return p + Math.floor(Math.abs(dark * 20 / (n * n) - 10)) * 10;
}

/* text → rows of true (dark) and false, or null when the text is too long */
export function qrMatrix(text, onlyMask = -1) {   // onlyMask: for the check, to compare with another encoder's picture
  const bytes = [...new TextEncoder().encode(String(text))];
  const v = VER.findIndex(x => x && x[0] * x[2] - 2 >= bytes.length);
  if (v < 1) return null;
  const [perBlock, ecLen, blocks] = VER[v], total = perBlock * blocks, n = 17 + 4 * v;

  /* the data: mode, length, the bytes, an end mark, then filler */
  const bits = [], put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push(val >> i & 1); };
  put(4, 4); put(bytes.length, 8); for (const b of bytes) put(b, 8);
  put(0, Math.min(4, total * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let i = 0; data.length < total; i++) data.push(i % 2 ? 0x11 : 0xec);
  const parts = Array.from({ length: blocks }, (_, b) => data.slice(b * perBlock, (b + 1) * perBlock)), ecs = parts.map(d => correction(d, ecLen));
  const stream = [];
  for (let i = 0; i < perBlock; i++) for (const d of parts) stream.push(d[i]);
  for (let i = 0; i < ecLen; i++) for (const e of ecs) stream.push(e[i]);

  /* the fixed parts: three corner marks, timing lines, alignment marks, room for format and version */
  const m = Array.from({ length: n }, () => new Array(n).fill(false)), fixed = Array.from({ length: n }, () => new Array(n).fill(false));
  const set = (r, c, on) => { if (r >= 0 && r < n && c >= 0 && c < n) { m[r][c] = on; fixed[r][c] = true; } };
  for (const [R, C] of [[0, 0], [0, n - 7], [n - 7, 0]]) for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++)
    set(R + r, C + c, r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4)));
  /* alignment marks first: only the three that would lie on a corner mark are left out; the ones on a timing line stay */
  for (const R of ALIGN[v]) for (const C of ALIGN[v]) { if (fixed[R][C]) continue; for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) set(R + r, C + c, Math.max(Math.abs(r), Math.abs(c)) !== 1); }
  for (let i = 8; i < n - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (let i = 0; i < 9; i++) { if (!fixed[8][i]) set(8, i, false); if (!fixed[i][8]) set(i, 8, false); }
  for (let i = 0; i < 8; i++) { set(8, n - 1 - i, false); set(n - 1 - i, 8, false); }
  set(n - 8, 8, true);
  if (v >= 7) { const vb = versionBits(v); for (let i = 0; i < 18; i++) { const on = !!(vb >> i & 1), a = Math.floor(i / 3), b = n - 11 + i % 3; set(a, b, on); set(b, a, on); } }

  /* the data, in the standard's zigzag from the bottom right */
  let k = 0;
  for (let c = n - 1, up = true; c > 0; c -= 2, up = !up) { if (c === 6) c--;
    for (let i = 0; i < n; i++) { const r = up ? n - 1 - i : i; for (const cc of [c, c - 1]) if (!fixed[r][cc]) { m[r][cc] = k < stream.length * 8 && !!(stream[k >> 3] >> (7 - (k & 7)) & 1); k++; } } }

  /* every mask is tried; the one that reads best stays */
  let best = null;
  for (let mask = 0; mask < 8; mask++) { if (onlyMask >= 0 && mask !== onlyMask) continue;
    const t = m.map((row, r) => row.map((on, c) => fixed[r][c] ? on : on !== MASKS[mask](r, c))), f = formatBits(mask);
    for (let i = 0; i < 15; i++) { const on = !!(f >> (14 - i) & 1);
      if (i < 6) t[8][i] = on; else if (i === 6) t[8][7] = on; else if (i === 7) t[8][8] = on; else if (i === 8) t[7][8] = on; else t[14 - i][8] = on;
      if (i < 7) t[n - 1 - i][8] = on; else t[8][n - 15 + i] = on; }
    const p = penalty(t, n);
    if (!best || p < best.p) best = { p, t };
  }
  return best.t;
}

/* the picture: dark squares as one path on a light ground with the quiet edge a reader needs, in fixed black and white
   (a code in the theme's colours may not scan). null when the text is too long. */
export function qrSvg(text, label = 'QR code') {
  const m = qrMatrix(text); if (!m) return null;
  const n = m.length, q = 4; let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (m[r][c]) d += `M${c + q} ${r + q}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 2 * q} ${n + 2 * q}" role="img" aria-label="${String(label).replace(/[&<>"]/g, '')}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
