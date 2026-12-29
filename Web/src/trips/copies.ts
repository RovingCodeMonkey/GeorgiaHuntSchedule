/**
 * The copies of a user's trips on the phone (`phoneStore.ts`): put on the page when there is no signal, and kept up to date
 * while there is. Loaded only for someone who has a trip on or near.
 */
import type { MeUser } from '@ga-hunts/api/rpc';
import type { QueryClient } from '@tanstack/react-query';
import { ApiError } from '../api/client';
import { areaLandQuery } from '../api/queries';
import { meQuery } from '../auth/session';
import { useUiStore } from '../state/ui';
import { tripLandIds, type TripDto } from './core/plan';
import { copyIsOver, savedList, type SavedTrip } from './core/waiting';
import { isMessage, waitedTooLong } from './core/waitingItem';
import { dropUnsent } from './drafts';
import {
  dropCheckIns,
  dropPhotoUploads,
  dropTrips,
  pendingPhotoUploads,
  savedTrips,
  saveTrip,
  waitingCheckIns,
} from './phoneStore';
import { dropTripCaches } from './photoCache';
import { flushPhotoUploads } from './photoUploads';
import { sendWaiting, tellCheckInNews } from './sendWaiting';
import {
  cachedTrip,
  PHONE_USER_KEY,
  TRIP_KEY,
  tripMessagesQuery,
  tripQuery,
  TRIPS_KEY,
  type PhoneUser,
  type TripLog,
} from './useTrips';

// ---------------------------------------------------------------------------
// Opening from the copies
// ---------------------------------------------------------------------------

/** How long a trip's page waits for the site to say who is signed in, before it opens from the phone. */
const SESSION_WAIT_MS = 2_500;

/**
 * Puts the copies where the page looks for trips, unless it has newer ones. `userId`: whose, when the page knows. Resolves to
 * whose they are, or null when there are none.
 */
export async function showCopies(queryClient: QueryClient, userId?: string): Promise<PhoneUser | null> {
  const now = new Date();
  const all = (await savedTrips())
    .filter((s) => !copyIsOver(s.trip, now) && (userId === undefined || s.user.id === userId))
    .sort((a, b) => b.at.localeCompare(a.at));
  const user = all[0]?.user;
  if (!user) return null;
  const own = all.filter((s) => s.user.id === user.id);
  const put = (queryKey: readonly unknown[], data: unknown, updatedAt: number): void => {
    if ((queryClient.getQueryState(queryKey)?.dataUpdatedAt ?? 0) < updatedAt) {
      queryClient.setQueryData(queryKey, data, { updatedAt });
    }
  };
  for (const { trip, log, more = false, lands, at } of own) {
    const updatedAt = Date.parse(at);
    put([...TRIP_KEY, trip.id], trip, updatedAt);
    // Where its Messages tab looks for them.
    put(tripMessagesQuery(trip).queryKey, { events: log, has_more: more } satisfies TripLog, updatedAt);
    for (const land of lands) {
      const { queryKey } = areaLandQuery(land.id);
      if (queryClient.getQueryData(queryKey) === undefined) queryClient.setQueryData(queryKey, land, { updatedAt });
    }
  }
  if (queryClient.getQueryData(TRIPS_KEY) === undefined) {
    // As old as the oldest: with signal the list is asked for again at once.
    const updatedAt = Math.min(...own.map((s) => Date.parse(s.at)));
    queryClient.setQueryData(TRIPS_KEY, savedList(own, now), { updatedAt });
  }
  return user;
}

/**
 * Opens a trip's page without an answer about who is signed in: a weak signal can keep that waiting for minutes. Resolves to
 * the user as far as the page knows them (null: only the copies' name), or to null when it has to wait for the site after all.
 */
export async function openWithoutSession(queryClient: QueryClient): Promise<{ readonly user: MeUser | null } | null> {
  const known = queryClient.getQueryData(meQuery.queryKey);
  // Nobody is signed in, the site said.
  if (known && !known.user) return null;
  const openedBefore = queryClient.getQueryData(PHONE_USER_KEY) !== undefined;
  if (!openedBefore && (await sessionAnswers(queryClient))) return null;
  const user = await showCopies(queryClient, known?.user?.id);
  if (known?.user) return { user: known.user };
  if (!user) return null;
  queryClient.setQueryData(PHONE_USER_KEY, user);
  return { user: null };
}

/** Whether the site says in time who is signed in, or refuses to. */
async function sessionAnswers(queryClient: QueryClient): Promise<boolean> {
  // "Offline" is always true when the browser says so; "online" often isn't.
  if (!navigator.onLine) return false;
  const asked = queryClient.query(meQuery).then(
    () => true,
    (error: unknown) => error instanceof ApiError && error.status > 0 && error.status < 500 && error.status !== 429,
  );
  const tooLong = new Promise<boolean>((resolve) => {
    setTimeout(() => {
      resolve(false);
    }, SESSION_WAIT_MS);
  });
  return Promise.race([asked, tooLong]);
}

// ---------------------------------------------------------------------------
// Keeping them
// ---------------------------------------------------------------------------

/** A trip that is on or near, and its `rev`, as `/api/me` names them. */
type Wanted = MeUser['phone_trips'][number];

/**
 * Makes the phone's copies those of the trips `/api/me` names, as they are now: new and changed ones are fetched with their log
 * and areas, and the rest go, with anyone else's. One that can't be fetched keeps its older copy.
 */
