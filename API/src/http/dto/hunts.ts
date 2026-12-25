/**
 * DTO interfaces and pure mappers for `/api/hunts` responses (snake_case like the import records).
 */
import type { BookletProfile } from '../../config/profile.js';
import type { HuntAntlers } from '../../domain/antlers.js';
import type { AnimalIconKey, CalendarSpan } from '../../domain/calendar.js';
import type { HuntCorpsDto } from '../../domain/corps.js';
import type { NearbyHarvest } from '../../domain/county-harvest.js';
import type { HogRuleDto } from '../../domain/feral-hogs.js';
import type { LocationType } from '../../domain/hunt.js';
import type { LandChangeKind } from '../../domain/land-changes.js';
import type { HuntAcornsDto } from '../../domain/mast.js';
import type { PlaceNotice } from '../../domain/notices.js';
import { quickFilterIconName, type QuickFilter } from '../../domain/quick-filters.js';
import type { LandRut } from '../../domain/rut.js';
import type { SeasonOverview, SeasonRun } from '../../domain/season-overview.js';
import type { SeasonDates } from '../../domain/season-phase.js';
import type { FirstOpening, RegulationsInfo } from '../../domain/season-words.js';
import type { FilterOptions, HuntCluster, LandMapTarget, StoredHunt } from '../../domain/stores.js';
import { animalIcon } from '../../domain/calendar.js';
import type { LandChangeDto } from '../../services/land-changes.js';

/** One hunt as returned by the API (snake_case like the import records). */
export interface HuntDto {
  readonly id: number;
  readonly season_start_year: number;
  readonly import_id: number;
  readonly public_land_id: number | null;
  readonly location_type: LocationType;
  readonly location_name: string;
  readonly counties: readonly string[];
  readonly animal: string;
  readonly weapon_type: string;
  readonly start_date: string | null;
  readonly end_date: string | null;
  /** Canonical tags ("Quota", "Youth"…). */
  readonly specifications: readonly string[];
  /** Full text including derived details ("Quota: 30", "Days: Wed, Sat"). */
  readonly specifications_text: string;
  readonly bag_limit_notes: string;
  readonly source_page: number;
  readonly source_text: string;
  /** Miles from the search point; null without a distance search. */
  readonly distance_miles: number | null;
  /**
   * Check-in results of earlier seasons (all null when none match): the latest matching season
   * (`last_season`, usually the one before the hunt's), its hunters, harvest and success
   * (harvest ÷ hunters, 0–1), and a success rate over every matching earlier season weighted
   * toward recent ones (`avg_success`, over `avg_seasons` seasons since `avg_first_season`).
   */
  readonly last_season: number | null;
  readonly last_hunters: number | null;
  readonly last_harvest: number | null;
  readonly last_success: number | null;
  readonly avg_success: number | null;
  readonly avg_seasons: number | null;
  readonly avg_first_season: number | null;
  /**
   * Deer rut at the hunt's public land: one part per peak week of its counties (see `RutPart`).
   * Null for other animals, hunts without a public land, and lands without rut data. Stage dates
   * come from `rutStages` (`@ga-hunts/api/rut`) with the hunt year.
   */
  readonly rut: LandRut | null;
  /**
   * County-wide rules over the hunt's place (today `cwd`: Georgia DNR's CWD Management Area, Deer
   * hunts only), with the counties concerned; empty when none. The place's counties are its
   * land's, else those the hunt lists, else its zone's; a Statewide hunt covers every county.
   */
  readonly notices: readonly PlaceNotice[];
  /**
   * Harvest around the hunt's public land (Bear and Turkey hunts only, told apart by `animal`; null
   * otherwise or without figures): its counties' levels, DNR's WMA rows for the land, bear's zone
   * total, turkey's brood survey. Never a chance of success.
   */
  readonly nearby_harvest: NearbyHarvest | null;
  /**
   * DNR's acorn survey on the hunt's public land in the hunt's own year: total oak per survey route
   * (the land's own, or a region route over its counties). Bear hunts only; null otherwise, without
   * a route, or in a year without a survey.
   */
  readonly acorns: HuntAcornsDto | null;
  /**
   * A generated feral hog hunt (`domain/feral-hogs.ts`): the land's seasons it follows, in date
   * order. Null on every other hunt.
   */
  readonly hog_rule: HogRuleDto | null;
  /**
   * The booklet's own entry for this hunt (its listing or table) is stored: `GET /api/hunts/:id/booklet`
   * returns it. False for staff-added and rule-made hunts and years without excerpts.
   */
  readonly has_excerpt: boolean;
  /**
   * The Corps of Engineers project whose lake the hunt is at (`domain/corps.ts`): permit, rules in
   * brief, contact; `rule_made` when the site made the hunt from the project's rules and Georgia's
   * seasons (`origin` `corps-rule`). Null at every other place.
   */
  readonly corps: HuntCorpsDto | null;
  /**
   * The hunt's land is flagged New or Expanded for this hunt year or the one before
   * (`domain/land-changes.ts`); null otherwise.
   */
  readonly land_change: LandChangeDto | null;
  /**
   * Where the card's Google Maps and onX links point (`PublicLandStore.mapTargets`): the land's
   * access point where trusted (the area page's Directions rule), else its map pin, rounded to 5
   * decimals; with the box around its outline (west, south, east, north) for onX to fit, null without
   * one. Null when the hunt has no public land or the land has no point.
   */
  readonly land_map: HuntLandMapDto | null;
  /**
   * The best buck on record at the hunt's land and the highest county record (`domain/antlers.ts`;
   * Deer hunts on public land with a score, else null). `kind` `parent` and `estimate` are guesses.
   */
  readonly antlers: HuntAntlersDto | null;
  /**
   * The history counting bucks only (seasons with a buck count; does never count): the latest matching
   * season and the weighted rate. Null without buck history, as for every animal but Deer.
   */
  readonly buck_history: BuckHistoryDto | null;
}

