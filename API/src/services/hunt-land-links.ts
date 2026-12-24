/**
 * Booklet listings → public lands (`buildLocationIndex`), and linking them again when the rule
 * changes. A booklet import links its records as it stores them; this module also relinks what is
 * already stored and the committed hunt seeds, so a better rule reaches every hunt year without
 * extracting the booklets again.
 */
import type { BookletProfile } from '../config/profile.js';
import type { LocationType } from '../domain/hunt.js';
import type { LocationIndex, LocationInfo } from '../domain/location.js';
import type { HuntLandRelink, HuntLandRelinkSummary, Stores } from '../domain/stores.js';
import type { Logger } from '../lib/logger.js';
import { relinkHarvestStats } from './harvest-stats.js';
import { buildLocationIndex } from './locations.js';

/**
 * Bump whenever `buildLocationIndex` or the profile's `landLinks` change which land a listing gets:
 * start-up then relinks every stored booklet row once (`syncHuntLandLinks`).
 */
export const LAND_LINK_VERSION = '2026-12-15.2';

/** Location types that can match a public land. */
const PUBLIC_LAND_TYPES: ReadonlySet<LocationType> = new Set(['WMA', 'PFA', 'VPA', 'State Park', 'Federal Land']);

/** The land a booklet listing links to, or null (statewide and zone listings never link). */
function landOf(index: LocationIndex, locationType: LocationType, locationName: string): LocationInfo | null {
  return PUBLIC_LAND_TYPES.has(locationType) ? index.find(locationName, locationType) : null;
}

/** The key of the land a booklet listing links to, or null. */
export function landKeyOf(index: LocationIndex, locationType: LocationType, locationName: string): string | null {
  return landOf(index, locationType, locationName)?.key ?? null;
}

/** One listing whose land changes. */
export interface LandLinkChange {
  readonly seasonStartYear: number;
  readonly locationType: LocationType;
  readonly locationName: string;
  readonly before: string | null;
  readonly after: string | null;
}

/** One listing whose counties change. */
export interface LandCountiesChange {
  readonly seasonStartYear: number;
  readonly locationType: LocationType;
  readonly locationName: string;
  readonly before: readonly string[];
  readonly after: readonly string[];
}

interface LinkedRecord {
  readonly location_type: LocationType;
  readonly location_name: string;
  readonly counties: readonly string[];
  readonly publicLandKey: string | null;
}

/**
 * A hunt year's records with their lands, and those lands' counties, worked out again (`relink-lands`
 * rewrites the seeds with them), and the listings that changed. The booklet prints no counties for a
 * place, so an import gives its hunts the land's (`resolveStateSeasons`); a relink must too, or the
 * seeds differ from a re-import. Staff rows keep theirs: staff may set a land by hand.
 */
export function relinkRecords<R extends LinkedRecord & { readonly origin?: string }>(
  seasonStartYear: number,
  records: readonly R[],
  index: LocationIndex,
): { readonly records: R[]; readonly changes: LandLinkChange[]; readonly countyChanges: LandCountiesChange[] } {
  const changes = new Map<string, LandLinkChange>();
  const countyChanges = new Map<string, LandCountiesChange>();
  const out = records.map((r) => {
    if (r.origin === 'manual' || !PUBLIC_LAND_TYPES.has(r.location_type)) return r;
    const land = index.find(r.location_name, r.location_type);
    const after = land?.key ?? null;
    const counties = [...(land?.counties ?? [])].sort(); // in the order the database exports them
    const moved = after !== r.publicLandKey;
    const recounted = counties.join() !== r.counties.join();
    if (!moved && !recounted) return r;
    const listing = { seasonStartYear, locationType: r.location_type, locationName: r.location_name };
    const id = `${r.location_type}\u0000${r.location_name}`;
    if (moved) changes.set(`${id}\u0000${String(r.publicLandKey)}`, { ...listing, before: r.publicLandKey, after });
    if (recounted) {
      countyChanges.set(`${id}\u0000${r.counties.join()}`, { ...listing, before: r.counties, after: counties });
    }
    return { ...r, counties, publicLandKey: after };
  });
  return { records: out, changes: [...changes.values()], countyChanges: [...countyChanges.values()] };
}

/** Relinks every stored booklet row from its location name and the stored lands. */
export async function relinkStoredHunts(
  stores: Stores,
  profile: BookletProfile,
): Promise<{ readonly changes: LandLinkChange[]; readonly summary: HuntLandRelinkSummary }> {
  const index = buildLocationIndex(await stores.publicLands.list(), profile.landLinks);
  const changes: LandLinkChange[] = [];
  const relinks: HuntLandRelink[] = [];
  for (const link of await stores.hunts.landLinks()) {
    const land = landOf(index, link.locationType, link.locationName);
    const after = land?.key ?? null;
    if (after === link.publicLandKey) continue;
    changes.push({ ...link, before: link.publicLandKey, after });
    relinks.push({
      seasonStartYear: link.seasonStartYear,
      locationType: link.locationType,
      locationName: link.locationName,
      publicLandKey: after,
      counties: land?.counties ?? [],
    });
  }
  const summary =
    relinks.length === 0 ? { rows: 0, landIds: [], seasons: [] } : await stores.hunts.relinkLands(relinks);
  // Harvest statistics are linked to hunts by place: a hunt that moved land may now match others.
  for (const season of summary.seasons) await relinkHarvestStats(stores, season);
  return { changes, summary };
}

/**
 * Start-up: relinks the stored booklet rows once per `LAND_LINK_VERSION` (seed files only load
 * hunt years a database lacks, so a better rule would otherwise never reach it). Returns the hunt
 * years whose links changed: their feral hog rows need rebuilding.
 */
export async function syncHuntLandLinks(
  stores: Stores,
  profile: BookletProfile,
  logger: Logger,
): Promise<readonly number[]> {
  if ((await stores.hunts.landLinkVersion()) === LAND_LINK_VERSION) return [];
  const { changes, summary } = await relinkStoredHunts(stores, profile);
  await stores.hunts.setLandLinkVersion(LAND_LINK_VERSION);
  if (summary.rows > 0) {
    logger.info('relinked hunts to public lands', {
      rows: summary.rows,
      listings: changes.length,
      seasons: summary.seasons,
    });
  }
  return summary.seasons;
}
