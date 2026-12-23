/* The code mark (tools/codemark.mjs): current for the code as it is, covering everything a build ships, and the same
   whatever the line endings or the order of the files. No browser, no site; a second or two.
   node tools/upload_test/mark.mjs */
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { current, markOf, holes, shipped, root, MARK_FILE } from '../codemark.mjs';

let n = 0, bad = 0;
const check = (ok, what, more = '') => { n++; if (!ok) bad++; console.log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : more); };

const kept = JSON.parse(readFileSync(join(root, MARK_FILE), 'utf8')).mark, now = current();
check(kept === now, `${MARK_FILE} is current`, `${kept} kept, ${now} now: run node tools/codemark.mjs and commit ${MARK_FILE}`);
check(holes().length === 0, 'the mark covers everything a build ships', holes().join(', '));
check(shipped().includes('worker/index.js') && shipped().includes('public/'), 'what ships is read from the config: the Worker and public/', shipped().join(', '));

const files = { 'worker/a.js': 'one\ntwo\n', 'public/b.css': 'x {}\n' };
const read = (set, crlf) => f => Buffer.from(crlf ? set[f].replace(/\n/g, '\r\n') : set[f]);
const m = markOf(Object.keys(files), read(files));
check(markOf(Object.keys(files).reverse(), read(files)) === m, 'the order of the files does not change the mark');
check(markOf(Object.keys(files), read(files, true)) === m, 'CRLF line endings do not change the mark');
check(markOf(Object.keys(files), read({ ...files, 'worker/a.js': 'one\ntwo!\n' })) !== m, 'a changed file changes the mark');
check(markOf([...Object.keys(files), 'public/c.txt'], read({ ...files, 'public/c.txt': '' })) !== m, 'a new file changes the mark, even an empty one');
check(markOf(['worker/b.js', 'public/b.css'], read({ 'worker/b.js': files['worker/a.js'], 'public/b.css': files['public/b.css'] })) !== m, 'a renamed file changes the mark');

/* a site whose Worker lives elsewhere and imports a file outside the covered paths: the check names both */
const dir = mkdtempSync(join(tmpdir(), 'mycel-mark-'));
try {
  mkdirSync(join(dir, 'src')); mkdirSync(join(dir, 'lib')); mkdirSync(join(dir, 'public'));
  writeFileSync(join(dir, 'wrangler.jsonc'), '// a site\n{ "main": "src/x.js", "assets": { "directory": "./public" } }\n');
  writeFileSync(join(dir, 'src/x.js'), "import y from '../lib/y.js';\nimport M from '../code-mark.json';\n");
  writeFileSync(join(dir, 'lib/y.js'), 'export default 1;\n');
  const h = holes(dir);
  check(h.includes('src/x.js') && h.includes('lib/y.js') && !h.includes('public/') && !h.includes(MARK_FILE), 'a shipped path left out is named, not passed', h.join(', '));
} finally { rmSync(dir, { recursive: true, force: true }); }

console.log(`\n${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
