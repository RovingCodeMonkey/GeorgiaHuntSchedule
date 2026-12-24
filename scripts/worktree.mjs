/**
 * A worktree for one task, for any tool or by hand (Claude Code's EnterWorktree makes its own, under .claude/worktrees/).
 *   npm run worktree -- fix/zone-popup [base]     .worktrees/zone-popup on a new branch fix/zone-popup from origin/main
 *                                                 (or from `base`, such as origin/feat/x for a stacked pull request), with
 *                                                 its own ports, the files .worktreeinclude names, and `npm ci` run
 *   npm run worktree -- --list                    every worktree, and what keeps it from being removed
 *   npm run worktree -- --remove <name>           removes a finished one and its branch
 *
 * Removing never forces anything. It refuses a worktree that is locked, in use, or holds work: uncommitted or untracked files,
 * commits that aren't on origin/main, or ignored files no command here can make again. A lock is named with the command that
 * takes it off, for the owner to decide: a session may still be using it.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import {
  constants,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  unlinkSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { checkoutOf, portsFor, slotFor, worktreesOf } from './ports.mjs';
import { allCommandLines, isAlive, isMain, normalizePath, sleepSync } from './proc.mjs';

const WINDOWS = process.platform === 'win32';
const FOLDER = '.worktrees';
const say = (line) => process.stdout.write(`${line}\n`);
const sameDir = (a, b) => normalizePath(a) === normalizePath(b);

/** Ignored files and folders that a command here makes again, so they go with the worktree. */
const REMAKES = [
  /(^|\/)node_modules\/$/,
  /(^|\/)(dist|test-results|playwright-report|coverage|\.vite)\/$/,
  /^API\/data\//, // this worktree's own database, filled from API/seed/ at start-up
  /\.log$/,
  /\.tsbuildinfo$/,
];

/** `[--list | --remove <name> | <name> [base]]` → what to do. A bare name gets the branch `worktree-<name>`. */
export function parseArgs(argv) {
  if (argv[0] === '--list' && argv.length === 1) return { action: 'list' };
  const removing = argv[0] === '--remove';
  const [name, base = 'origin/main', ...extra] = removing ? argv.slice(1) : argv;
  if (!name || extra.length > 0 || (removing && argv.length > 2) || [name, base].some((arg) => arg.startsWith('-'))) {
    throw new Error('Use: npm run worktree -- <type>/<name> [base]   or --list   or --remove <name>');
  }
  if (removing) return { action: 'remove', name };
  if (!/^([a-z]+\/)?[a-z0-9][a-z0-9-]*$/.test(name)) {
    throw new Error(`"${name}" isn't a name such as fix/zone-popup: small letters, digits and dashes`);
  }
  return { action: 'create', folder: basename(name), branch: name.includes('/') ? name : `worktree-${name}`, base };
}

