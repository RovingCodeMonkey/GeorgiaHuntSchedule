import { lte } from 'drizzle-orm';
import type { ExpiredSignIns } from '../../../domain/stores.js';
import { rateLimit, session, verification } from './auth-schema.js';
import type { SqliteDb } from './client.js';

/** Well past Better Auth's longest limit (an hour, for sign-up; `infra/auth/auth.ts`): deleting a row early resets a count. */
const RATE_LIMIT_KEEP_MS = 24 * 60 * 60_000;

/**
 * Deletes sign-ins, one-time links and codes, and trusted devices that have run out, and old sign-in limit counts. Better
 * Auth deletes an expired session only when somebody uses it again, and the others only while people sign in.
 */
export function clearExpiredSignIns(db: SqliteDb, now: Date): ExpiredSignIns {
  return {
    sessions: db.delete(session).where(lte(session.expiresAt, now)).run().changes,
    verifications: db.delete(verification).where(lte(verification.expiresAt, now)).run().changes,
    rateLimits: db
      .delete(rateLimit)
      .where(lte(rateLimit.lastRequest, now.getTime() - RATE_LIMIT_KEEP_MS))
      .run().changes,
  };
}
