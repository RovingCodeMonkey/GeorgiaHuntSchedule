import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { afterEach, describe, expect, it } from 'vitest';
import { openSqlite } from '../../../src/infra/db/sqlite/client.js';

const MIGRATIONS = join(import.meta.dirname, '..', '..', '..', 'drizzle', 'sqlite');

interface Journal {
  entries: { idx: number; tag: string }[];
}

/** A copy of the migrations up to and including `lastIdx`. */
function migrationsUpTo(dir: string, lastIdx: number): string {
  const folder = join(dir, 'migrations');
  cpSync(MIGRATIONS, folder, { recursive: true });
  const journalPath = join(folder, 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as Journal;
  journal.entries = journal.entries.filter((e) => e.idx <= lastIdx);
  writeFileSync(journalPath, JSON.stringify(journal));
  return folder;
}

describe('migration 0030 (mark day ranges)', () => {
  let dir: string | null = null;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = null;
  });

  it('turns an old mark’s and invite’s from/to into one range, and leaves whole-hunt ones without rows', () => {
    dir = mkdtempSync(join(tmpdir(), 'hunts-migrate-'));
    const path = join(dir, 'hunts.db');
    const old = new Database(path);
    migrate(drizzle(old), { migrationsFolder: migrationsUpTo(dir, 29) });
    // The rows the migration copies, and the users and hunt they point at (opening checks foreign keys after
    // migrating).
    old.exec(`
      INSERT INTO user (id, name, email) VALUES ('ann', 'Ann', 'ann@example.org'), ('bob', 'Bob', 'bob@example.org'),
        ('cal', 'Cal', 'cal@example.org');
      INSERT INTO imports (id, season_start_year, source_file, file_sha256, imported_at)
        VALUES (1, 2026, 'b.pdf', 'x', '2026-12-01T00:00:00Z');
      INSERT INTO animals (id, name) VALUES (1, 'Deer');
      INSERT INTO weapon_types (id, name) VALUES (1, 'Archery');
      INSERT INTO hunts (id, import_id, season_start_year, location_type, location_name, animal_id, weapon_type_id,
        specifications_text, bag_limit_notes, source_page, source_text)
        VALUES (1, 1, 2026, 'WMA', 'Test WMA', 1, 1, '', '', 1, '');
    `);
    const mark = old.prepare(
      'INSERT INTO hunt_marks (user_id, hunt_id, status, from_date, to_date, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    mark.run('ann', 1, 'going', '2026-10-03', '2026-10-06', '2026-12-01T00:00:00Z');
    mark.run('bob', 1, 'interested', null, null, '2026-12-01T00:00:00Z');
    const invite = old.prepare(
      'INSERT INTO hunt_invites (id, hunt_id, from_user_id, to_user_id, from_date, to_date, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    invite.run(7, 1, 'ann', 'bob', '2026-10-04', '2026-10-05', 'pending', '2026-12-01T00:00:00Z');
    invite.run(8, 1, 'ann', 'cal', null, null, 'pending', '2026-12-01T00:00:00Z');
    old.close();

    const connection = openSqlite(path);
    try {
      const all = (sql: string) => connection.sqlite.prepare(sql).all();
      expect(all('SELECT user_id, hunt_id, from_date, to_date FROM hunt_mark_days')).toEqual([
        { user_id: 'ann', hunt_id: 1, from_date: '2026-10-03', to_date: '2026-10-06' },
      ]);
      expect(all('SELECT invite_id, from_date, to_date FROM hunt_invite_days')).toEqual([
        { invite_id: 7, from_date: '2026-10-04', to_date: '2026-10-05' },
      ]);
      expect(all('SELECT user_id, status FROM hunt_marks ORDER BY user_id')).toEqual([
        { user_id: 'ann', status: 'going' },
        { user_id: 'bob', status: 'interested' },
      ]);
      const columns = all("SELECT name FROM pragma_table_info('hunt_marks')").map((c) => (c as { name: string }).name);
      expect(columns).not.toContain('from_date');
    } finally {
      connection.close();
    }
  });
});
