/**
 * New and expanded public land (docs/history/2026-12-new-expanded-areas.md). Pure: the rule that finds
 * a change from the hunt years we hold, how long a flag lives, its wording and its Recommended bump.
 *
 * A flag belongs to a land and to the hunt year it first applies to. A hunt in hunt year Y on a land
 * changed in year C has age Y − C: age 0 reads "New" / "Expanded", age 1 "… last season", and from
 * age 2 the flag is gone (owner, Dec 15: both ages match the search chips; the bump halves at age 1).
 */
import { z } from 'zod';

export const LAND_CHANGE_KINDS = ['new', 'expanded'] as const;
export type LandChangeKind = (typeof LAND_CHANGE_KINDS)[number];
export const LandChangeKindSchema = z.enum(LAND_CHANGE_KINDS);

/** How many hunt years a flag lives: the year it applies to and the one after. */
export const LAND_CHANGE_YEARS = 2;

/** The Recommended sort's bump at age 0 (owner, Dec 15: New 1.30, Expanded 1.20). */
export const LAND_CHANGE_BUMP: Readonly<Record<LandChangeKind, number>> = { new: 0.3, expanded: 0.2 };
/** The share of the bump each age keeps: full, then half. */
export const LAND_CHANGE_FADE: readonly number[] = [1, 0.5];

/** A land counts as expanded when the booklet's acres grew by both (owner, Dec 15). */
export const EXPANDED_MIN_SHARE = 0.1;
export const EXPANDED_MIN_ACRES = 100;

/** Where a flag came from: found by the import's rule, or added by staff. */
export const LAND_CHANGE_ORIGINS = ['import', 'staff'] as const;
export type LandChangeOrigin = (typeof LAND_CHANGE_ORIGINS)[number];

/** The acres on a booklet area's info line ("6,870 acres • 229.426.5267"), or null. */
export function acresOf(info: string): number | null {
  const match = /([\d,]+)\s*acres\b/i.exec(info);
  if (!match?.[1]) return null;
  const acres = Number(match[1].replace(/,/g, ''));
  return Number.isFinite(acres) && acres > 0 ? acres : null;
}

/** Whether the acres grew enough to call the land expanded. */
export function isExpansion(before: number, after: number): boolean {
  return after - before >= EXPANDED_MIN_ACRES && after >= before * (1 + EXPANDED_MIN_SHARE);
}

/** What a flag needs to be shown or ranked. */
export interface LandChangeFacts {
  readonly kind: LandChangeKind;
  /** The first hunt year it applies to. */
  readonly season: number;
  readonly acresBefore: number | null;
  readonly acresAfter: number | null;
  readonly note: string | null;
  readonly sourceUrl: string | null;
  /** Set when staff removed the flag: the public never sees it then. */
  readonly dismissedAt: string | null;
}

export interface ActiveLandChange extends LandChangeFacts {
  /** Hunt year − the change's year: 0 or 1. */
  readonly age: 0 | 1;
}

/**
 * The flag a land's hunts carry in `huntYear`: among the land's flags staff haven't removed, the one
 * with the smallest age in 0..1; `new` wins a tie. Null when none is in reach.
 */
export function landChangeFor(changes: readonly LandChangeFacts[], huntYear: number): ActiveLandChange | null {
  let best: ActiveLandChange | null = null;
  for (const change of changes) {
    if (change.dismissedAt !== null) continue;
    const age = huntYear - change.season;
    if (age !== 0 && age !== 1) continue;
    if (!best || age < best.age || (age === best.age && change.kind === 'new' && best.kind !== 'new')) {
      best = { ...change, age };
    }
  }
  return best;
}

/** The Recommended factor for a hunt on a land with this flag: 1.30 / 1.15 (New), 1.20 / 1.10 (Expanded). */
export function freshness(change: Pick<ActiveLandChange, 'kind' | 'age'> | null): number {
  if (!change) return 1;
  return 1 + LAND_CHANGE_BUMP[change.kind] * (LAND_CHANGE_FADE[change.age] ?? 0);
}

/** The badge's words: "New", "Expanded", "New last season", "Expanded last season". */
export function landChangeLabel(change: Pick<ActiveLandChange, 'kind' | 'age'>): string {
  const word = change.kind === 'new' ? 'New' : 'Expanded';
  return change.age === 0 ? word : `${word} last season`;
}

/** The search chips' words. */
export const LAND_CHANGE_CHIPS: Readonly<Record<LandChangeKind, string>> = {
  new: 'New area',
  expanded: 'Expanded area',
};

// ---------------------------------------------------------------------------
// Finding changes in the hunt years we hold
// ---------------------------------------------------------------------------

/** A public land with hunts in one hunt year. */
export interface LandInYear {
  readonly landId: number;
  /** The land's `areaKey`, to tell a VPA that became a WMA from a new land. */
  readonly key: string;
  /** Location types of its hunts that year (VPA, WMA …). */
  readonly locationTypes: readonly string[];
  /** The booklet's acres for its listings that year, added up; null when none prints them. */
  readonly acres: number | null;
}

