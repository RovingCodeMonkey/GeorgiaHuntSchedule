/**
 * New and expanded land (docs/history/2026-12-new-expanded-areas.md): the rule run over the hunt years
 * held, the seed file of staff's part, and what search, area pages and staff read.
 *
 * The rule (`detectLandChanges`, domain/land-changes.ts) reads every hunt year's places from the
 * database and the booklet listings' acres from their stored excerpts (the info line under each
 * area's name), so it needs no PDF. It runs after every booklet import and at start-up; staff remove
 * a wrong flag and add ones the booklet can't show (a press release).
 */
import {
  acresOf,
  detectLandChanges,
  landChangeFor,
  landChangeLabel,
  type ActiveLandChange,
  type HuntYearLands,
  type LandChangeKind,
  type LandChangeOrigin,
  type LandChangesSeed,
  type LandInYear,
} from '../domain/land-changes.js';
import type { LandChangeSeedFiles } from '../domain/seed.js';
import type { StoredLandChange, Stores } from '../domain/stores.js';
import type { Logger } from '../lib/logger.js';
import { areaKey } from '../parser/text.js';

/** A hunt's land flag, as search and map responses carry it. */
export interface LandChangeDto {
  readonly kind: LandChangeKind;
  /** The first hunt year the change applies to. */
  readonly season: number;
  /** The hunt's year − `season`: 0 ("New") or 1 ("New last season"). */
  readonly age: 0 | 1;
  /** "New", "Expanded", "New last season", "Expanded last season". */
  readonly label: string;
  readonly acres_before: number | null;
  readonly acres_after: number | null;
  readonly note: string | null;
  readonly source_url: string | null;
}

/** A land's flag on the area page (every one staff haven't removed; the page picks by its season). */
export interface LandChangeRowDto {
  readonly kind: LandChangeKind;
  readonly season: number;
  readonly acres_before: number | null;
  readonly acres_after: number | null;
  readonly note: string | null;
  readonly source_url: string | null;
}

/** A flag as staff see it (`/api/admin/land-changes`). */
export interface AdminLandChangeDto extends LandChangeRowDto {
  readonly id: number;
  readonly public_land_id: number;
  readonly land_name: string;
  readonly origin: LandChangeOrigin;
  readonly dismissed_at: string | null;
  readonly dismissed_by: string | null;
  readonly reviewed_at: string | null;
  readonly created_at: string;
  readonly version: number;
}

export function toLandChangeDto(change: ActiveLandChange): LandChangeDto {
  return {
    kind: change.kind,
    season: change.season,
    age: change.age,
    label: landChangeLabel(change),
    acres_before: change.acresBefore,
    acres_after: change.acresAfter,
    note: change.note,
    source_url: change.sourceUrl,
  };
}

export function toLandChangeRowDto(change: StoredLandChange): LandChangeRowDto {
  return {
    kind: change.kind,
    season: change.season,
    acres_before: change.acresBefore,
    acres_after: change.acresAfter,
    note: change.note,
    source_url: change.sourceUrl,
  };
}

export function toAdminLandChangeDto(change: StoredLandChange): AdminLandChangeDto {
  return {
    ...toLandChangeRowDto(change),
    id: change.id,
    public_land_id: change.publicLandId,
    land_name: change.landName,
    origin: change.origin,
    dismissed_at: change.dismissedAt,
    dismissed_by: change.dismissedBy,
    reviewed_at: change.reviewedAt,
    created_at: change.createdAt,
    version: change.version,
  };
}

type LandChangeStores = Pick<Stores, 'landChanges' | 'aliases'>;

/** The rule's input from the database: each hunt year's lands, their acres and the aliased ones. */
export async function landChangeYears(stores: LandChangeStores): Promise<HuntYearLands[]> {
  const [{ places, listings }, aliases] = await Promise.all([stores.landChanges.ruleInputs(), stores.aliases.list()]);
  const aliasLand = new Map<string, number>();
  for (const alias of aliases) {
    if (alias.publicLandId !== null && !alias.ignore) aliasLand.set(areaKey(alias.sourceName), alias.publicLandId);
  }

  interface Year {
    readonly lands: Map<number, { key: string; types: Set<string>; acres: number | null }>;
    readonly names: Map<string, number>;
    readonly aliased: Set<number>;
  }
  const years = new Map<number, Year>();
  const yearOf = (season: number): Year => {
    let year = years.get(season);
    if (!year) {
      year = { lands: new Map(), names: new Map(), aliased: new Set() };
      years.set(season, year);
    }
    return year;
  };
  for (const place of places) {
    const year = yearOf(place.season);
    const aliased = aliasLand.get(areaKey(place.locationName));
    if (aliased !== undefined && aliased !== place.landId) year.aliased.add(aliased);
    if (place.landId === null || place.landKey === null) continue;
    year.names.set(place.locationName, place.landId);
    const land = year.lands.get(place.landId) ?? { key: place.landKey, types: new Set(), acres: null };
    land.types.add(place.locationType);
    year.lands.set(place.landId, land);
  }
  for (const listing of listings) {
    const year = years.get(listing.season);
    const landId = year?.names.get(listing.name);
    const acres = listing.info === null ? null : acresOf(listing.info);
    if (!year || landId === undefined || acres === null) continue;
    const land = year.lands.get(landId);
    if (land) land.acres = (land.acres ?? 0) + acres;
  }
  return [...years]
    .sort(([a], [b]) => a - b)
    .map(([season, year]) => ({
      season,
      lands: [...year.lands].map(([landId, land]): LandInYear => ({
        landId,
        key: land.key,
        locationTypes: [...land.types].sort(),
        acres: land.acres,
      })),
      aliased: [...year.aliased],
    }));
}

