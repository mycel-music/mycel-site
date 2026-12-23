/* The code mark: one hash of everything a site's build ships, kept in code-mark.json. The Worker puts it in the name of
   every kept public answer (PUB_CODE in worker/index.js), so after an update no visitor gets an answer older code made,
   also on a site that Cloudflare builds with a plain `wrangler deploy` (no build stamp there). The hash does not
   depend on line endings or on the order files are listed in.
   node tools/codemark.mjs           write the mark for the code as it is now (after any change to the paths below)
   node tools/codemark.mjs --check   say whether the mark is current and covers everything that ships; 1 if not */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname, normalize, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const MARK_FILE = 'code-mark.json';
/* what the mark covers: the Worker and what it imports, the page's template, every file served from public/, the
   demo content and the version */
export const COVERS = ['worker/', 'templates/', 'public/', 'seed.json', 'updates.json'];
const covered = f => COVERS.some(c => c.endsWith('/') ? f.startsWith(c) : f === c);

/* the files under the covered paths: those git knows and new ones not ignored, read as they are on disk */
export function filesOf(dir = root) {
  const out = execFileSync('git', ['ls-files', '-z', '-co', '--exclude-standard', '--', ...COVERS], { cwd: dir, encoding: 'utf8' });
  return [...new Set(out.split('\0').filter(Boolean))].filter(f => existsSync(join(dir, f)));
}

/* sha-256 over path and content of each file, sorted by path, with CRLF read as LF; the first 16 hex digits */
export function markOf(files, read) {
  const h = createHash('sha256');
  for (const f of [...files].map(f => f.split('\\').join('/')).sort()) {
    const b = read(f), lf = Buffer.from(b.toString('latin1').replace(/\r\n/g, '\n'), 'latin1');
    h.update(f + '\0' + lf.length + '\0'); h.update(lf);
  }
  return h.digest('hex').slice(0, 16);
}
export const current = (dir = root) => markOf(filesOf(dir), f => readFileSync(join(dir, f)));

/* JSON with comments, as wrangler reads it: line comments (two slashes) and block comments (slash-star to star-slash) outside strings, and a comma
   before a closing bracket. Strings are copied as they are, so an address with // in it stays whole. */
export function jsonc(t) {
  /* each pass walks the text, copies strings whole and lets `other` decide about everything else, one character at a time */
  const pass = (s, other) => { let out = '', i = 0;
    while (i < s.length) {
      if (s[i] === '"') { let j = i + 1; while (j < s.length && s[j] !== '"') j += s[j] === '\\' ? 2 : 1; out += s.slice(i, j + 1); i = j + 1; }
      else { const [add, next] = other(s, i); out += add; i = next; } }
    return out; };
  const bare = pass(t, (s, i) => s[i] === '/' && s[i + 1] === '/' ? ['', (s.indexOf('\n', i) + 1 || s.length + 1) - 1]
    : s[i] === '/' && s[i + 1] === '*' ? [' ', s.indexOf('*/', i + 2) < 0 ? s.length : s.indexOf('*/', i + 2) + 2] : [s[i], i + 1]);
  return JSON.parse(pass(bare, (s, i) => [s[i] === ',' && /^\s*[}\]]/.test(s.slice(i + 1)) ? '' : s[i], i + 1]));
}
/* a site's config, or one plain line on why it cannot be read */
function config(dir, cfg) {
  try { return jsonc(readFileSync(join(dir, cfg), 'utf8')); }
  catch (e) { throw new Error(`${cfg} could not be read (${String(e.message || e).split('\n')[0]}), so what the site ships is not known.`); }
}
/* what a build ships, by the site's own config (and the test site's): the assets folder, and the Worker's entry with
   every file it imports, followed from file to file. Anything here outside COVERS is a hole in the mark. */
export function shipped(dir = root) {
  const paths = new Set(), seen = new Set();
  for (const cfg of ['wrangler.jsonc', 'wrangler.example.jsonc']) {
    if (!existsSync(join(dir, cfg))) continue;
    const c = config(dir, cfg);
    if (c.assets?.directory) paths.add(normalize(c.assets.directory).replace(/\/?$/, '/'));
    if (c.main) follow(normalize(c.main));
  }
  function follow(f) {
    if (seen.has(f) || !existsSync(join(dir, f))) return;
    seen.add(f); paths.add(f);
    if (!/\.m?js$/.test(f)) return;
    for (const m of readFileSync(join(dir, f), 'utf8').matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g))
      follow(relative(dir, join(dir, dirname(f), m[1])));
  }
  paths.delete(MARK_FILE);
  return [...paths].sort();
}
export const holes = (dir = root) => shipped(dir).filter(p => !covered(p) && !COVERS.includes(p));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let gaps;
  try { gaps = holes(); } catch (e) { console.log(String(e.message || e)); process.exit(1); }
  const now = current();
  let kept = null;
  try { kept = JSON.parse(readFileSync(join(root, MARK_FILE), 'utf8')).mark; } catch {}
  if (gaps.length) { console.log(`The mark leaves out what ships to visitors: ${gaps.join(', ')}. Add it to COVERS in tools/codemark.mjs.`); process.exit(1); }
  if (process.argv[2] === '--check') {
    if (kept === now) { console.log(`The code mark is current (${now}).`); process.exit(0); }
    console.log(`The code changed since the mark (${kept} kept, ${now} now): run node tools/codemark.mjs and commit ${MARK_FILE}.`);
    process.exit(1);
  }
  writeFileSync(join(root, MARK_FILE), JSON.stringify({ about: 'A hash of what a build ships (tools/codemark.mjs). Kept public answers carry it, so an update never meets copies older code made. Written with node tools/codemark.mjs; its --check fails when it is out of date.', mark: now }, null, 2) + '\n');
  console.log(kept === now ? `The code mark is current (${now}).` : `The code mark is now ${now} (was ${kept}).`);
}
