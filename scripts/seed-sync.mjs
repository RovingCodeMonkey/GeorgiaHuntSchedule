/**
 * Copies the seed files the live site saved (`seeds/` in the sources bucket) into `API/seed/`, for the pull request
 * .github/workflows/seed-sync.yml opens. The workflow downloads them; this never talks to AWS or GitHub.
 *
 * `node scripts/seed-sync.mjs <downloaded folder> <pull request text to write>` prints what it did and adds `changed=true` or
 * `changed=false` to $GITHUB_OUTPUT. A file that isn't a seed file staff can change, or isn't JSON, stops it.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './proc.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SEED_DIR = 'API/seed';

/** The files data sources write (API/src/services/data-sources), and staff's place aliases. Nothing else is copied. */
export const SYNCED_FILES = [
  /^harvest-20\d\d\.json$/,
  /^turkey-spring-20\d\d\.json$/,
  /^bear-harvest-ga\.json$/,
  /^wma-info\.json$/,
  /^land-shapes\.geojson$/,
  /^land-areas\.geojson$/,
  /^corps-lands\.json$/,
  /^rut-ga\.json$/,
  /^mast-ga\.json$/,
  /^county-notices\.json$/,
  /^deer-registry\.json$/,
  /^antlers-ga\.json$/,
  /^place-aliases\.json$/,
];

/**
 * Copies every file that differs. `committedAt(name)` is when the repository's copy last changed (null: it has none).
 * Returns the copied files, with `newerHere` when the repository's copy changed after the site saved its own.
 */
export function copySeeds(from, to, committedAt) {
  const names = readdirSync(from).sort();
  const strange = names.filter((name) => !SYNCED_FILES.some((pattern) => pattern.test(name)));
  if (strange.length > 0) throw new Error(`Not seed files the site saves: ${strange.join(', ')}`);

  const changed = names.flatMap((name) => {
    const bytes = readFileSync(join(from, name));
    try {
      JSON.parse(bytes.toString('utf8'));
    } catch {
      throw new Error(`${name} isn't JSON`);
    }
    const target = join(to, name);
    if (existsSync(target) && readFileSync(target).equals(bytes)) return [];
    const committed = committedAt(name);
    return [{ name, bytes, newerHere: committed !== null && committed > statSync(join(from, name)).mtime }];
  });
  // Only now, so that a bad file leaves nothing half copied.
  for (const { name, bytes } of changed) writeFileSync(join(to, name), bytes);
  return changed.map(({ name, newerHere }) => ({ name, newerHere }));
}

/** The pull request's text. */
export function describe(files) {
  const older = files.filter((file) => file.newerHere).map((file) => `\`${file.name}\``);
  return [
    'Data that staff applied on the live site since the last sync, so that a new copy of the site starts with it too.',
    '',
    ...files.map((file) => `- \`${SEED_DIR}/${file.name}\``),
    '',
    ...(older.length > 0
      ? [
          `**Look closely at ${older.join(', ')}:** the copy here was changed after the site saved its own, so merging may undo ` +
            'that change. If it should stay, apply the new file on the Data sources page first; the next sync then agrees.',
          '',
        ]
      : []),
    'GitHub holds back the checks of a pull request made by a workflow: press **Approve workflows to run** below. What to look at',
    'is in the [runbook](https://github.com/RovingCodeMonkey/GeorgiaHuntSchedule/blob/main/docs/ops/runbook.md#the-weekly-seed-file-pull-request).',
    '',
  ].join('\n');
}

/** When the file last changed on this branch: a merge's own date, not its commits'. Needs the whole history (`fetch-depth: 0`). */
export function lastChange(name, cwd = ROOT) {
  const args = ['log', '--first-parent', '-1', '--format=%cI', '--', `${SEED_DIR}/${name}`];
  const date = execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  return date === '' ? null : new Date(date);
}

function main() {
  const [from, body] = process.argv.slice(2);
  if (!from || !body) throw new Error('Usage: node scripts/seed-sync.mjs <downloaded folder> <text file to write>');
  const files = copySeeds(from, join(ROOT, SEED_DIR), (name) => lastChange(name));
  if (files.length > 0) writeFileSync(body, describe(files));
  console.log(files.length > 0 ? `Changed: ${files.map((f) => f.name).join(', ')}` : 'Everything is in git already.');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `changed=${String(files.length > 0)}\n`);
}

if (isMain(import.meta.url)) main();