/** `HuntDto.antlers`. */
export type HuntAntlersDto = Pick<HuntAntlers, 'score_eighths' | 'kind' | 'non_typical' | 'method' | 'county'>;

/** `HuntDto.buck_history`. */
export interface BuckHistoryDto {
  readonly last_season: number;
  readonly last_hunters: number;
  readonly last_harvest: number;
  readonly avg_success: number | null;
  readonly avg_seasons: number;
}

/** `HuntDto.land_map`: a land's target for outside map apps. */
export interface HuntLandMapDto {
  readonly lat: number;
  readonly lon: number;
  readonly bounds: readonly [number, number, number, number] | null;
}

/**
 * Matching hunts of one animal and weapon covering the same days of the week shown: one bar of the
 * season calendar. Kept apart by whether they open on `from` and close on `to`.
 */
export interface CalendarSpanDto {
  /** The animal, or the group's label when the search picked a whole group (`animal_group`). */
  readonly animal: string;
  /** That group's key when `animal` is its label; else null. */
  readonly group: string | null;
  /** The animals of the span's hunts, sorted. */
  readonly animals: readonly string[];
  readonly weapon_type: string;
  /** The animal's (or group label's) icon (the profile's `animalIcons`, default `paw`). */
  readonly icon: AnimalIconKey;
  /** First and last day of the bar in the week (inclusive). */
  readonly from: string;
  readonly to: string;
  /** `from` is these hunts' opening day. */
  readonly opens: boolean;
  /** `to` is these hunts' closing day. */
  readonly closes: boolean;
  /** Earliest opening of these hunts (= `from` when `opens`). */
  readonly first_open: string;
  /** Latest closing of these hunts (= `to` when `closes`). */
  readonly last_close: string;
  /** Earliest closing (= `last_close` when they all close the same day): "until Oct 10 – Jan 15". */
  readonly first_close: string;
  /** Distinct location names. */
  readonly areas: number;
  readonly hunts: number;
  /** Every location name, sorted (the Web lists the first few and expands the rest). */
  readonly names: readonly string[];
}

