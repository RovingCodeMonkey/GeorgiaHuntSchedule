/**
 * Shared enrichment that turns `StoredHunt` rows into full `HuntDto` cards (used by `/api/hunts` and `/api/plans/resolve`).
 */
import type { TrophyRule } from '../domain/antlers.js';
import type { StoredHunt, Stores } from '../domain/stores.js';
import { huntAntlers } from '../services/antlers.js';
import { huntNearbyHarvest } from '../services/area-harvest.js';
import { huntsWithExcerpt } from '../services/booklet.js';
import { huntCorps } from '../services/corps.js';
import { huntHogRules } from '../services/feral-hogs.js';
import { huntLandChanges } from '../services/land-changes.js';
import { huntAcorns } from '../services/mast.js';
import { huntNotices } from '../services/notices.js';
import { huntRuts } from '../services/rut.js';
import { toDto, toLandMapDto, type HuntDto } from './dto/hunts.js';

/** Hunts with everything their cards show, in the order given. */
export async function huntDtos(stores: Stores, hunts: readonly StoredHunt[], trophy: TrophyRule): Promise<HuntDto[]> {
  // Nothing found: none of the reads below has anything to add.
  if (hunts.length === 0) return [];
  const landIds = [...new Set(hunts.flatMap((h) => (h.publicLandId === null ? [] : [h.publicLandId])))];
  const [ruts, notices, nearby, acorns, hogRules, excerpts, corps, landChanges, mapTargets, antlers] =
    await Promise.all([
      huntRuts(stores, hunts),
      huntNotices(stores, hunts),
      huntNearbyHarvest(stores, hunts),
      huntAcorns(stores, hunts),
      huntHogRules(stores, hunts),
      huntsWithExcerpt(
        stores,
        hunts.map((h) => h.id),
      ),
      huntCorps(stores, hunts),
      huntLandChanges(stores, hunts),
      stores.publicLands.mapTargets(landIds),
      huntAntlers(stores, hunts, trophy),
    ]);
  return hunts.map((h) =>
    toDto(
      h,
      ruts.get(h.id) ?? null,
      notices.get(h.id) ?? [],
      nearby.get(h.id) ?? null,
      acorns.get(h.id) ?? null,
      hogRules.get(h.id) ?? null,
      excerpts.has(h.id),
      corps.get(h.id) ?? null,
      landChanges.get(h.id) ?? null,
      h.publicLandId === null ? null : toLandMapDto(mapTargets.get(h.publicLandId)),
      antlers.get(h.id) ?? null,
    ),
  );
}
