import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SqliteAuditStore } from '../../../src/infra/db/sqlite/audit-store.js';
import { openSqlite, type SqliteConnection } from '../../../src/infra/db/sqlite/client.js';
import { databaseHealth } from '../../../src/infra/db/sqlite/health.js';

const journal = JSON.parse(
  readFileSync(join(import.meta.dirname, '..', '..', '..', 'drizzle', 'sqlite', 'meta', '_journal.json'), 'utf8'),
) as { entries: { when: number }[] };

let connection: SqliteConnection | null = null;

function open(): SqliteConnection {
  connection = openSqlite(':memory:');
  return connection;
}

afterEach(() => {
  try {
    connection?.close();
  } catch {
    // already closed by the test
  }
  connection = null;
});

describe('databaseHealth', () => {
  it('answers with the newest applied migration', () => {
    const newest = Math.max(...journal.entries.map((e) => e.when));
    expect(databaseHealth(open().sqlite)).toEqual({ latestMigrationAt: new Date(newest).toISOString() });
  });

  it('throws once the database is closed', () => {
    const { sqlite } = open();
    sqlite.close();
    expect(() => databaseHealth(sqlite)).toThrow();
  });
});

describe('audit entity spellings', () => {
  it("reads a legacy 'public_land' entry as 'publicLand', found by either name", async () => {
    const { db, sqlite } = open();
    const audit = new SqliteAuditStore(db);
    sqlite
      .prepare(
        "INSERT INTO audit_log (at, action, entity, entity_id) VALUES (?, 'land-change.dismiss', 'public_land', '7')",
      )
      .run('2026-12-01T00:00:00.000Z');
    await audit.record({
      actor: { userId: null, label: 'test', requestId: null },
      action: 'land-change.review',
      entity: 'publicLand',
      entityId: '7',
    });

    for (const name of ['publicLand', 'public_land']) {
      const { entries } = await audit.list({ entity: name });
      expect(entries.map((e) => [e.action, e.entity]).sort()).toEqual([
        ['land-change.dismiss', 'publicLand'],
        ['land-change.review', 'publicLand'],
      ]);
    }
  });
});
