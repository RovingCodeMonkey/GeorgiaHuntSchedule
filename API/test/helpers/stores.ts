import type { HuntFilter, StoredHunt, Stores } from '../../src/domain/stores.js';
import { createStores } from '../../src/infra/db/index.js';

/** A fresh, migrated in-memory database per call. */
export function memoryStores(): Stores {
  return createStores('sqlite::memory:');
}

/** Every stored hunt matching a filter, in id order (tests compare whole sets). */
export async function listAll(stores: Stores, filter: HuntFilter = {}): Promise<StoredHunt[]> {
  const { hunts } = await stores.hunts.searchHunts(filter, {
    limit: 1_000_000,
    sort: [{ key: 'season', descending: false }],
  });
  return [...hunts].sort((a, b) => a.id - b.id);
}
