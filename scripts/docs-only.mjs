/**
 * Does a pull request change only documents? CI (.github/workflows/check.yml) asks this inside each job, so that such a
 * PR runs `npm run check:docs` alone. The jobs still finish green: a workflow skipped by a path filter would leave the
 * required check waiting for ever.
 *
 * In CI, HEAD is GitHub's test merge of the PR into its base, so HEAD^1 is the base and the difference is the PR.
 * Anything not recognised as a document, and any doubt (no changed files, git failing), runs everything.
 *
 * `node scripts/docs-only.mjs [<base>]` prints `docs_only=true` or `docs_only=false`, and adds it to $GITHUB_OUTPUT.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { isMain } from './proc.mjs';

/** No app code, build or workspace test reads any of these; `npm run check:docs` checks what can be checked in them. */
const DOCUMENTS = [
  /^[^/]+\.md$/,
  /^(API|Web)\/(AGENTS|CLAUDE)\.md$/,
  /^\.(agents|claude|gemini)\/skills\/.+\.md$/,
  /^\.claude\/rules\/.+\.md$/,
  /^docs\/.+\.(md|png|jpe?g|gif|webp|svg)$/,
  // Mockups are pictures drawn in HTML; nothing builds or serves them.
  /^docs\/.+\/mockups\/.+\.(html|css)$/,
];

/** True when every changed path is a document. No paths at all is a doubt, so false. */
export function docsOnly(paths) {
  return paths.length > 0 && paths.every((path) => DOCUMENTS.some((pattern) => pattern.test(path)));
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
  let answer = false;
  try {
    const paths = changedPaths(process.argv[2] ?? 'HEAD^1');
    answer = docsOnly(paths);
    console.log(`${String(paths.length)} changed file(s): ${answer ? 'documents only' : 'running every check'}.`);
  } catch (err) {
    console.error(`docs-only: could not list the changes, so every check runs. ${String(err)}`);
  }
  const line = `docs_only=${String(answer)}`;
  console.log(line);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${line}\n`);
}

if (isMain(import.meta.url)) main();
