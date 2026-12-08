// `npm run deploy`: puts the site live with wrangler, and first tells the site a few facts about itself that only the
// build can see (B2). Cloudflare runs this on every push to the site's repository. The facts go into the Worker as
// MYCEL_STAMP (wrangler deploy --define), so Admin → Set-up → Updates can show whether updates are on, paused or
// undone, and build the links to the site's own page on GitHub. Nothing here may stop a deploy: if a fact cannot be
// read it is left out, and if the stamp cannot be made at all the site is deployed without it.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const git = (...args) => { try { return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };

function stamp() {
  const s = { built: new Date().toISOString() };
  // "owner/name" of the site's repository on GitHub, from the address the build cloned. Only those two parts are kept:
  // the address may carry a login, which must never reach the site.
  const m = git('remote', 'get-url', 'origin').match(/github\.com[/:]([\w-]+)\/([\w.-]+?)(?:\.git)?\/?$/);
  if (m) s.repo = `${m[1]}/${m[2]}`;
  s.branch = process.env.WORKERS_CI_BRANCH || git('rev-parse', '--abbrev-ref', 'HEAD') || 'main';
  if (!/^[\w.\/-]+$/.test(s.branch)) delete s.branch;
  s.workflow = existsSync('.github/workflows/mycel-update.yml');   // updates are turned on
  try {
    const c = JSON.parse(readFileSync('mycel-update.json', 'utf8'));
    for (const k of ['source', 'channel', 'paused']) if (typeof c[k] === 'string' && c[k].length < 100) s[k] = c[k];
  } catch {}
  // the newest commit made by the updates, and when: "Mycel update <version>", "Undo Mycel update <version> (…)",
  // "Mycel updates paused" or "resumed". The clone may be shallow; then only what it holds is seen.
  const last = git('log', '-1', '--format=%cI%x09%s', '--grep=^Mycel update', '--grep=^Undo Mycel update', '--grep=^Mycel updates');
  if (last) { const [at, subject] = last.split('\t'); s.last = { at, subject: subject.slice(0, 200) }; }
  return s;
}

if (process.argv[2] === '--stamp-only') { console.log(JSON.stringify(stamp())); process.exit(0); }   // for tools/upload_test/updates.mjs
let args = ['wrangler', 'deploy', ...process.argv.slice(2)];
try { args.push('--define', `MYCEL_STAMP:${JSON.stringify(stamp())}`); }
catch (e) { console.log(`Mycel: deploying without the stamp (${e.message}).`); }
const r = spawnSync('npx', args, { stdio: 'inherit', shell: process.platform === 'win32' });
process.exit(r.status ?? 1);
