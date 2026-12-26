/**
 * Weekly orphan sweep comparing stored objects under `photos/` against `trip_photos` and `photo_deletes`.
 * Objects younger than 1 hour are spared so an in-flight upload never races the sweep.
 */
import { basePhotoKey, type PhotoStore } from '../../domain/photos.js';
import type { TripStore } from '../../domain/stores.js';

export const ORPHAN_GRACE_MS = 60 * 60_000;

export async function sweepOrphanPhotos(deps: {
  readonly trips: Pick<TripStore, 'knownPhotoKeys'>;
  readonly photoStore: Pick<PhotoStore, 'listKeys' | 'deleteObject'>;
  readonly now: Date;
  readonly signal?: AbortSignal;
  readonly force?: boolean;
}): Promise<{ readonly scanned: number; readonly deleted: number; readonly skipped: number }> {
  // Run once a week (Sunday UTC) unless forced (tests / manual invocation).
  if (!deps.force && deps.now.getUTCDay() !== 0) {
    return { scanned: 0, deleted: 0, skipped: 1 };
  }
  const known = await deps.trips.knownPhotoKeys();
  const objects = await deps.photoStore.listKeys();
  const cutoff = deps.now.getTime() - ORPHAN_GRACE_MS;
  let deleted = 0;
  for (const obj of objects) {
    if (deps.signal?.aborted) break;
    if (obj.lastModified.getTime() > cutoff) continue;
    if (known.has(basePhotoKey(obj.key))) continue;
    await deps.photoStore.deleteObject(obj.key);
    deleted += 1;
  }
  return { scanned: objects.length, deleted, skipped: 0 };
}
