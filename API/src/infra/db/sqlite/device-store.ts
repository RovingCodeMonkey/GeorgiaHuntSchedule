import { and, asc, desc, eq, gt, notInArray, or } from 'drizzle-orm';
import { MAX_DEVICES, type DeviceState, type PushChoices, type PushTarget } from '../../../domain/push.js';
import type { DeviceStore } from '../../../domain/stores.js';
import type { SqliteDb } from './client.js';
import { settle, type SqliteTx } from './lookups.js';
import { devices, session, userSettings } from './schema.js';

const COLUMNS = {
  id: devices.id,
  kind: devices.kind,
  endpoint: devices.endpoint,
  p256dh: devices.p256dh,
  auth: devices.auth,
  createdAt: devices.createdAt,
};

/** A user's devices whose sign-in hasn't run out; the row of one that has goes in the night. */
export function devicesOf(db: SqliteDb | SqliteTx, userId: string): DeviceState[] {
  return db
    .select(COLUMNS)
    .from(devices)
    .innerJoin(session, eq(session.id, devices.sessionId))
    .where(and(eq(devices.userId, userId), gt(session.expiresAt, new Date())))
    .orderBy(asc(devices.id))
    .all();
}

export class SqliteDeviceStore implements DeviceStore {
  constructor(private readonly db: SqliteDb) {}

  add(userId: string, sessionId: string, { endpoint, p256dh, auth }: PushTarget): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        tx.delete(devices)
          .where(or(eq(devices.sessionId, sessionId), eq(devices.endpoint, endpoint)))
          .run();
        const createdAt = new Date().toISOString();
        tx.insert(devices).values({ userId, sessionId, kind: 'browser', endpoint, p256dh, auth, createdAt }).run();
        const newest = tx
          .select({ id: devices.id })
          .from(devices)
          .where(eq(devices.userId, userId))
          .orderBy(desc(devices.id))
          .limit(MAX_DEVICES);
        tx.delete(devices)
          .where(and(eq(devices.userId, userId), notInArray(devices.id, newest)))
          .run();
      });
    });
  }

  ofSession(sessionId: string): Promise<DeviceState | null> {
    return settle(() => this.db.select(COLUMNS).from(devices).where(eq(devices.sessionId, sessionId)).get() ?? null);
  }

  removeOfSession(sessionId: string): Promise<void> {
    return settle(() => {
      this.db.delete(devices).where(eq(devices.sessionId, sessionId)).run();
    });
  }

  remove(id: number): Promise<void> {
    return settle(() => {
      this.db.delete(devices).where(eq(devices.id, id)).run();
    });
  }

  choices(userId: string): Promise<PushChoices> {
    return settle(() => {
      const row = this.db
        .select({ checkIns: userSettings.pushCheckIns })
        .from(userSettings)
        .where(eq(userSettings.userId, userId))
        .get();
      return { checkIns: row?.checkIns ?? true };
    });
  }

  setChoices(userId: string, { checkIns: pushCheckIns }: PushChoices): Promise<void> {
    return settle(() => {
      this.db
        .insert(userSettings)
        .values({ userId, pushCheckIns })
        .onConflictDoUpdate({ target: userSettings.userId, set: { pushCheckIns } })
        .run();
    });
  }
}
