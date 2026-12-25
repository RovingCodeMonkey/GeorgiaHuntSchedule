import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AuditActor } from '../../../src/domain/stores.js';
import { SqliteAuditStore } from '../../../src/infra/db/sqlite/audit-store.js';
import { openSqlite, type SqliteConnection } from '../../../src/infra/db/sqlite/client.js';

let connection: SqliteConnection;
let audit: SqliteAuditStore;
beforeEach(() => {
  connection = openSqlite(':memory:');
  audit = new SqliteAuditStore(connection.db);
});
afterEach(() => {
  connection.close();
});

const by = (userId: string | null, label: string | null): AuditActor => ({ userId, label, requestId: null });
const SITE = by(null, null);
const BOSS = by('boss', 'boss@example.org');
const about = (entityId: string, action: string, after?: unknown, actor = SITE) => ({
  actor,
  action,
  entity: 'user' as const,
  entityId,
  after,
});
const wholeLog = (): unknown[] => connection.sqlite.prepare('SELECT * FROM audit_log ORDER BY id').all();

describe('recordDeletedUser', () => {
  it('takes the person out of every entry, old addresses and typed reasons included', async () => {
    const sam = by('sam', 'sam@example.org');
    const pat = by('pat', 'pat@example.org');
    await audit.record(about('sam', 'user.invite', { email: 'sam.old@example.org', by: 'friend' }, pat));
    await audit.record(
      about('sam', 'user.update', { email: 'sam@example.org', name: 'Sam Pine', role: 'user', banReason: null }),
    );
    await audit.record(about('sam', 'user.disable', { reason: 'Sam Pine is 12' }, BOSS));
    await audit.record(about('sam', 'assistant.link', { host: 'claude.ai' }, sam));
    await audit.record(about('friend', 'user.invite', { email: 'friend@example.org', by: 'friend' }, sam));
    await audit.recordDeletedUser(about('sam', 'user.remove', { email: 'sam@example.org', role: 'user' }, BOSS));

    expect(JSON.stringify(wholeLog())).not.toMatch(/sam@|sam\.old|Pine/i);
    const { entries } = await audit.list({ entity: 'user', entityId: 'sam' });
    expect(entries.map((e) => [e.action, e.actorLabel, e.after])).toEqual([
      // What staff did, and who did it, stays.
      ['user.remove', 'boss@example.org', { email: 'deleted user', role: 'user' }],
      ['assistant.link', 'deleted user', { host: 'claude.ai' }],
      ['user.disable', 'boss@example.org', { reason: 'deleted user' }],
      ['user.update', null, { email: 'deleted user', name: 'deleted user', role: 'user', banReason: null }],
      ['user.invite', 'pat@example.org', { email: 'deleted user', by: 'friend' }],
    ]);
    // The entry about somebody else keeps that person's address.
    const other = await audit.list({ entityId: 'friend' });
    expect(other.entries[0]).toMatchObject({ actorLabel: 'deleted user', after: { email: 'friend@example.org' } });
  });

  it.each([
    ['is', { email: 'kim@example.org', role: 'admin' }],
    ['was', { from: 'admin', to: 'user' }],
  ])('leaves the entries of someone who %s staff as they are', async (_, after) => {
    const kim = by('kim', 'kim@example.org');
    await audit.record(about('kim', 'user.set-role', after, BOSS));
    await audit.record({ actor: kim, action: 'hunt.update', entity: 'hunt', entityId: '7', after: { name: 'x' } });
    const before = wholeLog();
    await audit.recordDeletedUser(about('kim', 'user.delete', { email: 'kim@example.org', role: 'user' }, kim));
    expect(wholeLog().slice(0, 2)).toEqual(before);
    expect((await audit.list({ entityId: 'kim' })).entries[0]?.after).toMatchObject({ email: 'kim@example.org' });
  });
});

describe('deleteOldSignIns', () => {
  it('deletes sign-ins from before the day, but for those of staff', async () => {
    const { sqlite } = connection;
    const person = sqlite.prepare("INSERT INTO user (id, name, email, role) VALUES (?, 'N', ?, ?)");
    person.run('sam', 'sam@example.org', 'user');
    person.run('boss', 'boss@example.org', 'admin');
    const entry = sqlite.prepare(
      "INSERT INTO audit_log (at, action, entity, entity_id, after_json) VALUES (?, ?, 'user', ?, ?)",
    );
    const old = '2025-11-01T12:00:00.000Z';
    const recent = '2026-02-01T12:00:00.000Z';
    entry.run(old, 'user.sign-in', 'sam', null);
    entry.run(recent, 'user.sign-in', 'sam', null);
    entry.run(old, 'user.register', 'sam', '{"role":"user"}');
    entry.run(old, 'user.sign-in', 'boss', null);
    // Staff once, and deleted since.
    entry.run(old, 'user.set-role', 'left', '{"from":"user","to":"admin"}');
    entry.run(old, 'user.sign-in', 'left', null);
    // Deleted, and never staff.
    entry.run(old, 'user.sign-in', 'gone', null);

    const before = new Date('2025-12-05T06:00:00.000Z');
    expect(await audit.deleteOldSignIns(before)).toBe(2);
    expect(await audit.deleteOldSignIns(before)).toBe(0);
    const left = sqlite.prepare("SELECT entity_id, at FROM audit_log WHERE action = 'user.sign-in' ORDER BY id").all();
    expect(left).toEqual([
      { entity_id: 'sam', at: recent },
      { entity_id: 'boss', at: old },
      { entity_id: 'left', at: old },
    ]);
    expect((await audit.list({ entityId: 'sam' })).total).toBe(2);
  });
});