/** One header quick filter (the profile's `quickFilters`): what its button searches and shows. */
export interface QuickFilterEntryDto {
  readonly key: string;
  readonly label: string;
  /** Exactly one of `animal` (the booklet's name) and `group` (an `animal_group` key) is set. */
  readonly animal: string | null;
  readonly group: string | null;
  readonly icon: AnimalIconKey;
}

/** A quick filter and how many hunts its search would find (0 included: the Web decides what to hide). */
export interface QuickFilterDto extends QuickFilterEntryDto {
  readonly hunt_count: number;
}

export interface QuickFiltersResponse {
  /** Every profile entry, in the profile's order. */
  readonly quick_filters: readonly QuickFilterDto[];
}

export interface CalendarResponse {
  /**
   * Animals by most hunts this week; within one, by first day, last day, weapon in the booklet's order
   * (`FilterOptions.weaponOrder`), then most areas.
   */
  readonly spans: readonly CalendarSpanDto[];
  /** Matching hunts without published dates. */
  readonly undated: number;
  /** The first day after the window on which a matching hunt opens, or null. */
  readonly next_open: string | null;
}

/** One day of the month grid: matching hunts open that day, and those opening and closing on it. */
export interface CalendarDayDto {
  readonly date: string;
  readonly open: number;
  readonly opens: number;
  readonly closes: number;
}

export interface CalendarMonthResponse {
  /** Every day of the window asked for, in order (0s included). */
  readonly days: readonly CalendarDayDto[];
  /** Matching hunts without published dates. */
  readonly undated: number;
  /** The first day after the window on which a matching hunt opens, or null. */
  readonly next_open: string | null;
}

/** One month of the month rail: matching hunts open on some day of it, and those opening in it. */
export interface CalendarMonthDto {
  /** `YYYY-MM`. */
  readonly month: string;
  readonly open: number;
  readonly opens: number;
}

/** One run of days asked for and how many matching hunts the List would show for it. */
export interface CalendarRangeDto {
  readonly from: string;
  readonly to: string;
  readonly hunts: number;
}

export interface CalendarRangesResponse {
  /** The runs asked for, in the order asked. */
  readonly ranges: readonly CalendarRangeDto[];
}

export interface CalendarMonthsResponse {
  /** August to May of the hunt year asked for, in order (0s included). */
  readonly months: readonly CalendarMonthDto[];
}

/** Hunts of one picked animal group at one place, on the same dates, with the same weapon and tags. */
export interface HuntClusterDto {
  /** The group's key and label; null for a hunt matched as a lone animal (a cluster of one). */
  readonly group: string | null;
  readonly label: string | null;
  /** Its hunts (all in `hunts`), in the search's order. */
  readonly hunt_ids: readonly number[];
}

/** GET /api/hunts/filters: the options present, plus the booklet's main weapons in the calendar's order. */
export interface FilterOptionsResponse extends FilterOptions {
  /** The weapons the calendar colours, in order (Archery, Primitive Weapons, Firearms); others share a colour. */
  readonly weaponOrder: readonly string[];
  /** The animals the `recommended` sort rates; the Web offers it only when every animal searched is one. */
  readonly recommendAnimals: readonly string[];
  /** The header's quick filters, in order, without counts (the Web shows them all when the counts fail). */
  readonly quickFilters: readonly QuickFilterEntryDto[];
  /** The animals with antler scores: the Web offers the trophy sorts when only they are searched. */
  readonly trophyAnimals: readonly string[];
  /**
   * The land flags a `land_change` search can find in the (first) hunt year asked for, on the public
   * side only: lands with hunts that year flagged then or the year before. Empty on the statewide side.
   */
  readonly landChanges: readonly LandChangeKind[];
  /** The visit counter's origin (`Web/src/stats/`); null when nothing is counted. */
  readonly statsUrl: string | null;
  /** The public `/mcp` endpoint URL for AI assistants; null while `ASSISTANTS` is off. */
  readonly assistantUrl: string | null;
  /** Where visitors write to (`CONTACT_EMAIL`); null: the pages show no address. */
  readonly contactEmail: string | null;
  /**
   * The latest hunt year's first opening and last closing on public land, whatever year and side were asked for: the
   * Web tells by them whether anything is open. Null before any booklet is imported.
   */
  readonly latestDates: SeasonDates | null;
  /** When the next booklet usually comes out, and the state's page about its regulations. */
  readonly regulations: RegulationsInfo;
}

