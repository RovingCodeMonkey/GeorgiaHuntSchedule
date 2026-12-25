/** Sign-ups that never confirmed their email: they can't sign in, and hold an address somebody else may own. */
import type { AuditStore, TripStore } from '../../domain/stores.js';
import type { BetterAuthInstance } from './auth.js';

/** Long after the link in the email ran out (an hour), so a late "Send it again" still finds the account. */
export const UNVERIFIED_KEEP_DAYS = 7;
const DAY_MS = 24 * 60 * 60_000;
const BATCH = 100;

export interface UnverifiedDeps {
  readonly auth: BetterAuthInstance;
  readonly audit: AuditStore;
  readonly trips: Pick<TripStore, 'leaveAll'>;
}

/**
 * Deletes them, one audit entry each. Only accounts made with a password: Google or Microsoft may leave an email
 * unconfirmed too, and those people do sign in.
 */
export async function deleteUnverifiedAccounts(
  { auth, audit, trips }: UnverifiedDeps,
  now: Date,
  signal?: AbortSignal,
): Promise<number> {
  const { adapter } = await auth.$context;
  const before = new Date(now.getTime() - UNVERIFIED_KEEP_DAYS * DAY_MS);
  let deleted = 0;
  let kept = 0;
  for (;;) {
    const users = await adapter.findMany<{ id: string; email: string }>({
      model: 'user',
      where: [
        { field: 'emailVerified', value: false },
        { field: 'createdAt', operator: 'lt', value: before },
      ],
      sortBy: { field: 'createdAt', direction: 'asc' },
      limit: BATCH,
      offset: kept,
    });
    for (const user of users) {
      if (signal?.aborted) return deleted;
      const accounts = await adapter.findMany<{ providerId: string }>({
        model: 'account',
        where: [{ field: 'userId', value: user.id }],
      });
      if (accounts.length === 0 || accounts.some((a) => a.providerId !== 'credential')) {
        kept++;
        continue;
      }
      await trips.leaveAll(user.id);
      // Asked again with the delete: the link may have been opened a moment ago. The rest of the account goes with it.
      const gone = await adapter.deleteMany({
        model: 'user',
        where: [
          { field: 'id', value: user.id },
          { field: 'emailVerified', value: false },
        ],
      });
      if (gone === 0) continue;
      deleted++;
      await audit.recordDeletedUser({
        actor: { userId: null, label: 'daily clean-up', requestId: null },
        action: 'user.delete',
        entity: 'user',
        entityId: user.id,
        after: { email: user.email, reason: 'unverified' },
      });
    }
    if (users.length < BATCH) return deleted;
  }
}