export interface HuntYearLands {
  readonly season: number;
  readonly lands: readonly LandInYear[];
  /**
   * Lands staff tied to this year's listings with a place alias (a listing under an older name): they
   * count as held this year, so a renamed land isn't new the next.
   */
  readonly aliased: readonly number[];
}

export interface DetectedLandChange {
  readonly landId: number;
  readonly season: number;
  readonly kind: LandChangeKind;
  readonly acresBefore: number | null;
  readonly acresAfter: number | null;
}

export interface LandChangeSkip {
  readonly landId: number;
  readonly season: number;
  readonly reason: 'vpa-to-wma';
}

const VPA = 'VPA';
const WMA = 'WMA';

/** A land name's key without its trailing VPA or WMA ("TALLAPOOSA RIVER"). */
function baseKey(key: string): string {
  return key.replace(/\s+(VPA|WMA)$/, '');
}

/**
 * The rule (plan section 3), over every hunt year held, oldest first. The first year held flags
 * nothing (there is nothing to compare it with).
 * - **New:** a land with hunts this year and none (nor an alias) in any earlier year held.
 * - **Never flagged, VPA → WMA** (owner, Dec 8): a land whose previous year was a VPA and is now a WMA,
 *   or a new land whose name matches an earlier VPA's once the suffix is dropped, gets no flag that year.
 * - **Expanded:** the booklet's acres grew by 10% and 100 acres over the previous year held.
 */
export function detectLandChanges(years: readonly HuntYearLands[]): {
  readonly changes: DetectedLandChange[];
  readonly skipped: LandChangeSkip[];
} {
  const ordered = [...years].sort((a, b) => a.season - b.season);
  const changes: DetectedLandChange[] = [];
  const skipped: LandChangeSkip[] = [];
  const held = new Set<number>();
  const vpaKeys = new Set<string>();
  let previous: Map<number, LandInYear> | null = null;
  for (const year of ordered) {
    const current = new Map(year.lands.map((land) => [land.landId, land]));
    if (previous) {
      for (const land of year.lands) {
        const before = previous.get(land.landId);
        const isWma = land.locationTypes.includes(WMA) && !land.locationTypes.includes(VPA);
        if (!held.has(land.landId)) {
          if (isWma && vpaKeys.has(baseKey(land.key))) {
            skipped.push({ landId: land.landId, season: year.season, reason: 'vpa-to-wma' });
          } else {
            changes.push({
              landId: land.landId,
              season: year.season,
              kind: 'new',
              acresBefore: null,
              acresAfter: land.acres,
            });
          }
          continue;
        }
        if (before?.locationTypes.includes(VPA) && isWma) {
          skipped.push({ landId: land.landId, season: year.season, reason: 'vpa-to-wma' });
          continue;
        }
        if (before?.acres != null && land.acres !== null && isExpansion(before.acres, land.acres)) {
          changes.push({
            landId: land.landId,
            season: year.season,
            kind: 'expanded',
            acresBefore: before.acres,
            acresAfter: land.acres,
          });
        }
      }
    }
    for (const land of year.lands) {
      held.add(land.landId);
      if (land.locationTypes.includes(VPA)) vpaKeys.add(baseKey(land.key));
    }
    for (const id of year.aliased) held.add(id);
    previous = current;
  }
  return { changes, skipped };
}

// ---------------------------------------------------------------------------
// Seed file: staff's part (seed/land-changes.json)
// ---------------------------------------------------------------------------

export const LAND_CHANGES_SEED_FORMAT = 1;

const webUrl = z.url({ protocol: /^https?$/ });

/**
 * What staff did, kept in git: flags they added (`added`, with `dismissed` when they later removed
 * one) and import flags they removed (`dismissed`). Lands by name (matched on their name key). Import
 * flags themselves are never in the file: they are worked out from the hunt years at start-up.
 */
export const LandChangesSeedSchema = z.object({
  format: z.literal(LAND_CHANGES_SEED_FORMAT),
  added: z.array(
    z.object({
      land: z.string().min(1),
      season: z.number().int().min(2000).max(2100),
      kind: LandChangeKindSchema,
      acres_before: z.number().int().positive().nullable(),
      acres_after: z.number().int().positive().nullable(),
      note: z.string().max(300).nullable(),
      source_url: webUrl.nullable(),
      dismissed: z.boolean(),
    }),
  ),
  dismissed: z.array(
    z.object({
      land: z.string().min(1),
      season: z.number().int().min(2000).max(2100),
      kind: LandChangeKindSchema,
    }),
  ),
});
export type LandChangesSeed = z.infer<typeof LandChangesSeedSchema>;

/** `POST /api/admin/land-changes`: a flag staff add by hand (from a press release or DNR's rule). */
export const LandChangeAddSchema = z.object({
  public_land_id: z.number().int().positive(),
  season: z.number().int().min(2000).max(2100),
  kind: LandChangeKindSchema,
  acres_before: z.number().int().positive().nullable().default(null),
  acres_after: z.number().int().positive().nullable().default(null),
  note: z
    .string()
    .trim()
    .max(300)
    .nullable()
    .default(null)
    .transform((v) => (v === '' ? null : v)),
  source_url: webUrl.nullable().default(null),
});
export type LandChangeAdd = z.infer<typeof LandChangeAddSchema>;
