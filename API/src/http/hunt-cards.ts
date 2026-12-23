import type { SharedMemory } from '../services/hunt-lists.js';
import type { HuntDto } from './routes/hunts.js';

/**
 * The hunts asked for, as the API sends them. A hunt's card says the same to everyone but for its distance, so its JSON
 * is kept (about 1 kB, made when first needed) and the distance is added here. `build` makes the missing ones.
 */
export async function huntCards(
  memory: SharedMemory,
  hunts: readonly { readonly id: number; readonly miles: number | null }[],
  build: (ids: readonly number[]) => Promise<readonly HuntDto[]>,
): Promise<HuntDto[]> {
  const cards = await memory.keep('hunt-cards', () => Promise.resolve(new Map<number, string>()));
  const missing = hunts.filter((h) => !cards.has(h.id)).map((h) => h.id);
  if (missing.length > 0) {
    for (const card of await build(missing)) cards.set(card.id, JSON.stringify({ ...card, distance_miles: null }));
  }
  return hunts.flatMap(({ id, miles }) => {
    const card = cards.get(id);
    return card === undefined ? [] : [{ ...(JSON.parse(card) as HuntDto), distance_miles: miles }];
  });
}
