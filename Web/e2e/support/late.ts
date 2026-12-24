/**
 * Someone on a trip misses their time, without the test waiting three hours: these change the sign-in e2e server's own
 * throwaway database. The site's emails go to its log there, so the key in one is made here from the same secret.
 */
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { linkKeys } from '../../../API/src/domain/link-keys';
import { ADMIN_E2E_DIR, ADMIN_E2E_ENV } from './admin-env';

const HOUR_MS = 60 * 60_000;

function withDatabase<T>(run: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(join(ADMIN_E2E_DIR, 'hunts.db'));
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    return run(db);
  } finally {
    db.close();
  }
}

/** The next step (asked again, the others told) is due now: the server's timer takes it within 30 seconds. */
export function nextStepNow(tripId: number, userId: string): void {
  withDatabase((db) => {
    const { changes } = db
      .prepare('UPDATE trip_due SET next_at = ? WHERE trip_id = ? AND user_id = ? AND next_at IS NOT NULL')
      .run(new Date().toISOString(), tripId, userId);
    if (changes !== 1) throw new Error('nobody is being asked');
  });
}

/** Puts someone's question straight at a step (1 asked, 2 overdue, 3 the others told), as if the time had passed. */
export function putAtStep(tripId: number, userId: string, step: 1 | 2 | 3): void {
  const ago = (hours: number): string => new Date(Date.now() - hours * HOUR_MS).toISOString();
  withDatabase((db) => {
    const { changes } = db
      .prepare(
        `UPDATE trip_due SET step = ?, next_at = ?, asked_at = ?, overdue_at = ?, told_at = ?
         WHERE trip_id = ? AND user_id = ?`,
      )
      .run(
        step,
        step === 3 ? null : ago(-1),
        ago(step === 3 ? 3 : step - 1),
        step === 1 ? null : ago(step === 3 ? 2 : 0),
        step === 3 ? ago(0) : null,
        tripId,
        userId,
      );
    if (changes !== 1) throw new Error('no time of theirs is watched');
  });
}

/** The page an "Are you back?" email's button opens. */
export function answerLink(tripId: number, userId: string): string {
  const row = withDatabase((db) =>
    db.prepare('SELECT id, nonce FROM trip_due WHERE trip_id = ? AND user_id = ?').get(tripId, userId),
  );
  if (!row) throw new Error('nobody is being asked');
  const keys = linkKeys({ secret: ADMIN_E2E_ENV.BETTER_AUTH_SECRET ?? '', secrets: [] });
  return `/t/answer#${keys.sign('answer', Number(row.id), String(row.nonce))}`;
}