export async function keepCopies(
  queryClient: QueryClient,
  user: Pick<MeUser, 'id' | 'name'>,
  wanted: readonly Wanted[],
): Promise<void> {
  const all = await savedTrips();
  await dropTrips(all.filter((s) => s.user.id !== user.id || !wanted.some((w) => w.id === s.trip.id)));
  for (const { id, rev } of wanted) {
    const saved = all.find((s) => s.user.id === user.id && s.trip.id === id);
    const cached = cachedTrip(queryClient, id);
    const newest = Math.max(rev, cached?.rev ?? 0);
    if (saved && saved.trip.rev >= newest) {
      // Unchanged, the site just said: the page may call it as new as that.
      if (saved.trip.rev === rev) await saveTrip({ ...saved, at: new Date().toISOString() });
      continue;
    }
    try {
      const trip =
        cached?.rev === newest ? cached : await queryClient.query({ ...tripQuery(queryClient, id), staleTime: 0 });
      // Someone else is signed in by now, and is on it too: theirs is never kept under this user's name.
      if (trip.me.user.id !== user.id) break;
      await saveTrip(await withParts(queryClient, user, trip));
    } catch {
      // No signal, or no longer on it: the next answer of `/api/me` settles it.
    }
  }
  await noteOnPhone();
}

async function withParts(
  queryClient: QueryClient,
  user: Pick<MeUser, 'id' | 'name'>,
  trip: TripDto,
): Promise<SavedTrip> {
  const [log, ...lands] = await Promise.all([
    queryClient.query(tripMessagesQuery(trip)),
    ...tripLandIds(trip).map((id) => queryClient.query(areaLandQuery(id))),
  ]);
  return {
    user: { id: user.id, name: user.name },
    trip,
    log: log.events,
    more: log.has_more,
    lands,
    at: new Date().toISOString(),
  };
}

/**
 * Takes copies off the phone: everyone's, or only those whose trip has been over for a week. Check-ins, messages and photos
 * still wait for their user to sign in again, but not for ever: the account may be gone.
 */
export async function dropCopies(which: 'all' | 'over'): Promise<void> {
  const now = new Date();
  await dropTrips((await savedTrips()).filter((s) => which === 'all' || copyIsOver(s.trip, now)));
  const old = (await waitingCheckIns()).filter((i) => waitedTooLong(i, now));
  if (old.length > 0) await dropCheckIns(old.map((i) => i.client_id));
  // One without a time is from a release that kept none.
  const oldPhotos = (await pendingPhotoUploads()).filter(
    (i) => i.at !== undefined && waitedTooLong({ ...i, at: i.at }, now),
  );
  await dropPhotoUploads(oldPhotos.map((i) => i.key));
  await noteOnPhone();
}

/** Notes whether anything is left here, so a page without signal knows whether to look, and every page what still has to go. */
async function noteOnPhone(): Promise<void> {
  const [trips, waiting, photos] = await Promise.all([savedTrips(), waitingCheckIns(), pendingPhotoUploads()]);
  useUiStore.getState().setTripsOnPhone(trips.length + waiting.length + photos.length > 0);
}

/** Photos are heavy: signing out doesn't wait for them longer than this. */
const PHOTOS_MS = 10_000;

/** What of theirs waits on the phone and can still go: what matters most of it, or null when nothing does. */
export async function whatWaits(userId: string): Promise<'check-in' | 'message' | 'photo' | null> {
  const mine = (await waitingCheckIns()).filter((i) => i.user_id === userId && i.refused === null);
  if (mine.length > 0) return mine.every(isMessage) ? 'message' : 'check-in';
  const photos = (await pendingPhotoUploads()).some((i) => i.userId === userId && i.error === null);
  return photos ? 'photo' : null;
}

/**
 * Before signing out: sends what waits. What of theirs didn't go, and signing out would lose; null when nothing. One the site
 * refused doesn't count: it can't go.
 */
export async function stillWaiting(userId: string): Promise<'check-in' | 'message' | 'photo' | null> {
  await sendWaiting(userId);
  const waits = await whatWaits(userId);
  if (waits !== 'photo') return waits;
  await Promise.race([flushPhotoUploads(userId), new Promise((resolve) => setTimeout(resolve, PHOTOS_MS))]);
  // Something may have been tapped while the photos went.
  await sendWaiting(userId);
  return whatWaits(userId);
}

/**
 * After signing out: nothing personal stays on the phone, whatever this page believes is there. But a check-in that still waits
 * was tapped since `stillWaiting` found none, here or in another tab: it stays for when its user signs in again, as "home safe"
 * is never lost without a word. Resolves to whether there is one.
 */
export async function emptyPhone(userId: string): Promise<boolean> {
  const mine = (await waitingCheckIns()).filter((i) => i.user_id === userId);
  const late = mine.filter((i) => i.refused === null && !isMessage(i));
  await dropCheckIns(mine.filter((i) => !late.includes(i)).map((i) => i.client_id));
  const myUploads = (await pendingPhotoUploads()).filter((i) => i.userId === userId);
  await dropPhotoUploads(myUploads.map((i) => i.key));
  tellCheckInNews(null);
  dropUnsent();
  dropTripCaches();
  await dropCopies('all');
  return late.length > 0;
}
