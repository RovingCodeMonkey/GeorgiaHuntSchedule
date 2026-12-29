import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ConfigError } from '../../../src/domain/errors.js';
import { openDatabase } from '../../../src/infra/db/index.js';
import { backupSqliteTo } from '../../../src/infra/db/sqlite/backup.js';
import { migrationJournal, openSqlite, pendingMigrations } from '../../../src/infra/db/sqlite/client.js';

const MIGRATIONS = join(import.meta.dirname, '..', '..', '..', 'drizzle', 'sqlite');

let dir: string | null = null;
function tempDir(): string {
  dir = mkdtempSync(join(tmpdir(), 'hunts-migrations-'));
  return dir;
}
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = null;
});

describe('the committed migration journal', () => {
  const journal = migrationJournal();

  it('has times that strictly increase with the index', () => {
    // Drizzle applies only migrations newer than the newest applied one: an older time is silently skipped.
    for (let i = 1; i < journal.length; i++) {
      expect(journal[i]?.when, journal[i]?.tag).toBeGreaterThan(journal[i - 1]?.when ?? Infinity);
    }
  });

  it('names every .sql file, and every entry has one', () => {
    const files = readdirSync(MIGRATIONS)
      .filter((f) => f.endsWith('.sql'))
      .map((f) => f.slice(0, -'.sql'.length))
      .sort();
    expect(journal.map((m) => m.tag).sort()).toEqual(files);
  });

  it('has a snapshot for every migration, each naming the one before', () => {
    // `db:generate` compares the schema with the newest one: a missing snapshot makes it write old tables again.
    let before = '00000000-0000-0000-0000-000000000000';
    for (const { tag } of journal) {
      const file = join(MIGRATIONS, 'meta', `${tag.slice(0, 4)}_snapshot.json`);
      expect(existsSync(file), `${tag} has a snapshot`).toBe(true);
      const snapshot = JSON.parse(readFileSync(file, 'utf8')) as { id: string; prevId: string };
      expect(snapshot.prevId, tag).toBe(before);
      before = snapshot.id;
    }
  });
});

/** A Drizzle-style migrations folder holding the given migrations, in order. */
function migrationsFolder(root: string, migrations: readonly string[]): string {
  const folder = join(root, 'migrations');
  mkdirSync(join(folder, 'meta'), { recursive: true });
  const entries = migrations.map((sql, idx) => {
    const tag = `${String(idx).padStart(4, '0')}_test`;
    writeFileSync(join(folder, `${tag}.sql`), sql);
    return { idx, version: '6', when: 1_700_000_000_000 + idx, tag, breakpoints: true };
  });
  writeFileSync(join(folder, 'meta', '_journal.json'), JSON.stringify({ version: '7', dialect: 'sqlite', entries }));
  return folder;
}

const PARENT_AND_CHILD = [
  'CREATE TABLE parent (id integer PRIMARY KEY, name text NOT NULL);',
  'CREATE TABLE child (id integer PRIMARY KEY, parent_id integer NOT NULL REFERENCES parent(id) ON DELETE CASCADE);',
  "INSERT INTO parent VALUES (1, 'a'), (2, 'b');",
  'INSERT INTO child VALUES (10, 1), (11, 2);',
].join('\n--> statement-breakpoint\n');

/** How Drizzle Kit changes a column SQLite can't alter: a new table, copy, drop the old, rename. */
const REBUILD_PARENT = [
  'CREATE TABLE __new_parent (id integer PRIMARY KEY, name text NOT NULL, note text);',
  'INSERT INTO __new_parent (id, name) SELECT id, name FROM parent;',
  'DROP TABLE parent;',
  'ALTER TABLE __new_parent RENAME TO parent;',
].join('\n--> statement-breakpoint\n');

describe('migrations and foreign keys', () => {
  it("keep a child table's rows when a migration rebuilds its parent", () => {
    const root = tempDir();
    const path = join(root, 'test.db');
    openSqlite(path, { migrationsFolder: migrationsFolder(root, [PARENT_AND_CHILD]) }).close();

    const connection = openSqlite(path, {
      migrationsFolder: migrationsFolder(root, [PARENT_AND_CHILD, REBUILD_PARENT]),
    });
    try {
      expect(connection.sqlite.prepare('SELECT id FROM child ORDER BY id').pluck().all()).toEqual([10, 11]);
      expect(connection.sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    } finally {
      connection.close();
    }
  });

  it('let a database open whose broken rows were there before (no migration broke them)', () => {
    const root = tempDir();
    const path = join(root, 'test.db');
    const first = openSqlite(path, { migrationsFolder: migrationsFolder(root, [PARENT_AND_CHILD]) });
    first.sqlite.pragma('foreign_keys = OFF');
    first.sqlite.prepare('INSERT INTO child VALUES (12, 99)').run();
    first.close();

    const connection = openSqlite(path, {
      migrationsFolder: migrationsFolder(root, [PARENT_AND_CHILD, REBUILD_PARENT]),
    });
    connection.close();
    // And with nothing to apply, opening checks nothing.
    openSqlite(path, { migrationsFolder: migrationsFolder(root, [PARENT_AND_CHILD, REBUILD_PARENT]) }).close();
  });

  it('refuse to open a database a migration left with broken foreign keys', () => {
    const root = tempDir();
    const orphan = 'DELETE FROM parent WHERE id = 2;';
    expect(() =>
      openSqlite(join(root, 'test.db'), { migrationsFolder: migrationsFolder(root, [PARENT_AND_CHILD, orphan]) }),
    ).toThrow(/1 rows with broken foreign keys: child row 11 -> parent/);
  });
});

describe('opening without migrating', () => {
  it('leaves a pending migration pending, and a backup copies it unapplied', async () => {
    const root = tempDir();
    const path = join(root, 'hunts.db');
    const newest = migrationJournal().at(-1);
    if (!newest) throw new Error('no migrations');
    // A database one migration behind: forget the newest one as applied (its tables stay; only the record goes).
    const full = openSqlite(path);
    full.sqlite.prepare('DELETE FROM __drizzle_migrations WHERE created_at = ?').run(newest.when);
    full.close();

    const connection = openSqlite(path, { migrate: false });
    let copy: string;
    try {
      expect(pendingMigrations(connection.sqlite).map((m) => m.tag)).toEqual([newest.tag]);
      copy = await backupSqliteTo(connection.sqlite, join(root, 'copy.db'));
    } finally {
      connection.close();
    }
    for (const file of [path, copy]) {
      const reopened = openSqlite(file, { migrate: false });
      try {
        expect(pendingMigrations(reopened.sqlite).map((m) => m.tag)).toEqual([newest.tag]);
      } finally {
        reopened.close();
      }
    }
  });

  it('counts every migration as pending in a database never migrated', () => {
    const connection = openSqlite(':memory:', { migrate: false });
    try {
      expect(pendingMigrations(connection.sqlite)).toEqual(migrationJournal());
    } finally {
      connection.close();
    }
  });
});

describe('REQUIRE_EXISTING_DB', () => {
  it('refuses a missing database file, and creates nothing', () => {
    const path = join(tempDir(), 'restored.db');
    expect(() => openDatabase(`sqlite:${path}`, undefined, { requireExisting: true })).toThrow(ConfigError);
    expect(existsSync(path)).toBe(false);
  });

  it('opens one that exists', async () => {
    const path = join(tempDir(), 'restored.db');
    openSqlite(path).close();
    const { stores } = openDatabase(`sqlite:${path}`, undefined, { requireExisting: true });
    await stores.close();
  });
});