/** One header button's animal or group in the latest hunt year (`domain/season-overview.ts`). */
export interface SeasonOverviewRowDto extends QuickFilterEntryDto {
  readonly areas: number;
  readonly runs: readonly SeasonRun[];
  readonly from: string;
  readonly to: string;
  readonly opening: { readonly names: readonly string[]; readonly areas: number };
}

export interface SeasonOverviewDto {
  readonly dates: SeasonDates;
  readonly first: FirstOpening;
  /** In the order of the header's buttons; an animal without dated hunts has none. */
  readonly rows: readonly SeasonOverviewRowDto[];
}

export interface SeasonOverviewResponse {
  /** Null before any booklet is imported. */
  readonly overview: SeasonOverviewDto | null;
}

export interface HuntSearchResponse {
  /** Matching results before paging: clusters when the search picked an animal group, else hunts. */
  readonly total: number;
  /** Matching hunts before paging (equals `total` without clusters). */
  readonly hunt_total: number;
  readonly limit: number;
  readonly offset: number;
  /** One page of clusters (`animal_group` given), each naming its hunts; null otherwise. */
  readonly clusters: readonly HuntClusterDto[] | null;
  /**
   * When nothing matched and the search hides specialty hunts: how many it would find with every
   * specialty tag picked (0 otherwise).
   */
  readonly hidden_specialty: number;
  /** The page's hunts (every hunt of the page's clusters when clustered). */
  readonly hunts: readonly HuntDto[];
}

/** One animal's or group's line on an area's card (`domain/hunt-areas.ts`). */
export interface AreaLineDto {
  /** A header button's or group's key, or `animal:` and the name of an animal in none. */
  readonly key: string;
  readonly label: string;
  readonly icon: AnimalIconKey;
  /** What `names` holds: the weapons of a line of one animal, or the animals of a group's. */
  readonly named: 'weapons' | 'animals';
  readonly names: readonly string[];
  /** Of its hunts with dates: the earliest and latest opening and closing. Null when none has any. */
  readonly days: {
    readonly first_open: string;
    readonly last_open: string;
    readonly first_close: string;
    readonly last_close: string;
  } | null;
}

/** A public land (or a listing without one) and its matching hunts summed up; the hunts themselves aren't in it. */
export interface AreaCardDto {
  /** Null for a listing without a land: it has no area page, and its hunts are found by `name`. */
  readonly public_land_id: number | null;
  /** The land's own name, or the listing's. */
  readonly name: string;
  readonly location_type: LocationType;
  /** Its first hunt's (a search nearly always has one hunt year). */
  readonly season_start_year: number;
  readonly distance_miles: number | null;
  readonly hunt_count: number;
  /** In the order of the header's buttons, then the other groups, then the animals in none. */
  readonly lines: readonly AreaLineDto[];
  /** As on a hunt (`HuntDto`). The notices are those of the hunts found: CWD only with deer among them. */
  readonly land_change: LandChangeDto | null;
  readonly notices: readonly PlaceNotice[];
  readonly land_map: HuntLandMapDto | null;
}

export interface AreaSearchResponse {
  /** Areas with a matching hunt, before paging. */
  readonly total: number;
  /** Matching hunts before paging. */
  readonly hunt_total: number;
  readonly limit: number;
  readonly offset: number;
  /** As `HuntSearchResponse.hidden_specialty`. */
  readonly hidden_specialty: number;
  readonly areas: readonly AreaCardDto[];
}

function toBuckHistoryDto(h: StoredHunt['harvest']): BuckHistoryDto | null {
  if (h?.buckLastSeason == null || h.buckLastHunters === null || h.buckLastHarvest === null) return null;
  return {
    last_season: h.buckLastSeason,
    last_hunters: h.buckLastHunters,
    last_harvest: h.buckLastHarvest,
    avg_success: h.buckAvgSuccess,
    avg_seasons: h.buckAvgSeasons ?? 1,
  };
}

