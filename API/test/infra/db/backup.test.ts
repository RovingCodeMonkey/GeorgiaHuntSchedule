import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AuditActor } from '../../../src/domain/stores.js';
import { createStores } from '../../../src/infra/db/index.js';
import { backupSqlite } from '../../../src/infra/db/sqlite/backup.js';
import { openSqlite } from '../../../src/infra/db/sqlite/client.js';
import { memoryStores } from '../../helpers/stores.js';

const actor: AuditActor = { userId: 'u1', label: 'staff@example.org', requestId: null };

describe('database backups', () => {
  let dir: string | null = null;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = null;
  });

  it('copies the live database, including changes still in the WAL', async () => {
    dir = mkdtempSync(join(tmpdir(), 'hunts-backup-'));
    const stores = createStores(`sqlite:${join(dir, 'hunts.db')}`);
    try {
      await stores.lookups.create('animal', 'Feral Hog', actor);
      const file = await stores.backup('Before Merge: animal!');
      expect(file).toMatch(/hunts-\d{4}-\d\d-\d\dT[\d-]+Z-before-merge-animal\.db$/);
      if (!file) throw new Error('no backup written');

      const copy = openSqlite(file);
      try {
        const names = copy.sqlite.prepare('SELECT name FROM animals').pluck().all();
        expect(names).toContain('Feral Hog');
      } finally {
        copy.close();
      }
    } finally {
      await stores.close();
    }
  });

  it('keeps only the newest copies', async () => {
    dir = mkdtempSync(join(tmpdir(), 'hunts-backup-'));
    const databasePath = join(dir, 'hunts.db');
    const backups = join(dir, 'copies');
    const connection = openSqlite(databasePath);
    try {
      for (const day of [1, 2, 3, 4]) {
        await backupSqlite(
          connection.sqlite,
          { databasePath, dir: backups, keep: 2 },
          'manual',
          new Date(Date.UTC(2026, 0, day, 12)),
        );
      }
    } finally {
      connection.close();
    }
    const kept = readdirSync(backups).sort();
    expect(kept).toHaveLength(2);
    expect(kept[0]).toContain('2026-01-03');
    expect(kept[1]).toContain('2026-01-04');
  });

  it('has nothing to back up for an in-memory database', async () => {
    const stores = memoryStores();
    expect(await stores.backup('test')).toBeNull();
    await stores.close();
  });
});
