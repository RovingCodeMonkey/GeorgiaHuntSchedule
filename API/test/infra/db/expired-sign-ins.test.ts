import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openSqlite, type SqliteConnection } from '../../../src/infra/db/sqlite/client.js';
import { clearExpiredSignIns } from '../../../src/infra/db/sqlite/expired-sign-ins.js';

const NOW = new Date('2026-12-05T06:30:00.000Z');
const HOUR = 3_600_000;

let connection: SqliteConnection;
beforeEach(() => {
  connection = openSqlite(':memory:');
});
afterEach(() => {
  connection.close();
});

const ids = (table: string): string[] =>
  connection.sqlite.prepare<[], string>(`SELECT id FROM ${table} ORDER BY id`).pluck().all();

describe('clearExpiredSignIns', () => {
  it('deletes what ran out and keeps the rest', () => {
    const { sqlite, db } = connection;
    const at = NOW.getTime();
    sqlite.prepare("INSERT INTO user (id, name, email) VALUES ('u', 'U', 'u@example.org')").run();
    const session = sqlite.prepare("INSERT INTO session (id, expires_at, token, user_id) VALUES (?, ?, ?, 'u')");
    session.run('live', at + HOUR, 'a');
    session.run('expired', at - 1, 'b');
    const verification = sqlite.prepare(
      "INSERT INTO verification (id, identifier, value, expires_at) VALUES (?, 'x', 'u', ?)",
    );
    verification.run('live', at + HOUR);
    verification.run('expired', at - HOUR);
    verification.run('expired-too', at - 1);
    const limit = sqlite.prepare('INSERT INTO rate_limit (id, key, count, last_request) VALUES (?, ?, 5, ?)');
    // Better Auth's sign-up limit counts back an hour: a recent row still matters.
    limit.run('recent', 'k1', at - 2 * HOUR);
    limit.run('old', 'k2', at - 25 * HOUR);

    expect(clearExpiredSignIns(db, NOW)).toEqual({ sessions: 1, verifications: 2, rateLimits: 1 });
    expect(ids('session')).toEqual(['live']);
    expect(ids('verification')).toEqual(['live']);
    expect(ids('rate_limit')).toEqual(['recent']);
    expect(ids('user')).toEqual(['u']);
    expect(clearExpiredSignIns(db, NOW)).toEqual({ sessions: 0, verifications: 0, rateLimits: 0 });
  });

  it.each([
    ['session', 'expires_at'],
    ['verification', 'expires_at'],
    ['rate_limit', 'last_request'],
  ])('finds old rows in %s through an index', (table, column) => {
    const plan = connection.sqlite.prepare(`EXPLAIN QUERY PLAN DELETE FROM ${table} WHERE ${column} <= 1`).all();
    expect(JSON.stringify(plan)).toContain(`${table}_${column}_idx`);
  });
});