/** 5 decimals: about 1 m, as the Web's `directionsUrl` rounds. */
const round5 = (n: number): number => Math.round(n * 1e5) / 1e5;

/** A land's map target as the hunt DTO carries it. */
export function toLandMapDto(target: LandMapTarget | undefined): HuntLandMapDto | null {
  if (!target) return null;
  return { lat: round5(target.to.lat), lon: round5(target.to.lon), bounds: target.bounds };
}

export const toClusterDto = (cluster: HuntCluster): HuntClusterDto => ({
  group: cluster.group,
  label: cluster.label,
  hunt_ids: cluster.huntIds,
});

export function quickFilterEntryDto(entry: QuickFilter, profile: BookletProfile): QuickFilterEntryDto {
  return {
    key: entry.key,
    label: entry.label,
    animal: 'animal' in entry ? entry.animal : null,
    group: 'group' in entry ? entry.group : null,
    icon: animalIcon(quickFilterIconName(entry, profile.animalGroups), profile.animalIcons),
  };
}

export function toSeasonOverviewDto(overview: SeasonOverview, profile: BookletProfile): SeasonOverviewDto {
  return {
    dates: overview.dates,
    first: overview.first,
    rows: overview.rows.map(({ entry, ...row }) => ({ ...quickFilterEntryDto(entry, profile), ...row })),
  };
}

export function toSpanDto(s: CalendarSpan, icons: Readonly<Record<string, AnimalIconKey>>): CalendarSpanDto {
  return {
    animal: s.animal,
    group: s.group,
    animals: s.animals,
    weapon_type: s.weaponType,
    icon: animalIcon(s.animal, icons),
    from: s.from,
    to: s.to,
    opens: s.opens,
    closes: s.closes,
    first_open: s.firstOpen,
    last_close: s.lastClose,
    first_close: s.firstClose,
    areas: s.areas,
    hunts: s.hunts,
    names: s.names,
  };
}

export function toDto(
  h: StoredHunt,
  rut: LandRut | null = null,
  notices: readonly PlaceNotice[] = [],
  nearbyHarvest: NearbyHarvest | null = null,
  acorns: HuntAcornsDto | null = null,
  hogRule: HogRuleDto | null = null,
  hasExcerpt = false,
  corps: HuntCorpsDto | null = null,
  landChange: LandChangeDto | null = null,
  landMap: HuntLandMapDto | null = null,
  antlers: HuntAntlers | null = null,
): HuntDto {
  return {
    id: h.id,
    season_start_year: h.seasonStartYear,
    import_id: h.importId,
    public_land_id: h.publicLandId,
    location_type: h.location_type,
    location_name: h.location_name,
    counties: h.counties,
    animal: h.animal,
    weapon_type: h.weapon_type,
    start_date: h.start_date,
    end_date: h.end_date,
    specifications: h.specificationTags,
    specifications_text: h.specifications.join('; '),
    bag_limit_notes: h.bag_limit_notes,
    source_page: h.source_page,
    source_text: h.source_text,
    distance_miles: h.distanceMiles,
    last_season: h.harvest?.lastSeason ?? null,
    last_hunters: h.harvest?.lastHunters ?? null,
    last_harvest: h.harvest?.lastHarvest ?? null,
    last_success: h.harvest?.lastSuccess ?? null,
    avg_success: h.harvest?.avgSuccess ?? null,
    avg_seasons: h.harvest?.avgSeasons ?? null,
    avg_first_season: h.harvest?.avgFirstSeason ?? null,
    rut,
    notices,
    nearby_harvest: nearbyHarvest,
    acorns,
    hog_rule: hogRule,
    has_excerpt: hasExcerpt,
    corps,
    land_change: landChange,
    land_map: landMap,
    antlers: antlers && {
      score_eighths: antlers.score_eighths,
      kind: antlers.kind,
      non_typical: antlers.non_typical,
      method: antlers.method,
      county: antlers.county,
    },
    buck_history: toBuckHistoryDto(h.harvest),
  };
}
