import { eq } from 'drizzle-orm';
import type { UserBootstrap } from '../../../domain/stores.js';
import type { SqliteDb } from './client.js';
import { countFriendRequests } from './friend-store.js';
import { countHuntInvites } from './hunt-invite-store.js';
import { readShowMarks } from './hunt-mark-store.js';
import { storedSearch } from './saved-search-store.js';
import { userSettings } from './schema.js';
import { phoneTrips, tripNow } from './trip-check-ins.js';
import { countTripInvites } from './trip-store.js';

/** Everything a page load asks about the signed-in user (`Stores.userBootstrap`), reading their settings once. */
export function userBootstrap(db: SqliteDb, userId: string, today: string, startsBy: string): UserBootstrap {
  const settings = db
    .select({ show: userSettings.showMarks, remember: userSettings.rememberSearch })
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .get();
  const rememberSearch = settings?.remember ?? true;
  return {
    showMarks: readShowMarks(settings?.show ?? null),
    rememberSearch,
    savedSearch: rememberSearch ? storedSearch(db, userId, 'search') : null,
    waiting: {
      friendRequests: countFriendRequests(db, userId),
      huntInvites: countHuntInvites(db, userId, today),
      tripInvites: countTripInvites(db, userId, today),
    },
    tripNow: tripNow(db, userId, { today, startsBy }),
    phoneTrips: phoneTrips(db, userId, today),
  };
}
