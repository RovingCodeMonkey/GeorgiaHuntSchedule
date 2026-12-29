/** Better Auth keeps a row for every path asked for, with the path in it: a long one must not get that far. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../../src/infra/db/index.js';
import { openSqlite, type SqliteConnection } from '../../src/infra/db/sqlite/client.js';
import { authApp, type AuthApp } from '../helpers/auth.js';

describe('the length of an address under /api/auth', () => {
  let dir = '';
  let ctx: AuthApp;
  let disk: SqliteConnection;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ga-auth-path-'));
    const file = join(dir, 'auth.db');
    ctx = authApp({}, {}, openDatabase(`sqlite:${file}`));
    disk = openSqlite(file, { migrate: false });
  });
  afterEach(async () => {
    disk.close();
    await ctx.stores.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const rows = (): number => disk.sqlite.prepare<[]>('SELECT key FROM rate_limit').all().length;

  it.each([
    ['a long one', 'x'.repeat(300)],
    // 25 letters once decoded, 300 as sent and as kept.
    ['one that is long only as sent', '%F0%9F%A6%8C'.repeat(25)],
  ])('answers 404 to %s and keeps nothing', async (_name, part) => {
    for (const method of ['GET', 'POST']) {
      const res = await ctx.request(`/api/auth/${part}`, { method });
      expect(res.status).toBe(404);
    }
    expect(rows()).toBe(0);
  });

  it('still hands on a short one, which leaves its row', async () => {
    expect((await ctx.request('/api/auth/made-up')).status).toBe(404);
    expect(rows()).toBe(1);
  });

  it('does not count the query, where long keys go', async () => {
    const res = await ctx.request(`/api/auth/get-session?state=${'x'.repeat(2000)}`);
    expect(res.status).toBe(200);
  });
});