/** Runs the rule over every hunt year held and makes the import flags what it found. */
export async function findLandChanges(
  stores: LandChangeStores,
  logger?: Logger,
): Promise<{ readonly found: number; readonly added: number; readonly removed: number }> {
  const years = await landChangeYears(stores);
  const { changes, skipped } = detectLandChanges(years);
  const { added, removed } = await stores.landChanges.replaceFound(changes);
  if (logger && skipped.length > 0) {
    const keys = new Map(years.flatMap((y) => y.lands.map((l) => [l.landId, l.key] as const)));
    logger.info('land flags: VPAs that became WMAs are not flagged', {
      lands: skipped.map((s) => `${keys.get(s.landId) ?? String(s.landId)} (${String(s.season)})`),
    });
  }
  if (added > 0 || removed > 0) logger?.info('land flags found', { found: changes.length, added, removed });
  return { found: changes.length, added, removed };
}

/**
 * Start-up: staff's part from the committed file when the database has none (a fresh clone keeps
 * the owner's removals and additions), then the rule over the hunt years held.
 */
export async function syncLandChanges(
  stores: LandChangeStores,
  seeds: LandChangeSeedFiles,
  logger: Logger,
): Promise<void> {
  if (!(await stores.landChanges.hasStaffState())) {
    const seed = await seeds.read();
    if (seed && (seed.added.length > 0 || seed.dismissed.length > 0)) {
      const { unknownLands } = await stores.landChanges.applyStaffState({
        added: seed.added.map((f) => ({
          landKey: areaKey(f.land),
          landName: f.land,
          season: f.season,
          kind: f.kind,
          acresBefore: f.acres_before,
          acresAfter: f.acres_after,
          note: f.note,
          sourceUrl: f.source_url,
          dismissed: f.dismissed,
        })),
        dismissed: seed.dismissed.map((f) => ({
          landKey: areaKey(f.land),
          landName: f.land,
          season: f.season,
          kind: f.kind,
        })),
      });
      if (unknownLands.length > 0) logger.warn('land flags for unknown lands', { lands: unknownLands });
    }
  }
  await findLandChanges(stores, logger);
}

/** Staff's part of the flags as the seed file holds it. */
export async function landChangesSeed(stores: Pick<Stores, 'landChanges'>): Promise<LandChangesSeed> {
  const state = await stores.landChanges.staffState();
  return {
    format: 1,
    added: state.added.map((f) => ({
      land: f.landName,
      season: f.season,
      kind: f.kind,
      acres_before: f.acresBefore,
      acres_after: f.acresAfter,
      note: f.note,
      source_url: f.sourceUrl,
      dismissed: f.dismissed,
    })),
    dismissed: state.dismissed.map((f) => ({ land: f.landName, season: f.season, kind: f.kind })),
  };
}

/** Writes staff's part to the seed file. Returns the path. */
export async function exportLandChanges(
  stores: Pick<Stores, 'landChanges'>,
  seeds: LandChangeSeedFiles,
): Promise<string> {
  return seeds.write(await landChangesSeed(stores));
}

/** hunt id → the flag its land carries in the hunt's year (hunts without one are left out). */
export async function huntLandChanges(
  stores: Pick<Stores, 'landChanges'>,
  hunts: readonly { readonly id: number; readonly publicLandId: number | null; readonly seasonStartYear: number }[],
): Promise<Map<number, LandChangeDto>> {
  const landIds = hunts.flatMap((h) => (h.publicLandId === null ? [] : [h.publicLandId]));
  const out = new Map<number, LandChangeDto>();
  if (landIds.length === 0) return out;
  const byLand = await stores.landChanges.forLands(landIds);
  for (const hunt of hunts) {
    if (hunt.publicLandId === null) continue;
    const change = landChangeFor(byLand.get(hunt.publicLandId) ?? [], hunt.seasonStartYear);
    if (change) out.set(hunt.id, toLandChangeDto(change));
  }
  return out;
}

/** A land's flags for the area page: every one staff haven't removed, newest first. */
export async function landChangeRows(stores: Pick<Stores, 'landChanges'>, landId: number): Promise<LandChangeRowDto[]> {
  const changes = (await stores.landChanges.forLands([landId])).get(landId) ?? [];
  return changes.filter((c) => c.dismissedAt === null).map(toLandChangeRowDto);
}
