import type { Stores } from '../domain/stores.js';

const DAY = 24 * 60 * 60_000;

/**
 * True the first time a key is seen in a day: notices go at most once a day for the same key, so a
 * request cancelled and sent again, or an invite repeated, emails the same person once. Kept in the
 * database (`stores.limits`), so a restart or a deploy doesn't send them again.
 */
export async function onceADay(stores: Stores, key: string, now = Date.now()): Promise<boolean> {
  return (await stores.limits.hit(`once:${key}`, 1, DAY, now)) === 0;
}
