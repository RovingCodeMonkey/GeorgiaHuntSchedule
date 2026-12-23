/**
 * `npm run sync`: brings this branch up to date with origin/main before a push, and again whenever
 * a PR's branch is picked up after main moved, so the PR never waits on the owner with conflicts.
 *
 * 1. Refuses on main, and with uncommitted changes (commit them first).
 * 2. Fetches origin. When origin/<branch> has commits this checkout lacks (the owner merged main on
 *    GitHub, say), takes them first.
 * 3. A branch never pushed is rebased onto origin/main; a pushed one merges origin/main in, because
 *    pushes are never forced (.claude/settings.json) and a reviewed branch keeps its history.
 * 4. A conflict only inside the generated plans table (docs/plans/README.md) is fixed by
 *    regenerating it (scripts/plans-index.mjs). Any other conflict stops with the files listed,
 *    left for a person (or Claude) to resolve; run `npm run sync` again afterwards.
 *
 * It never pushes. After it: `npm run check` (and the browser tests for what changed, when UI, map or
 * API behaviour did), then `git push`.
 *
 * `npm run sync -- --onto <ref>` syncs with another branch instead of origin/main (a PR stacked on
 * another PR's branch).
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { builtIndex, conflictsOnlyInTable } from './plans-index.mjs';
import { isMain } from './proc.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const INDEX = 'docs/plans/README.md';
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

/** Which conflicted files this script can fix itself: only the plans table, and only when the conflict is inside it. */
export function selfResolvable(files, readIndex) {
  return files.length === 1 && files[0] === INDEX && conflictsOnlyInTable(readIndex());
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

/** Fixes a plans-table-only conflict; false (with the files listed) when someone has to resolve it. */
async function resolveConflicts(finish) {
  const files = conflicted();
  if (selfResolvable(files, () => readFileSync(join(ROOT, INDEX), 'utf8'))) {
    writeFileSync(join(ROOT, INDEX), await builtIndex());
    git('add', INDEX);
    console.log(`sync: the plans table conflicted; rebuilt it from the plans.`);
    return true;
  }
  console.error(`\nsync: conflicts to resolve by hand:\n${files.map((f) => `  ${f}`).join('\n')}`);
  console.error(
    `Keep both sides' intent. Leave conflicts inside the plans table alone: once the rest is resolved,\n` +
      `\`npm run plans\` rebuilds it from the plans (run it too when a plan's block changed).\n` +
      `Then \`git add\` the files and ${finish}, and run \`npm run sync\` again.`,
  );
  return false;
}

/** `git merge` of `ref`, fixing a plans-table conflict; false when a person must take over. */
async function merge(ref) {
  if (tryGit('merge', '--no-edit', ref)) return true;
  if (!(await resolveConflicts('`git commit --no-edit`'))) return false;
  return tryGit('commit', '--no-edit');
}

/** `git rebase` onto `ref`, fixing plans-table conflicts commit by commit; false when a person must take over. */
async function rebase(ref) {
  if (tryGit('rebase', ref)) return true;
  return continueRebase({
    resolve: () => resolveConflicts('`git rebase --continue`'),
    proceed: () => tryGit('rebase', '--continue'),
  });
}

/** Commits one rebase may stop on before sync gives up (a guard against looping forever). */
export const MAX_REBASE_STEPS = 200;

/**
 * Steps a stopped rebase through its conflicts: `resolve` fixes what it can (false: a person must
 * take over, and has been told), `proceed` runs `git rebase --continue` (true: done). Gives up,
 * saying so on stderr, after `maxSteps` stops.
 */
export async function continueRebase({ resolve, proceed, maxSteps = MAX_REBASE_STEPS, warn = console.error }) {
  for (let step = 0; step < maxSteps; step += 1) {
    if (!(await resolve())) return false;
    if (proceed()) return true;
  }
  warn(
    `\nsync: the rebase still stopped after ${String(maxSteps)} steps, so sync gave up. ` +
      `It is still in progress: see \`git status\`, then finish it by hand (\`git rebase --continue\`) ` +
      `or undo it (\`git rebase --abort\`), and run \`npm run sync\` again.`,
  );
  return false;
}

async function main() {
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
    if (!(await merge(remote))) return 1;
  }

  const behind = count(`HEAD..${onto}`);
  if (behind === 0) {
    console.log(`sync: ${branch} already has everything on ${onto}.`);
  } else {
    const how = strategy({ pushed });
    console.log(
      `sync: ${onto} is ${String(behind)} commit(s) ahead; ${how === 'merge' ? 'merging it in' : 'rebasing onto it'}.`,
    );
    if (!(await (how === 'merge' ? merge(onto) : rebase(onto)))) return 1;
    console.log(`sync: ${branch} is up to date with ${onto}.`);
  }

  // Both sides' rows can merge cleanly and still leave the table stale (or unaligned).
  const index = join(ROOT, INDEX);
  const want = await builtIndex();
  if (want !== readFileSync(index, 'utf8')) {
    writeFileSync(index, want);
    git('add', INDEX);
    git('commit', '--quiet', '-m', 'docs: rebuild the plans table after syncing with main');
    console.log('sync: rebuilt the plans table and committed it.');
  }

  const ahead = pushed ? count(`${remote}..HEAD`) : count(`${onto}..HEAD`);
  console.log(
    ahead > 0
      ? 'Next: `npm run check` (`npm run check:docs` when only documents changed; also the browser tests for changed behaviour), then `git push`.'
      : 'Nothing new to push.',
  );
  return 0;
}

if (isMain(import.meta.url)) process.exitCode = await main();
