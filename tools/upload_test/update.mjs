// Tests tools/update/update.mjs (B2) the way the workflow runs it, on this computer, with no network: Mycel as a
// repository with an older and the current version, and a site's repository as the Deploy button makes it (one
// commit, its own wrangler.jsonc and package name, files of its own). Each run starts from a fresh clone of the site,
// like the workflow. Run: node tools/upload_test/update.mjs
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { root } from './site.mjs';

let count = 0, bad = 0;
const check = (ok, name, note = '') => { count++; if (!ok) bad++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${note ? `  (${note})` : ''}`); return !!ok; };
const git = (dir, ...a) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...a], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const tmp = mkdtempSync(join(tmpdir(), 'mycel-update-'));
const read = (...p) => readFileSync(join(...p), 'utf8');
const json = (...p) => JSON.parse(read(...p));
const put = (p, s) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, s); };
const NEW = json(root, 'updates.json').versions[0].version, OLD = '2026-12-01.1';

/* Mycel: the framework's files as they are in this folder, first as an older version (with a file that later goes),
   then as now, with a config step on the way */
const mycel = join(tmp, 'mycel');
mkdirSync(mycel); git(mycel, 'init', '-q');
const files = git(root, 'ls-files', '-co', '--exclude-standard').split('\n').filter(f => f && existsSync(join(root, f)) && !f.startsWith('node_modules'));
for (const f of files) { mkdirSync(dirname(join(mycel, f)), { recursive: true }); copyFileSync(join(root, f), join(mycel, f)); }
const now = read(mycel, 'updates.json');
put(join(mycel, 'updates.json'), JSON.stringify({ versions: [{ version: OLD, date: '2026-12-01', lines: ['An older version.'] }] }, null, 2));
put(join(mycel, 'old-only.txt'), 'a file Mycel had once\n');
git(mycel, 'add', '-A'); git(mycel, 'commit', '-q', '-m', 'old');
const oldTree = join(tmp, 'old-tree'); git(tmp, 'clone', '-q', mycel, oldTree);
put(join(mycel, 'updates.json'), now);
rmSync(join(mycel, 'old-only.txt'));
put(join(mycel, 'tools/update/steps/2026-12-05.1.mjs'), "import { readFileSync, writeFileSync } from 'node:fs';\nexport default ({ site }) => { const p = site + '/wrangler.jsonc'; const s = readFileSync(p, 'utf8'); if (!s.includes('step-ran')) writeFileSync(p, s + '// step-ran\\n'); };\n");
git(mycel, 'add', '-A'); git(mycel, 'commit', '-q', '-m', 'new'); git(mycel, 'branch', '-q', 'stable');
/* a file that only ever was on another branch of Mycel: the update must not delete a site's file of that name */
git(mycel, 'switch', '-q', '-c', 'experiment'); put(join(mycel, 'ROADMAP.md'), 'an experiment\n'); git(mycel, 'add', '-A'); git(mycel, 'commit', '-q', '-m', 'experiment'); git(mycel, 'switch', '-q', 'stable');

/* the site, as the button makes it from the older version */
function siteFrom(name, { numbered = true } = {}) {
  const work = join(tmp, name + '-make'), bare = join(tmp, name + '.git');
  git(tmp, 'clone', '-q', oldTree, work); rmSync(join(work, '.git'), { recursive: true, force: true }); git(work, 'init', '-q');
  put(join(work, 'wrangler.jsonc'), read(work, 'wrangler.jsonc').replace('00000000-0000-0000-0000-000000000000', '1234abcd-real-database-id'));
  const pk = json(work, 'package.json'); pk.name = 'my-music-site'; pk.scripts.deploy = 'wrangler deploy --old'; put(join(work, 'package.json'), JSON.stringify(pk, null, 2) + '\n');
  put(join(work, 'sites/mine/notes.txt'), 'the artist’s own file\n');
  put(join(work, 'ROADMAP.md'), 'the artist’s own roadmap\n');
  put(join(work, '.github/workflows/mycel-update.yml'), read(root, 'tools/update/mycel-update.yml'));
  if (!numbered) rmSync(join(work, 'updates.json'));
  git(work, 'add', '-A'); git(work, 'commit', '-q', '-m', 'source repo import');
  git(tmp, 'clone', '-q', '--bare', work, bare);
  return bare;
}
/* one run of the workflow: a fresh clone of the site, then update.mjs of the fetched Mycel */
function run(bare, what, mycelDir = mycel) {
  const site = mkdtempSync(join(tmp, 'run-'));
  git(tmp, 'clone', '-q', bare, site);
  const r = spawnSync(process.execPath, [join(mycelDir, 'tools/update/update.mjs'), '--site', site, '--mycel', mycelDir, '--what', what],
    { encoding: 'utf8', env: { ...process.env, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'commit.gpgsign', GIT_CONFIG_VALUE_0: 'false' } });
  const view = mkdtempSync(join(tmp, 'view-')); git(tmp, 'clone', '-q', bare, view);
  return { code: r.status, text: r.stdout + r.stderr, view, head: git(view, 'log', '-1', '--format=%s') };
}

console.log('a site made by the button from an older version');
const bare = siteFrom('site');
let r = run(bare, 'daily');
check(r.code === 0 && r.head === `Mycel update ${NEW}`, 'the daily run updates it and pushes one commit', r.head);
check(json(r.view, 'updates.json').versions[0].version === NEW, `the site now says ${NEW}`);
const wr = read(r.view, 'wrangler.jsonc');
check(wr.includes('1234abcd-real-database-id') && wr.includes('step-ran'), 'wrangler.jsonc is the site’s own (its database id), changed only by the version’s step');
const pk = json(r.view, 'package.json'), pkNew = json(mycel, 'package.json');
check(pk.name === 'my-music-site' && pk.scripts.deploy === pkNew.scripts.deploy && JSON.stringify(pk.devDependencies) === JSON.stringify(pkNew.devDependencies), 'package.json is the new one, with the site’s own name');
check(!existsSync(join(r.view, 'old-only.txt')), 'a file Mycel no longer has is deleted');
check(read(r.view, 'sites/mine/notes.txt') === 'the artist’s own file\n' && existsSync(join(r.view, 'ROADMAP.md')) && read(r.view, 'ROADMAP.md') === 'the artist’s own roadmap\n', 'files of the site’s own stay, also one that Mycel had only on another branch');
check(read(r.view, '.github/workflows/mycel-update.yml') === read(root, 'tools/update/mycel-update.yml'), 'the workflow folder is untouched');
const differ = git(mycel, 'ls-files').split('\n').filter(f => !['wrangler.jsonc', 'package.json'].includes(f) && (!existsSync(join(r.view, f)) || !readFileSync(join(r.view, f)).equals(readFileSync(join(mycel, f)))));
check(!differ.length, 'every other file is exactly Mycel’s', differ.slice(0, 3).join(', '));
check(r.text.includes(`now on **${NEW}**`) && r.text.includes('Cloudflare puts it live'), 'the run’s page says what happened', r.text.split('\n')[1]);
const notes = json(root, 'updates.json').versions[0].lines;
check(notes.every(l => r.text.includes('- ' + l)) && /\d+ files changed, \d+ new, \d+ removed/.test(r.text), 'and lists what the version brings and how many files changed');
check(git(r.view, 'log', '-1', '--format=%an') === 'Mycel update', 'the commit is by “Mycel update”');

r = run(bare, 'daily');
const quiet = git(bare, 'rev-parse', 'HEAD');
check(r.code === 0 && r.head === `Mycel update ${NEW}` && r.text.includes('Nothing to do') && quiet === git(bare, 'rev-parse', 'HEAD'), 'the next day: nothing to do, no commit');
check(git(r.view, 'log', '-1', '--format=%B').includes(`Mycel commit ${git(mycel, 'rev-parse', 'HEAD')}.`), 'the update’s message says which Mycel commit it brought');

console.log('\npause, undo, resume');
r = run(bare, 'pause updates');
check(r.code === 0 && r.head === 'Mycel updates paused' && json(r.view, 'mycel-update.json').paused, 'pause writes it into mycel-update.json');
r = run(bare, 'daily');
check(r.code === 0 && r.head === 'Mycel updates paused' && r.text.includes('paused'), 'a paused site is left alone by the daily run');
r = run(bare, 'undo the last update');
check(r.code === 0 && r.head.startsWith(`Undo Mycel update ${NEW}`) && r.text.includes('resume updates'), 'undo makes one commit that reverts the update, and says how to resume', r.head);
check(json(r.view, 'updates.json').versions[0].version === OLD && existsSync(join(r.view, 'old-only.txt')) && json(r.view, 'package.json').scripts.deploy === 'wrangler deploy --old', 'the files are as before the update');
check(json(r.view, 'mycel-update.json').paused && read(r.view, 'sites/mine/notes.txt').length > 0, 'updates stay paused; the site’s own files stay');
r = run(bare, 'undo the last update');
check(r.code === 0 && r.text.includes('already undone') && r.head.startsWith('Undo'), 'a second undo changes nothing');
r = run(bare, 'resume updates');
check(r.code === 0 && r.head === `Mycel update ${NEW}` && !json(r.view, 'mycel-update.json').paused && json(r.view, 'updates.json').versions[0].version === NEW, 'resume turns updates on and brings the newest version at once');

console.log('\nthe same version, newer files (a site that follows main between two moves of stable)');
const quiet2 = git(bare, 'rev-parse', 'HEAD');
put(join(mycel, 'public/static/newer.txt'), 'a newer file\n');
put(join(mycel, 'README.md'), read(mycel, 'README.md') + '\nA newer line.\n');
git(mycel, 'add', '-A'); git(mycel, 'commit', '-q', '-m', 'newer, same version');
r = run(bare, 'daily');
check(r.code === 0 && r.head === `Mycel update ${NEW}` && git(bare, 'rev-parse', 'HEAD') !== quiet2 && read(r.view, 'public/static/newer.txt') === 'a newer file\n' && read(r.view, 'README.md').endsWith('A newer line.\n'), 'the daily run brings them in one commit', r.text.split('\n')[1]);
check(r.text.includes(`newest files of **${NEW}**`) && /2 files changed, 1 new, 0 removed/.test(r.text) && read(r.view, 'sites/mine/notes.txt') === 'the artist’s own file\n', 'and says so, with the counts; the site’s own files stay');
const once = git(bare, 'rev-parse', 'HEAD');
r = run(bare, 'daily');
check(r.code === 0 && r.text.includes('Nothing to do') && git(bare, 'rev-parse', 'HEAD') === once, 'the day after: nothing to do');
r = run(bare, 'undo the last update');
check(r.code === 0 && r.head.startsWith(`Undo Mycel update ${NEW}`) && !existsSync(join(r.view, 'public/static/newer.txt')) && json(r.view, 'updates.json').versions[0].version === NEW, 'undo takes back only the newer files');
r = run(bare, 'resume updates');
check(r.code === 0 && r.head === `Mycel update ${NEW}` && existsSync(join(r.view, 'public/static/newer.txt')) && !json(r.view, 'mycel-update.json').paused, 'resume brings them again');

console.log('\na site from before numbered versions, and things that go wrong');
const bare2 = siteFrom('old', { numbered: false });
r = run(bare2, 'update now');
check(r.code === 0 && r.head === `Mycel update ${NEW}` && r.text.includes('before numbered versions'), 'a site without updates.json is updated too', r.head);
const before = git(bare2, 'rev-parse', 'HEAD');
const broken = join(tmp, 'broken'); git(tmp, 'clone', '-q', mycel, broken); rmSync(join(broken, 'updates.json'));
r = run(bare2, 'update now', broken);
check(r.code === 1 && r.text.includes('did not go through') && r.text.includes('no updates.json') && git(bare2, 'rev-parse', 'HEAD') === before, 'a broken Mycel version: the run fails, says why, and the site is not touched');
r = run(bare2, 'make coffee');
check(r.code === 1 && git(bare2, 'rev-parse', 'HEAD') === before, 'an unknown choice changes nothing');
const ahead = join(tmp, 'ahead'); git(tmp, 'clone', '-q', '-b', 'stable', mycel, ahead); git(ahead, 'reset', '-q', '--hard', 'HEAD~2');
r = run(bare2, 'update now', ahead);
check(r.code === 0 && r.text.includes('newer than') && git(bare2, 'rev-parse', 'HEAD') === before, 'a channel behind the site never takes it back');
const behind = join(tmp, 'behind'); git(tmp, 'clone', '-q', '-b', 'stable', mycel, behind); git(behind, 'reset', '-q', '--hard', 'HEAD~1');
r = run(bare2, 'update now', behind);
check(r.code === 0 && r.text.includes('newer files of') && git(bare2, 'rev-parse', 'HEAD') === before, 'nor one with the same version and older files (a site moving from main to stable)', r.text.split('\n')[1]);

rmSync(tmp, { recursive: true, force: true });
console.log(`\n${count - bad} of ${count} checks passed`);
process.exit(bad ? 1 : 0);
