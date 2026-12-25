/**
 * Which of CI's checks does a pull request need? The `changes` job in .github/workflows/check.yml asks this once, and the
 * other jobs skip their steps when their scope is `false`. They still finish green: a workflow skipped by a path filter
 * would leave a required check waiting for ever. `npm run check:docs` runs whatever changed.
 *
 *   app    typecheck, lint, unit tests, build, first-load budget, browser tests
 *   image  shell scripts, workflows, container image, practice deploy
 *   infra  Terraform, the new server's set-up, practice deploy over SSH
 *
 * In CI, HEAD is GitHub's test merge of the PR into its base, so HEAD^1 is the base and the difference is the PR.
 * Every scope is needed after a merge (release.yml), for a PR stacked on another branch, and on any doubt: a path no rule
 * below names, no changed files, or git failing.
 *
 * `node scripts/ci-changes.mjs [<base>]` prints one `<scope>=true|false` line for each, and adds them to $GITHUB_OUTPUT.
 * It answers for a PR into main unless EVENT_NAME and BASE_REF say otherwise.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { isMain } from './proc.mjs';

export const SCOPES = ['app', 'image', 'infra'];

/** The first rule that matches a path decides. A new kind of file needs a rule here to skip anything. */
const RULES = [
  // Documents and the tools for them: no app code, build, workspace test or deploy script reads these.
  { scopes: [], paths: [/^[^/]+\.md$/, /^(API|Web)\/(AGENTS|CLAUDE)\.md$/, /^docs\//, /^\.prettierrc\.json$/] },
  { scopes: [], paths: [/^\.(agents|claude)\/skills\//, /^\.(agents|claude)\/rules\//, /^\.gemini\//] },
  { scopes: [], paths: [/^\.claude\/settings\.json$/, /^\.githooks\//] },
  {
    scopes: [],
    paths: [/^scripts\/(plans-index|screenshots|agent-docs|sync-main|agent-guard|git-hooks|session-start|worktree)\./],
  },
  // The image is built from the app, so whatever changes the app changes the image.
  { scopes: ['app', 'image'], paths: [/^(API|Web)\//, /^package(-lock)?\.json$/, /^\.nvmrc$/, /^tsconfig[^/]*$/] },
  { scopes: ['app', 'image'], paths: [/^scripts\/(bundle-budget|precompress|ports|proc|with-ports)(\.test)?\.mjs$/] },
  { scopes: ['image'], paths: [/^Dockerfile$/, /^\.dockerignore$/] },
  // What decides which checks run is never let off any.
  { scopes: SCOPES, paths: [/^\.github\/workflows\/check\.yml$/, /^scripts\/ci-changes\./] },
  { scopes: ['image', 'infra'], paths: [/^deploy\//, /^\.github\/workflows\/[^/]+\.yml$/] },
  { scopes: ['infra'], paths: [/^infra\//] },
];

/** The scopes one changed path needs: all of them when no rule names it. */
function scopesOf(path) {
  return RULES.find((rule) => rule.paths.some((pattern) => pattern.test(path)))?.scopes ?? SCOPES;
}

/** The scopes these changed paths need, as `{ app, image, infra }`. No paths at all is a doubt, so all of them. */
export function scopesFor(paths) {
  const needed = new Set(paths.length === 0 ? SCOPES : paths.flatMap(scopesOf));
  return Object.fromEntries(SCOPES.map((scope) => [scope, needed.has(scope)]));
}

/**
 * True when a run may skip checks: only a PR into main. Checks don't run again when a stacked PR's base changes, so it must
 * not keep a green that never looked at the code below it.
 */
export function maySkip(event, base) {
  return event === 'pull_request' && base === 'main';
}

/** Paths changed between `base` and HEAD. A move counts as both its old and its new path, so code can't leave unseen. */
export function changedPaths(base, cwd = process.cwd()) {
  const out = execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', base, 'HEAD'], {
    cwd,
    encoding: 'utf8',
  });
  return out.split('\0').filter((path) => path !== '');
}

function main() {
  const { EVENT_NAME = 'pull_request', BASE_REF = 'main', GITHUB_OUTPUT } = process.env;
  let scopes = scopesFor([]);
  if (maySkip(EVENT_NAME, BASE_REF)) {
    try {
      const paths = changedPaths(process.argv[2] ?? 'HEAD^1');
      scopes = scopesFor(paths);
      console.log(`${String(paths.length)} changed file(s).`);
    } catch (err) {
      console.error(`ci-changes: could not list the changes, so every check runs. ${String(err)}`);
    }
  } else {
    console.log('Not a pull request into main, so every check runs.');
  }
  const lines = SCOPES.map((scope) => `${scope}=${String(scopes[scope])}`).join('\n');
  console.log(lines);
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `${lines}\n`);
}

if (isMain(import.meta.url)) main();