/** The files .worktreeinclude names. Only plain paths: a pattern is an error here, not a file quietly left out. */
export function includedFiles(text) {
  const paths = text.split(/\r?\n/).map((line) => line.trim());
  const files = paths.filter((line) => line !== '' && !line.startsWith('#'));
  const odd = files.find((file) => /[*?[\]!\\]|\/$|(^|\/)\.\.(\/|$)/.test(file));
  if (odd) throw new Error(`.worktreeinclude: "${odd}" is a pattern, and scripts/worktree.mjs copies only plain paths`);
  return files.map((file) => file.replace(/^\//, ''));
}

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
}

function succeeds(cwd, ...args) {
  return spawnSync('git', args, { cwd, stdio: 'ignore', windowsHide: true }).status === 0;
}

/** Copies the git-ignored files .worktreeinclude names, so no session has to open them. Says only their names. */
function copyIncluded(main, dir) {
  const list = join(dir, '.worktreeinclude');
  if (!existsSync(list)) return;
  for (const file of includedFiles(readFileSync(list, 'utf8'))) {
    const from = join(main, file);
    if (!existsSync(from)) say(`${file}: the main checkout has none, so neither does this worktree`);
    else if (!succeeds(main, 'check-ignore', '--quiet', file)) say(`${file}: not git-ignored, so not copied`);
    else {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      copyFileSync(from, join(dir, file), constants.COPYFILE_EXCL);
      say(`${file}: copied from the main checkout`);
    }
  }
}

export function create(here, { folder, branch, base }, { install = true } = {}) {
  const main = dirname(here.commonDir);
  const dir = join(main, FOLDER, folder);
  if (existsSync(dir)) throw new Error(`${dir} exists already`);
  if (succeeds(main, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`)) {
    throw new Error(`The branch ${branch} exists already: pick another name`);
  }
  git(main, 'fetch', '--quiet', 'origin');
  git(main, '-c', 'core.longpaths=true', 'worktree', 'add', '--no-track', '-b', branch, dir, base);
  say(`${dir} on ${branch}, from ${base}`);
  copyIncluded(main, dir);
  const slot = slotFor(checkoutOf(dir), {});
  say(`port slot ${String(slot)}: API ${String(portsFor(slot).api)}, Web ${String(portsFor(slot).web)}`);
  if (!install) return dir;
  // One fixed command line, so the shell (which finds npm.cmd on Windows) has nothing to misread.
  if (spawnSync('npm ci', { cwd: dir, shell: true, stdio: 'inherit' }).status !== 0) {
    throw new Error(`The worktree is there, but npm ci failed: run it again in ${dir}`);
  }
  say(`\nReady. Work in ${dir}`);
  return dir;
}

/** What a lock's reason says about its owner: Claude Code writes its process there, which outlives the session. */
export function describeLock({ dir, locked }, alive = isAlive) {
  const pid = Number(/\(pid (\d+)\)/.exec(locked)?.[1] ?? 0);
  let state = '';
  if (pid > 0) {
    state = alive(pid)
      ? `; pid ${String(pid)} is running, which for Remote Control goes on after a session ends`
      : `; pid ${String(pid)} has gone`;
  }
  return `it is locked (${locked || 'no reason given'}${state}). Once its session is over, the owner can take the lock off: git worktree unlock "${dir}"`;
}

/** The ignored files in a worktree that would be lost with it: not made by a command, and not a copy of the main checkout's. */
export function ignoredWork(main, dir) {
  const out = git(dir, 'ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z');
  return out
    .split('\0')
    .filter((path) => path !== '' && !REMAKES.some((pattern) => pattern.test(path)))
    .filter((path) => {
      const [own, original] = [join(dir, path), join(main, path)];
      if (path.endsWith('/') || !existsSync(original)) return true;
      return !readFileSync(own).equals(readFileSync(original));
    });
}

/** Why this worktree may not be removed; empty when it may. Looks only, and changes nothing. */
export function reasonsToKeep(main, worktree, { commandLines = allCommandLines(), here = process.cwd() } = {}) {
  const { dir } = worktree;
  if (sameDir(dir, main)) return ['it is the main checkout'];
  if (!existsSync(dir)) return ['its folder is gone already: `git worktree prune` forgets it'];
  const reasons = [];
  const inside = `${normalizePath(dir)}/`;
  if (`${normalizePath(here)}/`.startsWith(inside)) reasons.push('you are in it: run this from the main checkout');
  if (worktree.locked !== null) reasons.push(describeLock(worktree));
  const users = [...commandLines].filter(([pid, line]) => pid !== process.pid && normalizePath(line).includes(inside));
  if (users.length > 0) reasons.push(`programs are running in it (pid ${users.map(([pid]) => pid).join(', ')})`);
  if (git(dir, 'status', '--porcelain', '--untracked-files=all').trim() !== '') {
    reasons.push('it has uncommitted or untracked files');
  }
  if (!succeeds(dir, 'merge-base', '--is-ancestor', 'HEAD', 'origin/main')) {
    reasons.push("it has commits that aren't on origin/main");
  }
  const work = ignoredWork(main, dir);
  if (work.length > 0) reasons.push(`it has ignored files that exist nowhere else: ${work.join(', ')}`);
  return reasons;
}

/**
 * Whether something has this folder open. Windows refuses to rename a folder that a program works in, which finds a
 * session or PowerShell window whose command line doesn't name it (but not one that Git Bash changed into with `cd`). Elsewhere, Linux says each process's folder in /proc.
 */
function inUse(dir) {
  if (WINDOWS) {
    const aside = `${dir}.in-use-check`;
    try {
      renameSync(dir, aside);
    } catch {
      return true;
    }
    for (let attempt = 1; ; attempt += 1) {
      try {
        renameSync(aside, dir);
        return false;
      } catch (err) {
        // A virus scanner may hold it for a moment. Nothing is lost if it never lets go: say where the folder is.
        if (attempt === 20) throw new Error(`Could not rename ${aside} back to ${dir}: do it by hand`, { cause: err });
        sleepSync(250);
      }
    }
  }
  if (!existsSync('/proc')) return false;
  return readdirSync('/proc').some((pid) => {
    try {
      return /^\d+$/.test(pid) && `${readlinkSync(`/proc/${pid}/cwd`)}/`.startsWith(`${dir}/`);
    } catch {
      return false; // gone, or another user's
    }
  });
}

/** npm links node_modules/@ga-hunts/* to the workspaces. On Windows git can't delete those links and stops half-way. */
function removeWorkspaceLinks(dir) {
  const links = join(dir, 'node_modules', '@ga-hunts');
  if (!existsSync(links)) return;
  for (const name of readdirSync(links)) {
    const link = join(links, name);
    if (lstatSync(link).isSymbolicLink()) unlinkSync(link); // the link only, never what it points to
  }
}

/** The worktree a name means: its folder's name, its branch or its path. */
export function findWorktree(worktrees, name) {
  const found = worktrees.filter(
    ({ dir, branch }) => basename(dir) === name || branch === name || sameDir(dir, resolve(name)),
  );
  if (found.length === 1) return found[0];
  throw new Error(
    found.length === 0 ? `No worktree is called ${name}` : `${name} means several worktrees: give its path`,
  );
}

export function remove(here, name, options = {}) {
  const main = dirname(here.commonDir);
  const worktree = findWorktree(worktreesOf(here), name);
  git(main, 'fetch', '--quiet', 'origin'); // "merged" is judged by origin/main as it is now
  const reasons = reasonsToKeep(main, worktree, options);
  if (reasons.length === 0 && inUse(worktree.dir)) reasons.push('a program or terminal is open in it');
  if (reasons.length > 0) throw new Error(`Kept ${worktree.dir}:\n${reasons.map((r) => `  - ${r}`).join('\n')}`);
  say(`Removing ${worktree.dir} (on Windows this can take a minute or two)`);
  removeWorkspaceLinks(worktree.dir);
  try {
    // Windows limits a path to 260 characters unless git is told otherwise, and node_modules goes deep.
    git(main, '-c', 'core.longpaths=true', 'worktree', 'remove', worktree.dir);
  } catch (err) {
    throw new Error(`${String(err.stderr).trim()}\nIt held no work, but part of it may be left in ${worktree.dir}`, {
      cause: err,
    });
  }
  if (worktree.branch === null) return;
  // `-d` checks that a branch is merged into the one it follows, so it follows main first: its own is often deleted by now.
  git(main, 'branch', '--quiet', '--set-upstream-to=origin/main', worktree.branch);
  git(main, 'branch', '--quiet', '-d', worktree.branch);
  say(`Removed it and its branch ${worktree.branch}`);
}

function list(here) {
  const main = dirname(here.commonDir);
  const commandLines = allCommandLines();
  for (const worktree of worktreesOf(here)) {
    if (sameDir(worktree.dir, main)) continue;
    const reasons = reasonsToKeep(main, worktree, { commandLines });
    say(`${worktree.dir} (${worktree.branch ?? 'no branch'})`);
    for (const reason of reasons.length > 0 ? reasons : ['can be removed']) say(`  - ${reason}`);
  }
}

function run() {
  const args = parseArgs(process.argv.slice(2));
  const here = checkoutOf();
  if (!here) throw new Error('Not inside a git checkout of this repository');
  if (args.action === 'list') list(here);
  else if (args.action === 'remove') remove(here, args.name);
  else create(here, args);
}

if (isMain(import.meta.url)) {
  try {
    run();
  } catch (err) {
    // git's own message says more than "Command failed".
    process.stderr.write(`${String(err?.stderr || err?.message || err).trim()}\n`);
    process.exitCode = 1;
  }
}
