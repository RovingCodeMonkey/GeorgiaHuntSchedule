import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openStores } from '../src/bootstrap.js';
import { loadConfig } from '../src/config/env.js';
import { georgiaProfile } from '../src/config/profiles/georgia.js';
import { openSqlite } from '../src/infra/db/sqlite/client.js';
import { createLogger } from '../src/lib/logger.js';

/**
 * Columns start-up may rewrite with the same content: harvest history is recomputed on every start
 * (`wma-summaries` `afterSeeds`, so a changed formula catches up), stamping its time. Writing it changes the public
 * data's token, so browsers check once more after a restart.
 */
const RECOMPUTED = new Set(['hunt_harvest_history.computed_at', 'data_version.token']);

/** Every table's row count and a hash of its rows (less `RECOMPUTED` columns), read without migrating. */
function snapshot(path: string): Record<string, string> {
  const connection = openSqlite(path, { migrate: false });
  const { sqlite } = connection;
  try {
    const tables = sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .pluck()
      .all() as string[];
    return Object.fromEntries(
      tables.map((table) => {
        const columns = (sqlite.pragma(`table_info("${table}")`) as { name: string }[])
          .map((c) => c.name)
          .filter((name) => !RECOMPUTED.has(`${table}.${name}`));
        const list = columns.length > 0 ? columns.map((c) => `"${c}"`).join(', ') : '*';
        const rows = sqlite.prepare(`SELECT ${list} FROM "${table}" ORDER BY 1`).raw().all();
        const hash = createHash('sha256')
          .update(JSON.stringify(rows, (_key, value: unknown) => (typeof value === 'bigint' ? String(value) : value)))
          .digest('hex')
          .slice(0, 16);
        return [table, `${String(rows.length)} rows ${hash}`];
      }),
    );
  } finally {
    connection.close();
  }
}

describe('start-up', () => {
  let dir: string | null = null;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = null;
  });

  // Rolling a release back is safe only because start-up seeding is idempotent: the second start of the same
  // release (or of the previous one) finds nothing to do.
  it('changes nothing the second time it opens the same database', async () => {
    dir = mkdtempSync(join(tmpdir(), 'hunts-startup-'));
    const path = join(dir, 'hunts.db');
    const config = loadConfig({ DATABASE_URL: `sqlite:${path}`, LLM_PROVIDER: 'none' });
    const logger = createLogger('error');

    await (await openStores(config, georgiaProfile, logger)).close();
    const first = snapshot(path);
    expect(Number(first.hunts?.split(' ')[0])).toBeGreaterThan(0);

    await (await openStores(config, georgiaProfile, logger)).close();
    expect(snapshot(path)).toEqual(first);
  }, 180_000);
});
