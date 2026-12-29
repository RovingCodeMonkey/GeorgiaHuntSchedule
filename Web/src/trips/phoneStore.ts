/**
 * What the phone keeps of a user's trips: check-ins, messages and photos waiting for a signal, and copies of the trips that are
 * on or near. The one place personal data is kept offline. In three databases of their own, so that a release, which empties the
 * saved copy of public answers (`app/savedCopy.tsx`), never takes a check-in with it. The service worker uses this file too: no
 * React, no `window`, and nothing that imports them.
 */
import { createStore, delMany, entries, promisifyRequest, set, type UseStore } from 'idb-keyval';
import type { SavedTrip } from './core/waiting';
import type { WaitingCheckIn } from './core/waitingItem';

/** Records in the browser's database, or in the page's memory where the browser refuses one (a private window). */
class Records<T> {
  readonly #open: UseStore;
  /** What the browser wouldn't keep. It goes with the page, which is better than losing it at the tap. */
  readonly #memory = new Map<string, T>();

  constructor(name: string) {
    // Opened at the first use.
    this.#open = createStore(name, 'records');
  }

  async all(): Promise<[string, T][]> {
    const kept = await this.#try(() => entries<string, T>(this.#open));
    return [...(kept ?? []), ...this.#memory];
  }

  async put(key: string, value: T): Promise<void> {
    const kept = await this.#try(async () => {
      await set(key, value, this.#open);
      return true;
    });
    if (kept) this.#memory.delete(key);
    else this.#memory.set(key, value);
  }

  /** Changes a record that is there; one that went meanwhile stays gone. */
  async change(key: string, to: (value: T) => T): Promise<void> {
    const there = this.#memory.get(key);
    if (there !== undefined) {
      this.#memory.set(key, to(there));
      return;
    }
    await this.#try(() =>
      this.#open('readwrite', (records) => {
        const found = records.get(key) as IDBRequest<T | undefined>;
        found.onsuccess = () => {
          if (found.result !== undefined) records.put(to(found.result), key);
        };
        return promisifyRequest(records.transaction);
      }),
    );
  }

  async remove(keys: readonly string[]): Promise<void> {
    for (const key of keys) this.#memory.delete(key);
    await this.#try(() => delMany([...keys], this.#open));
  }

  async #try<R>(run: () => Promise<R>): Promise<R | undefined> {
    if (typeof indexedDB === 'undefined') return undefined;
    try {
      return await run();
    } catch {
      return undefined;
    }
  }
}

const checkIns = new Records<WaitingCheckIn>('ga-hunts-check-ins');
const trips = new Records<SavedTrip>('ga-hunts-trips');

/** Pending shrunk photo blobs waiting to upload sequentially after the message was sent. */
export interface PendingPhotoUpload {
  readonly key: string;
  readonly userId: string;
  readonly tripId: number;
  readonly photoId: number;
  readonly thumb: Blob;
  readonly full: Blob;
  readonly attempts: number;
  readonly error: string | null;
  /** When it was sent (ISO). Missing in one kept by an older release. */
  readonly at?: string;
  /** When it is given up at the latest (ISO, `messageKeptUntil`). Missing in one kept by an older release. */
  readonly until?: string;
}

const photoUploads = new Records<PendingPhotoUpload>('ga-hunts-photo-uploads');

// ---------------------------------------------------------------------------
// Check-ins that wait
// ---------------------------------------------------------------------------

/** All of them, the first tapped first. */
export async function waitingCheckIns(): Promise<WaitingCheckIn[]> {
  const all = await checkIns.all();
  return all.map(([, item]) => item).sort((a, b) => a.at.localeCompare(b.at));
}

export const keepCheckIn = (item: WaitingCheckIn): Promise<void> => checkIns.put(item.client_id, item);
export const changeCheckIn = (id: string, to: (item: WaitingCheckIn) => WaitingCheckIn): Promise<void> =>
  checkIns.change(id, to);
export const dropCheckIns = (ids: readonly string[]): Promise<void> => checkIns.remove(ids);

// ---------------------------------------------------------------------------
// Copies of trips
// ---------------------------------------------------------------------------

const keyOf = (userId: string, tripId: number): string => `${userId}/${String(tripId)}`;

export async function savedTrips(): Promise<SavedTrip[]> {
  return (await trips.all()).map(([, saved]) => saved);
}

export const saveTrip = (saved: SavedTrip): Promise<void> => trips.put(keyOf(saved.user.id, saved.trip.id), saved);
export const dropTrips = (which: readonly SavedTrip[]): Promise<void> =>
  which.length === 0 ? Promise.resolve() : trips.remove(which.map((s) => keyOf(s.user.id, s.trip.id)));

// ---------------------------------------------------------------------------
// Pending photo uploads
// ---------------------------------------------------------------------------

export const photoUploadKey = (tripId: number, photoId: number): string => `${String(tripId)}/${String(photoId)}`;

export async function pendingPhotoUploads(): Promise<PendingPhotoUpload[]> {
  return (await photoUploads.all()).map(([, item]) => item);
}

export const keepPhotoUpload = (item: PendingPhotoUpload): Promise<void> => photoUploads.put(item.key, item);
export const changePhotoUpload = (key: string, to: (item: PendingPhotoUpload) => PendingPhotoUpload): Promise<void> =>
  photoUploads.change(key, to);
export const dropPhotoUploads = (keys: readonly string[]): Promise<void> =>
  keys.length === 0 ? Promise.resolve() : photoUploads.remove(keys);
