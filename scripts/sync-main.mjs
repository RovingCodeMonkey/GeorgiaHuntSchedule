/**
 * `npm run sync`: brings this branch up to date with origin/main before a push, and again whenever
 * a PR's branch is picked up after main moved, so the PR never waits on the owner with conflicts.
 *
 * 1. Refuses on main, and with uncommitted changes (commit them first).
 * 2. Fetches origin. When origin/<branch> has commits this checkout lacks (the owner merged main on
 *    GitHub, say), takes them first.
 * 3. A branch never pushed is rebased onto origin/main; a pushed one merges origin/main in, because
 *    pushes are never forced (.claude/settings.json) and a reviewed branch keeps its history.
 * 4. A conflict stops it with the files listed, left for a person (or an agent) to resolve; run `npm run sync` again
 *    afterwards.
 *
 * It never pushes. After it: `npm run check` (and the browser tests for what changed, when UI, map or
 * API behaviour did), then `git push`.
 *
 * `npm run sync -- --onto <ref>` syncs with another branch instead of origin/main (a PR stacked on
 * another PR's branch).
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './proc.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const EDITORLESS = { ...process.env, GIT_EDITOR: 'true', GIT_MERGE_AUTOEDIT: 'no' };

/** The branch to sync with: `--onto <ref>`, else origin/main. */
export function ontoRef(argv) {
  const at = argv.indexOf('--onto');
  if (at < 0) return 'origin/main';
  const ref = argv[at + 1];
  if (ref === undefined || ref.startsWith('-'))
    throw new Error('sync: --onto needs a branch, e.g. --onto origin/feat/x');
  return ref;
}

/** How the branch takes in main: never-pushed branches rebase, pushed ones merge (no force-push). */
export function strategy({ pushed }) {
  return pushed ? 'merge' : 'rebase';
}

function git(...args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

/** Runs git, letting it fail: true when it succeeded. Output goes to the terminal. */
function tryGit(...args) {
  return spawnSync('git', args, { cwd: ROOT, stdio: 'inherit', env: EDITORLESS }).status === 0;
}

function refExists(ref) {
  return spawnSync('git', ['rev-parse', '--verify', '--quiet', ref], { cwd: ROOT, stdio: 'ignore' }).status === 0;
}

function count(range) {
  return Number(git('rev-list', '--count', range));
}

function conflicted() {
  const out = git('diff', '--name-only', '--diff-filter=U');
  return out === '' ? [] : out.split(/\r?\n/);
}

/** Says which files someone has to resolve, and how to go on. */
function reportConflicts(finish) {
  console.error(
    `\nsync: conflicts to resolve by hand:\n${conflicted()
      .map((f) => `  ${f}`)
      .join('\n')}\n` + `Keep both sides' intent, \`git add\` the files and ${finish}, and run \`npm run sync\` again.`,
  );
}

/** `git merge` of `ref`; false when a person must take over. */
function merge(ref) {
  if (tryGit('merge', '--no-edit', ref)) return true;
  reportConflicts('`git commit --no-edit`');
  return false;
}

/** `git rebase` onto `ref`; false when a person must take over. */
function rebase(ref) {
  if (tryGit('rebase', ref)) return true;
  reportConflicts('`git rebase --continue`');
  return false;
}

function main() {
  const onto = ontoRef(process.argv.slice(2));
  const branch = git('branch', '--show-current');
  if (branch === '' || branch === 'main') {
    console.error('sync: run it on a feature branch, never on main (or a detached HEAD).');
    return 1;
  }
  if (git('status', '--porcelain', '--untracked-files=no') !== '') {
    console.error('sync: commit your changes first (sync merges or rebases, which needs a clean tree).');
    return 1;
  }
  git('fetch', '--quiet', 'origin');

  const remote = `origin/${branch}`;
  const pushed = refExists(remote);
  if (pushed && count(`HEAD..${remote}`) > 0) {
    console.log(`sync: ${remote} has commits this checkout lacks; taking them first.`);
    if (!merge(remote)) return 1;
  }

  const behind = count(`HEAD..${onto}`);
  if (behind === 0) {
    console.log(`sync: ${branch} already has everything on ${onto}.`);
  } else {
    const how = strategy({ pushed });
    console.log(
      `sync: ${onto} is ${String(behind)} commit(s) ahead; ${how === 'merge' ? 'merging it in' : 'rebasing onto it'}.`,
    );
    if (!(how === 'merge' ? merge(onto) : rebase(onto))) return 1;
    console.log(`sync: ${branch} is up to date with ${onto}.`);
  }

  const ahead = pushed ? count(`${remote}..HEAD`) : count(`${onto}..HEAD`);
  console.log(
    ahead > 0
      ? 'Next: `npm run check` (`npm run check:docs` when only documents changed; also the browser tests for changed behaviour), then `git push`.'
      : 'Nothing new to push.',
  );
  return 0;
}

if (isMain(import.meta.url)) process.exitCode = main();
