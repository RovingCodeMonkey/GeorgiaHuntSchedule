// The files drizzle-kit writes beside each migration (API/drizzle/sqlite/meta). Without its snapshot a migration still runs, but
// the next `drizzle-kit generate` compares with an older one and makes the same change again; without its line in the journal it
// never runs at all.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const DIR = new URL('../API/drizzle/sqlite/', import.meta.url);
const json = (path) => JSON.parse(readFileSync(new URL(path, DIR), 'utf8'));
const numberOf = (index) => String(index).padStart(4, '0');

const migrations = readdirSync(DIR)
  .filter((name) => name.endsWith('.sql'))
  .map((name) => name.slice(0, -'.sql'.length))
  .sort();
const snapshots = readdirSync(new URL('meta/', DIR))
  .filter((name) => name.endsWith('_snapshot.json'))
  .sort();

test('migrations are numbered from 0000 on, each number once', () => {
  assert.ok(migrations.length > 50);
  assert.deepEqual(
    migrations.map((name) => name.slice(0, 5)),
    migrations.map((_, index) => `${numberOf(index)}_`),
  );
});

test('the journal names every migration in order, each later than the one before', () => {
  const { entries } = json('meta/_journal.json');
  assert.deepEqual(
    entries.map(({ idx, tag }) => [idx, tag]),
    migrations.map((name, index) => [index, name]),
  );
  // One no later than the last that ran is skipped without a word.
  const early = entries.filter(({ when }, index) => index > 0 && when <= entries[index - 1].when);
  assert.deepEqual(
    early.map(({ tag }) => tag),
    [],
  );
});

test('every migration has a snapshot, made from the one before', () => {
  assert.deepEqual(
    snapshots,
    migrations.map((_, index) => `${numberOf(index)}_snapshot.json`),
  );
  const chain = snapshots.map((name) => json(`meta/${name}`));
  const loose = snapshots.filter((_, index) => index > 0 && chain[index].prevId !== chain[index - 1].id);
  assert.deepEqual(loose, []);
});
