import type { BookletProfile } from '../config/profile.js';
import type { LocationInfo } from '../domain/location.js';
import type { PublicLandInput, PublicLandStore } from '../domain/stores.js';
import type { Logger } from '../lib/logger.js';
import { normalizeHeader, toTitleCase } from '../parser/text.js';

/** Locations-file rows → public lands (display-cased names, type from the name's suffix). */
export function toPublicLandInputs(locations: readonly LocationInfo[], profile: BookletProfile): PublicLandInput[] {
  return locations.map((l) => ({
    name: toTitleCase(l.name, profile.listings.acronyms),
    locationType: profile.locationSuffixes.find((s) => s.pattern.test(normalizeHeader(l.name)))?.type ?? null,
    zones: l.zones,
    counties: l.counties,
    position: l.position,
  }));
}

/** Loads public lands into an empty table (first run); an existing table is left alone. */
export async function seedPublicLandsIfEmpty(
  store: PublicLandStore,
  readLocations: () => Promise<readonly LocationInfo[]>,
  profile: BookletProfile,
  logger: Logger,
): Promise<void> {
  if ((await store.count()) > 0) return;
  const locations = await readLocations();
  if (locations.length === 0) {
    logger.warn('no public lands to seed; state seasons will resolve statewide only');
    return;
  }
  const result = await store.upsertLands(toPublicLandInputs(locations, profile));
  logger.info('public lands seeded', result);
}
