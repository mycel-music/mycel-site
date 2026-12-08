// Brings a site's own repository up to the version of Mycel next to it (B2). The workflow in the site's repository
// (tools/update/mycel-update.yml, added once by the artist) clones the site and Mycel's channel, then runs this file of
// the *new* version, so the work can change with each version while the workflow itself never has to.
//
//   node update.mjs --site <the site's clone> --mycel <Mycel's clone, full history, any blobs> --what <what>
//   what: daily · update now · pause updates · resume updates · undo the last update
//
// What it writes into the site: every file of the new version, except the site's own ones (OWN below). A file that
// Mycel once had on this channel and no longer has is deleted, if the site still has it; files Mycel never had there
// (on another branch, say) are never touched.
// package.json is taken whole except its "name", which the Deploy button set. Settings of the updates (paused,
// channel) are in mycel-update.json, a file Mycel itself never has. A config change a version needs is a step in
// tools/update/steps/<version>.mjs, run once on the way past that version; steps must be safe to run twice.
// Prints Markdown for the run's page; exits with an error, and changes nothing, when something is wrong.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync, statSync, chmodSync, rmSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const arg = k => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : undefined; };
const SITE = resolve(arg('site') || '.'), MYCEL = resolve(arg('mycel') || '.'), WHAT = (arg('what') || 'daily').trim();
const OWN = f => f === 'wrangler.jsonc' || f === 'mycel-update.json' || f === '.dev.vars' || f.startsWith('.github/');
const WHO = ['-c', 'user.name=Mycel update', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com'];
const git = (dir, ...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const out = [];
const say = (...lines) => out.push(...lines);
const done = code => { console.log(out.join('\n')); process.exit(code); };
const readJson = p => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };
const versionOf = dir => readJson(join(dir, 'updates.json'))?.versions?.[0] || null;
const cfgPath = join(SITE, 'mycel-update.json');
const cfg = readJson(cfgPath) || {};
const saveCfg = () => writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n');
const today = () => new Date().toISOString().slice(0, 10);
const commit = (msg, body = '') => { git(SITE, 'add', '-A'); git(SITE, ...WHO, 'commit', '-q', '-m', msg, ...(body ? ['-m', body] : [])); };
const push = () => git(SITE, 'push', '-q', 'origin', 'HEAD');

say('## Mycel updates');
try {
  if (WHAT === 'pause updates') {
    if (cfg.paused) { say(`Updates were already paused (since ${cfg.paused}). Nothing changed.`); done(0); }
    cfg.paused = today(); saveCfg(); commit('Mycel updates paused'); push();
    say('Updates are **paused**. Your site stays as it is until you choose “resume updates”.'); done(0);
  }
  if (WHAT === 'undo the last update') undo();
  if (WHAT === 'resume updates') {
    if (cfg.paused) { delete cfg.paused; saveCfg(); commit('Mycel updates resumed'); push(); say('Updates are **on** again.'); }
    else say('Updates were already on.');
  }
  if (WHAT === 'daily' && cfg.paused) { say(`Updates are paused (since ${cfg.paused}). Nothing changed.`); done(0); }
  if (!['daily', 'update now', 'resume updates'].includes(WHAT)) { say(`Unknown choice “${WHAT}”. Nothing changed.`); done(1); }
  update();
} catch (e) {
  say('**The update did not go through.** Your site is as it was.', '', '```', String(e.stderr || e.message || e).trim().slice(0, 2000), '```');
  done(1);
}

function update() {
  const to = versionOf(MYCEL), from = versionOf(SITE);
  if (!to) throw new Error('The Mycel version fetched has no updates.json.');
  // The same version can still bring newer files: the number moves only when stable moves, and a site that follows
  // main or another branch gets that branch's newest files between moves. Files are compared below either way.
  const same = from && from.version === to.version, at = git(MYCEL, 'rev-parse', 'HEAD');
  if (same) {
    const had = broughtFrom();
    if (had === at) { say(`Your site runs the newest version, **${to.version}**. Nothing to do.`); done(0); }
    let ahead = false; if (had) try { git(MYCEL, 'merge-base', '--is-ancestor', had, 'HEAD'); } catch { ahead = true; }
    if (ahead) { say(`Your site has newer files of **${to.version}** than this channel. Nothing changed.`); done(0); }
  }
  if (from && from.version > to.version) { say(`Your site runs **${from.version}**, newer than **${to.version}** on this channel. Nothing changed.`); done(0); }

  const now = new Set(git(MYCEL, 'ls-files', '-z').split('\0').filter(Boolean));
  const ever = new Set(git(MYCEL, 'log', 'HEAD', '--format=', '--name-only', '-z').split(/[\0\n]/).filter(Boolean));
  let added = 0, gone = 0;
  for (const f of now) {
    if (OWN(f)) continue;
    const src = join(MYCEL, f), dst = join(SITE, f), had = existsSync(dst);
    if (f === 'package.json') {
      const mine = readJson(dst) || {}, next = JSON.parse(readFileSync(src, 'utf8'));
      if (mine.name) next.name = mine.name;
      writeFileSync(dst, JSON.stringify(next, null, 2) + '\n');
    } else {
      mkdirSync(dirname(dst), { recursive: true });
      copyFileSync(src, dst); chmodSync(dst, statSync(src).mode);
    }
    if (!had) added++;
  }
  for (const f of ever) if (!now.has(f) && !OWN(f) && existsSync(join(SITE, f))) { rmSync(join(SITE, f)); gone++; }
  runSteps(from?.version, to.version);
  const changed = git(SITE, 'status', '--porcelain').split('\n').filter(Boolean).length;
  if (!changed) { say(same ? `Your site runs the newest version, **${to.version}**. Nothing to do.` : `Nothing to change for **${to.version}**.`); done(0); }
  const lines = to.lines || [];
  if (same) {
    commit(`Mycel update ${to.version}`, `Newer files of ${to.version}, which the site already had.\n\nMycel commit ${at}.`);
    push();
    say(`Your site has the newest files of **${to.version}**, the version it already had. Cloudflare puts them live in about a minute.`,
      '', `${changed} files changed, ${added} new, ${gone} removed.`);
    done(0);
  }
  commit(`Mycel update ${to.version}`, [`From ${from?.version || 'a version from before numbered versions'} to ${to.version}.`, ...lines.map(l => '- ' + l), '', `Mycel commit ${at}.`].join('\n'));
  push();
  say(`Your site is now on **${to.version}** (it was on ${from?.version || 'a version from before numbered versions'}). Cloudflare puts it live in about a minute.`,
    '', ...lines.map(l => '- ' + l), '', `${changed} files changed, ${added} new, ${gone} removed.`);
  done(0);
}

/* config changes a version needs: tools/update/steps/<version>.mjs, for every version after the site's, up to the new one */
function runSteps(from, to) {
  const dir = join(MYCEL, 'tools/update/steps');
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir).filter(f => f.endsWith('.mjs')).sort()) {
    const v = f.slice(0, -4);
    if ((!from || v > from) && v <= to) execFileSync(process.execPath, ['-e', `import(${JSON.stringify(pathToFileURL(join(dir, f)).href)}).then(m => m.default({ site: ${JSON.stringify(SITE)} }))`], { stdio: 'inherit' });
  }
}

