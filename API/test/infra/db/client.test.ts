import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openSqlite } from '../../../src/infra/db/sqlite/client.js';

describe('openSqlite', () => {
  let dir: string | null = null;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = null;
  });

  it('opens a file database in WAL mode with foreign keys enforced and migrations applied', () => {
    dir = mkdtempSync(join(tmpdir(), 'hunts-db-'));
    const connection = openSqlite(join(dir, 'nested', 'hunts.db'));
    try {
      expect(connection.sqlite.pragma('journal_mode', { simple: true })).toBe('wal');
      expect(connection.sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
      const tables = connection.sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
        .pluck()
        .all();
      expect(tables).toEqual(expect.arrayContaining(['hunts', 'public_lands', 'public_land_geometry_rtree']));
    } finally {
      connection.close();
    }
  });
});
