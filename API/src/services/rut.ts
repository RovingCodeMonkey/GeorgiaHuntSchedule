/** Deer rut per public land, for search results and the area page (see domain/rut.ts). */
import { rutParts, type LandRut } from '../domain/rut.js';
import type { StoredHunt, Stores } from '../domain/stores.js';

/** Each land's rut parts; lands with no county in the map in use are left out. */
export async function landRuts(stores: Stores, landIds: readonly number[]): Promise<Map<number, LandRut>> {
  if (landIds.length === 0) return new Map();
  const counties = await stores.rut.forLands(landIds);
  return new Map([...counties].map(([id, list]) => [id, { parts: rutParts(list) }]));
}

/** The rut is shown on Deer hunts at a public land only. */
export function rutLandOf(hunt: Pick<StoredHunt, 'animal' | 'publicLandId'>): number | null {
  return hunt.animal.toLowerCase() === 'deer' ? hunt.publicLandId : null;
}

/** Each hunt's rut (null for other animals, hunts without a public land, or lands without rut data). */
export async function huntRuts(stores: Stores, hunts: readonly StoredHunt[]): Promise<Map<number, LandRut | null>> {
  const lands = hunts.map(rutLandOf).filter((id): id is number => id !== null);
  const ruts = await landRuts(stores, lands);
  return new Map(
    hunts.map((h) => {
      const land = rutLandOf(h);
      return [h.id, land === null ? null : (ruts.get(land) ?? null)];
    }),
  );
}