/* undo: revert the newest "Mycel update" commit that is not undone yet, and pause, so the next day does not bring it back */
function updates() { return git(SITE, 'log', '--format=%H %s').split('\n').map(l => l.split(' ')).filter(([, a, b]) => a === 'Mycel' && b === 'update'); }
function undone(sha) { return git(SITE, 'log', '--format=%B', `${sha}..HEAD`).includes(`(undoes ${sha.slice(0, 7)})`); }
/* the Mycel commit the newest update still in place brought (written into its message; older updates have none), or null */
function broughtFrom() {
  const last = updates().find(([sha]) => !undone(sha));
  return last ? (git(SITE, 'log', '-1', '--format=%B', last[0]).match(/^Mycel commit ([0-9a-f]{40})\.?$/m)?.[1] || null) : null;
}
function undo() {
  const last = updates()[0];
  if (!last) { say('There is no update to undo.'); done(0); }
  const [sha] = last, ver = last.slice(3).join(' ');
  if (undone(sha)) { say(`The update to ${ver} is already undone.`); done(0); }
  git(SITE, ...WHO, 'revert', '--no-commit', sha);
  cfg.paused = today(); saveCfg();
  commit(`Undo Mycel update ${ver} (undoes ${sha.slice(0, 7)})`, 'Updates are paused, so the next day does not bring it back.');
  push();
  say(`The update to **${ver}** is undone; Cloudflare puts the version before it live in about a minute.`,
    'Updates are **paused** now. When the problem is fixed, choose “resume updates”.',
    'What the update added to your database stays; the version before it still works with that.');
  done(0);
}
