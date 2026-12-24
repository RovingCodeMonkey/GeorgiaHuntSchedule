import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { LandGeometry, Stores } from '../../../src/domain/stores.js';
import { createStores } from '../../../src/infra/db/index.js';
import { openSqlite } from '../../../src/infra/db/sqlite/client.js';
import {
  PRIVATE_TABLES,
  PUBLIC_TABLES,
  TRIGGER_EVENTS,
  triggerName,
} from '../../../src/infra/db/sqlite/data-version.js';
import { authApp, signedInUser } from '../../helpers/auth.js';
import { seedHunts } from '../../helpers/hunt-fixture.js';

const ACTOR = { userId: null, label: 'test', requestId: null };
const HEX_TOKEN = /^[0-9a-f]{16}$/;
const SQUARE: LandGeometry = {
  type: 'Polygon',
  coordinates: [
    [
      [-84.1, 32.9],
      [-83.9, 32.9],
      [-83.9, 33.1],
      [-84.1, 32.9],
    ],
  ],
};

/** Whether `change` gave the public data another token. */
async function changes(stores: Stores, change: () => Promise<unknown>): Promise<boolean> {
  const before = await stores.dataVersion();
  await change();
  return (await stores.dataVersion()) !== before;
}

describe('the lists of tables', () => {
  const connection = openSqlite(':memory:');
  const names = (sql: string): string[] => connection.sqlite.prepare(sql).pluck().all() as string[];
  // Not ours to list: SQLite's and Drizzle's own, and the R*Tree (kept by triggers on public_land_geometries).
  const tables = names(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
       AND name NOT LIKE 'public_land_geometry_rtree%' AND name <> '__drizzle_migrations' ORDER BY name`,
  );
  const triggers = new Set(names("SELECT name FROM sqlite_master WHERE type = 'trigger'"));
  connection.close();

  it('hold every table exactly once: put a new one in PUBLIC_TABLES (with its triggers) or PRIVATE_TABLES', () => {
    expect([...PUBLIC_TABLES, ...PRIVATE_TABLES].sort()).toEqual(tables);
  });

  it('give every public table its three triggers, and no other table one', () => {
    // A migration that rebuilds a table drops them: it must create them again.
    const wanted = PUBLIC_TABLES.flatMap((table) => TRIGGER_EVENTS.map((event) => triggerName(table, event)));
    expect([...triggers].filter((name) => name.startsWith('data_version_')).sort()).toEqual(wanted.sort());
  });
});

describe('the public data token', () => {
  let dir: string | null = null;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = null;
  });

  it('changes with an import, a hunt edit and deletion, a renamed lookup and a land edit', async () => {
    const stores = createStores('sqlite::memory:');
    expect(await stores.dataVersion()).toMatch(HEX_TOKEN);
    expect(await changes(stores, () => Promise.resolve())).toBe(false);
    let labels = new Map<string, number>();
    expect(
      await changes(stores, async () => {
        labels = await seedHunts(stores);
      }),
    ).toBe(true);

    const [archery] = (await stores.lookups.list('weapon')).filter((w) => w.name === 'Archery');
    expect(await changes(stores, () => stores.lookups.rename('weapon', archery?.id ?? 0, 'Bow', ACTOR))).toBe(true);
    expect(await changes(stores, () => stores.publicLands.replaceGeometries('NEAR WMA', 'staff', [SQUARE]))).toBe(true);
    expect(await changes(stores, () => stores.harvestStats.replaceHistory([], '2026-12-23T00:00:00Z'))).toBe(false);
    const hunt = await stores.hunts.getHunt(labels.get('nearDeerArchery') ?? 0);
    expect(await changes(stores, () => stores.hunts.deleteHunt(hunt?.id ?? 0, hunt?.version ?? 0, ACTOR))).toBe(true);
    await stores.close();
  });

  it('changes when a server starts, though the data is the same', async () => {
    const stores = createStores('sqlite::memory:');
    expect(await changes(stores, () => stores.renewDataVersion())).toBe(true);
    expect(await stores.dataVersion()).toMatch(HEX_TOKEN);
    await stores.close();
  });

  it('stays the same for a sign-in, marks, settings, a rate-limit hit and an audit entry', async () => {
    const ctx = authApp();
    const labels = await seedHunts(ctx.stores);
    const before = await ctx.stores.dataVersion();
    const { cookie, userId } = await signedInUser(ctx, { email: 'ann@example.org', role: 'user' });
    await ctx.stores.marks.set(userId, labels.get('nearDeerArchery') ?? 0, 'going', null);
    await ctx.stores.marks.clear(userId, labels.get('nearDeerArchery') ?? 0);
    await ctx.request('/api/me/settings', { method: 'PUT', json: { show_marks: ['going'] }, cookie });
    await ctx.stores.limits.hit('someone', 5, 60_000);
    expect(await ctx.stores.dataVersion()).toBe(before);
  });

  it('notices a write from another connection before the first request', async () => {
    dir = mkdtempSync(join(tmpdir(), 'hunts-version-'));
    const url = `sqlite:${join(dir, 'hunts.db')}`;
    const cli = createStores(url);
    await seedHunts(cli);
    const server = createStores(url);
    try {
      // Start-up reads the shapes; nobody has asked for the version yet.
      expect(await server.publicLands.mapOutlines()).toEqual([]);
      await cli.publicLands.replaceGeometries('NEAR WMA', 'staff', [SQUARE]);
      await server.dataVersion();
      expect(await server.publicLands.mapOutlines()).toHaveLength(1);
    } finally {
      await server.close();
      await cli.close();
    }
  });

  it('changes when another connection writes, and shapes kept in memory are read again', async () => {
    dir = mkdtempSync(join(tmpdir(), 'hunts-version-'));
    const url = `sqlite:${join(dir, 'hunts.db')}`;
    const server = createStores(url);
    const cli = createStores(url);
    try {
      await seedHunts(server);
      const before = await server.dataVersion();
      expect(await server.publicLands.mapOutlines()).toEqual([]);

      await cli.publicLands.replaceGeometries('NEAR WMA', 'staff', [SQUARE]);
      expect(await server.dataVersion()).not.toBe(before);
      expect(await server.dataVersion()).toBe(await cli.dataVersion());
      expect(await server.publicLands.mapOutlines()).toHaveLength(1);
    } finally {
      await cli.close();
      await server.close();
    }
  });
});
