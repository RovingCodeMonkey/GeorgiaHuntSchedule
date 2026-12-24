import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { SYNCED_FILES, copySeeds, describe, lastChange } from './seed-sync.mjs';

const root = new URL('../', import.meta.url);
const allowed = (name) => SYNCED_FILES.some((pattern) => pattern.test(name));

/** Two folders: what the site saved, and the repository's seed files. */
function folders(t, saved, here) {
  const dir = mkdtempSync(join(tmpdir(), 'seed-sync-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, files] of Object.entries({ saved, here })) {
    mkdirSync(join(dir, name));
    for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, name, file), text);
  }
  return { from: join(dir, 'saved'), to: join(dir, 'here') };
}

test('copies new and changed files, and leaves the rest alone', (t) => {
  const { from, to } = folders(
    t,
    { 'rut-ga.json': '{"a":2}', 'wma-info.json': '{}', 'turkey-spring-2027.json': '{"b":1}' },
    { 'rut-ga.json': '{"a":1}', 'wma-info.json': '{}', 'hunts-2026.json': '[]' },
  );
  const files = copySeeds(from, to, () => null);
  assert.deepEqual(files, [
    { name: 'rut-ga.json', newerHere: false },
    { name: 'turkey-spring-2027.json', newerHere: false },
  ]);
  assert.equal(readFileSync(join(to, 'rut-ga.json'), 'utf8'), '{"a":2}');
  assert.equal(readdirSync(to).length, 4);
  assert.deepEqual(
    copySeeds(from, to, () => null),
    [],
  );
});

test('a file the site does not save, or one that is not JSON, stops it before anything is copied', (t) => {
  for (const [name, text] of [
    ['hunts-2026.json', '[]'],
    ['notes.txt', 'x'],
    ['wma-info.json', '<html>'],
  ]) {
    const { from, to } = folders(t, { 'antlers-ga.json': '{}', [name]: text }, {});
    assert.throws(() => copySeeds(from, to, () => null), new RegExp(name.replace('.', '\\.')));
    assert.deepEqual(readdirSync(to), []);
  }
});

test('says when the copy in git was changed after the site saved its own', (t) => {
  const { from, to } = folders(
    t,
    { 'rut-ga.json': '2', 'mast-ga.json': '2' },
    { 'rut-ga.json': '1', 'mast-ga.json': '1' },
  );
  const saved = new Date('2027-02-01T12:00:00Z');
  for (const name of readdirSync(from)) utimesSync(join(from, name), saved, saved);
  const files = copySeeds(from, to, (name) => new Date(name === 'rut-ga.json' ? '2027-02-03' : '2027-01-03'));
  assert.deepEqual(
    files.filter((file) => file.newerHere).map((file) => file.name),
    ['rut-ga.json'],
  );
  assert.match(describe(files), /Look closely at `rut-ga\.json`:/);
  assert.doesNotMatch(describe(files.filter((file) => !file.newerHere)), /Look closely/);
});

test('a change counts from the day it was merged, not from its commit', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'seed-sync-git-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (date, ...args) =>
    execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.org', ...args], {
      cwd: dir,
      stdio: 'pipe',
      env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
    });
  const [monday, wednesday] = ['2027-02-01T12:00:00Z', '2027-02-03T12:00:00Z'];
  git(monday, 'init', '--quiet', '--initial-branch=main');
  git(monday, 'commit', '--quiet', '--allow-empty', '--message=start');
  git(monday, 'switch', '--quiet', '--create', 'fix');
  mkdirSync(join(dir, 'API/seed'), { recursive: true });
  writeFileSync(join(dir, 'API/seed/rut-ga.json'), '{}');
  git(monday, 'add', '.');
  git(monday, 'commit', '--quiet', '--message=fix');
  git(monday, 'switch', '--quiet', 'main');
  git(wednesday, 'merge', '--quiet', '--no-ff', '--message=merge', 'fix');
  assert.equal(lastChange('rut-ga.json', dir)?.toISOString(), '2027-02-03T12:00:00.000Z');
  assert.equal(lastChange('mast-ga.json', dir), null);
});

test('every file a data source writes may be copied, and nothing else in API/seed', () => {
  const adapters = readFileSync(new URL('API/src/bootstrap.ts', root), 'utf8');
  // The files of the ports the sources' adapters write with; the others in API/src/infra/data are made by commands.
  const byCommand = ['booklet-files', 'corps-area-files', 'feral-hog-files', 'land-change-files', 'locations-file'];
  byCommand.push('public-land-files', 'seed-files', 'zone-map-files');
  const modules = [...adapters.matchAll(/'\.\/infra\/data\/([\w-]+)\.js'/g)].map((m) => m[1]);
  const written = modules
    .filter((name) => !byCommand.includes(name))
    .flatMap((name) => [
      ...readFileSync(new URL(`API/src/infra/data/${name}.ts`, root), 'utf8').matchAll(
        /(?:_FILE = '|=> `)([\w-]+?)-?(?:\$\{String\(\w+\)\})?(\.\w+)['`]/g,
      ),
    ])
    .map((m) => m[1] + m[2])
    // The eco-regions are only read.
    .filter((name) => name !== 'ga-ecoregions.geojson');
  assert.ok(written.length >= 12, written.join(', '));
  const yearly = { 'harvest.json': 'harvest-2027.json', 'turkey-spring.json': 'turkey-spring-2027.json' };
  assert.deepEqual(
    written.map((name) => yearly[name] ?? name).filter((name) => !allowed(name)),
    [],
  );
  for (const name of [
    'hunts-2026.json',
    'booklet-2026.json',
    'public-lands.json',
    'ga-counties.geojson',
    '../x.json',
  ]) {
    assert.ok(!allowed(name), name);
  }
});
