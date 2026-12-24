import type { AnimalGroup } from '../domain/animal-groups.js';
import type { TrophyRule } from '../domain/antlers.js';
import type { AnimalIconKey } from '../domain/calendar.js';
import type { FeralHogRule } from '../domain/feral-hogs.js';
import type { HarvestAnimal } from '../domain/harvest.js';
import type { LocationType, SpecificationTag, Weekday } from '../domain/hunt.js';
import type { LegendEntry } from '../domain/legend.js';
import type { QuickFilter } from '../domain/quick-filters.js';
import type { TableSpec } from '../domain/table-spec.js';

/** What an inline qualifier ("Buck Only:", "Dog/Bear:", "Youth or Veteran:") does to a hunt. */
export interface QualifierEffect {
  readonly tags?: readonly SpecificationTag[];
  /** Replaces the box species for this hunt only (e.g. "Bear Only" in a DEER & BEAR box). */
  readonly animals?: readonly string[];
  readonly weapon?: string;
}

export interface Qualifier {
  readonly pattern: RegExp;
  readonly effect: QualifierEffect;
}

/** Meaning of a SEASON / EQUIPMENT cell in a statewide table. Matching rules combine. */
export interface SeasonLabelRule {
  readonly pattern: RegExp;
  readonly weapon?: string;
  readonly location?: string;
  readonly locationType?: LocationType;
  readonly tags?: readonly SpecificationTag[];
  /** Row has no open season (e.g. "Closed"). */
  readonly skip?: boolean;
}

/**
 * Booklet-specific vocabulary. Supporting another state's booklet should mean
 * adding a profile, not changing parser/service code.
 */
export interface BookletProfile {
  readonly id: string;

  /** The state's name in page addresses: `/hunt/<webName>`. */
  readonly webName: string;

  /** The state's name in page titles and text ("Georgia"). */
  readonly stateName: string;

  /** Upper-case substrings used by heuristic page triage. Checked in this order. */
  readonly triage: {
    readonly nonHunting: readonly string[];
    readonly referenceLegend: readonly string[];
    readonly propertyIndex: readonly string[];
    readonly summaryTables: readonly string[];
    readonly areaListings: readonly string[];
    readonly rulesOnly: readonly string[];
  };

  /** Area-name pattern → location type (first match wins); falls back to the section's type. */
  readonly locationSuffixes: readonly { readonly pattern: RegExp; readonly type: LocationType }[];

  /** Used when the legend cannot be detected from the PDF itself. */
  readonly defaultLegend: readonly LegendEntry[];

  /**
   * The Animal filter's groups (`animal_group`), in picker order: an animal may be in several, and
   * when two picked groups share one it is clustered under the first. Animals in no group are listed
   * after them.
   */
  readonly animalGroups: readonly AnimalGroup[];

  /**
   * The Web header's quick filters, in order: each one animal or one of `animalGroups` (by key),
   * opening that search, open soon, on public land (`domain/quick-filters.ts`).
   */
  readonly quickFilters: readonly QuickFilter[];

  readonly listings: {
    /** Big section titles that set the default location type for following areas. */
    readonly sectionTitles: readonly { readonly pattern: RegExp; readonly type: LocationType }[];
    /** Upper-case word/phrase → canonical animal. Multi-species headers are split on & / , */
    readonly speciesAliases: Readonly<Record<string, string>>;
    /** Header words stripped before species lookup ("SMALL GAME SEASONS" → "SMALL GAME"). */
    readonly headerNoise: RegExp;
    /** Upper-case weapon sub-header → canonical weapon type. */
    readonly weaponHeaders: Readonly<Record<string, string>>;
    readonly qualifiers: readonly Qualifier[];
    /** Box headers that contain no hunts (dog training etc.). */
    readonly nonHuntBoxes: RegExp;
    readonly areaNotesHeader: RegExp;
    readonly directionsHeader: RegExp;
    /** Matches the acres/phone line that terminates an area header. */
    readonly areaInfoLine: RegExp;
    /** Text meaning "use the statewide season" (no explicit dates). */
    readonly stateSeasonText: RegExp;
    /** Text meaning "dates are not printed here" (e.g. "visit the refuge website"). */
    readonly datesNotPublishedText: RegExp;
    /** Box/line text stating there is no season (not a parsing gap). */
    readonly noSeasonText: RegExp;
    /** Verb marking an area-notes sentence as a season ("… hunting … allowed on Wed., Dec. 9-Jan. 28"). */
    readonly notesHuntText: RegExp;
    /** Label of a dated line that is logistics, not a hunt ("Pre-hunt meeting: Nov. 10"). */
    readonly infoLineLabel: RegExp;
    /** Area text pointing at another area's seasons; group 1 captures that area's name. */
    readonly sameSeasonsAsText: RegExp;
    /** Area text stating there are no hunts at all this year (coverage: covered, not a gap). */
    readonly noHuntsText: RegExp;
    /** Note text that also opens feral hog hunting alongside another season. */
    readonly alsoFeralHogText: RegExp;
    readonly weekdayWords: Readonly<Record<string, Weekday>>;
    /** Animals whose seasons default to small-game weapons when no weapon sub-header is given. */
    readonly smallGameAnimals: readonly string[];
    /**
     * Animals whose hunts in an "Archery Only Area" take the Archery weapon when the booklet prints none
     * (the area's line under its name, or its `a` icon). A printed weapon always wins.
     */
    readonly archeryOnlyAnimals: readonly string[];
    /**
     * Area notes saying an "Archery Only Area" is archery only for every animal ("No firearms hunting allowed").
     * There every hunt that prints no weapon takes Archery, except the animals its line excepts.
     */
    readonly archeryAllText: RegExp;
    /**
     * Printed weapons that are firearms: a hunt with one is not in an archery-only area's archery part, so it never
     * carries the "Archery Only Area" tag (Clayhole Swamp's firearms deer hunts).
     */
    readonly firearmWeapons: readonly string[];
    /** Animals for which the booklet requires sign-in on public land (added as a tag). */
    readonly signInRequiredAnimals: readonly string[];
    /** Acronyms kept upper-case when title-casing area names. */
    readonly acronyms: readonly string[];
  };

  readonly statewide: {
    /**
     * The colour-coded deer zone map (`npm run extract-zones`): each county is a filled shape
     * labelled with its name, and a legend names the colours. A zone's hunts are listed as
     * `locationName` with "$1" replaced by the colour name ("Zone Cyan").
     */
    readonly zoneMap: {
      readonly legend: readonly string[];
      readonly locationName: string;
      /** Map layer id (seed file `<id>-YYYY.json`) and its label on the Statewide map. */
      readonly map: { readonly id: string; readonly label: string };
    };
    readonly tables: readonly TableSpec[];
    /** Zones defined by county lists in prose (bear zones), matched to statewide rows by name. */
    readonly countyZones: readonly {
      /** Whole-line zone header; groups feed `locationName` ("$1 Zone (Bear)"). */
      readonly header: RegExp;
      readonly locationName: string;
      readonly animal: string;
      /** "and all counties north" */
      readonly northText: RegExp;
      /** Line that ends the county list ("Restrictions: …"). */
      readonly endText: RegExp;
      /**
       * Map layer (`npm run extract-zones`, seed file `<id>-YYYY.json`). The booklet prints no
       * colours for these zones, so each location name gets a short name and a colour here.
       */
      readonly map: {
        readonly id: string;
        readonly label: string;
        readonly areas: Readonly<Record<string, { readonly name: string; readonly color: string }>>;
      };
    }[];
    /** Colour of county-list hunt names (Extended Archery, Dog-Deer Permit) on the Statewide map. */
    readonly countyListColor: string;
    readonly seasonLabels: readonly SeasonLabelRule[];
    /** OPPORTUNITY cell text → tags ("Antlered Bucks Only" → Buck Only). */
    readonly opportunityTags: readonly { readonly pattern: RegExp; readonly tags: readonly SpecificationTag[] }[];
    /** Date cell meaning "open all year". */
    readonly yearRoundText: RegExp;
    /** Upper-case printed species → canonical animal (e.g. "MOURNING DOVES" → "Dove"). */
    readonly animalAliases: Readonly<Record<string, string>>;
    /** Rotated row-band label marking trapping seasons. */
    readonly trappingCategory: RegExp;
  };

  /** How "State Season(s)" listings borrow dates from statewide tables. */
  readonly stateSeasons: {
    /** Listing animal → statewide animals it covers ("Small Game" → Squirrel, Rabbit, …). */
    readonly expansion: Readonly<Record<string, readonly string[]>>;
    /** Listing notes that narrow an expansion ("No furbearers."). */
    readonly exclusions: readonly {
      readonly pattern: RegExp;
      readonly remove?: readonly string[];
      readonly keepOnly?: readonly string[];
    }[];
    /** Statewide location variants for public land, most preferred first; "Statewide" is the fallback. */
    readonly publicLandPreference: readonly string[];
    /** Weapons that are separate methods, not the general season (Falconry, Trapping). */
    readonly specialWeapons: readonly string[];
    /** Animals whose state season comes from deer zone tables ("Zone <Colour>"). */
    readonly zoneAnimals: readonly string[];
  };

  /** Words in the state's published harvest summaries (`services/harvest-stats.ts`). */
  readonly harvest: {
    /** Hunt-label start → species reported; first match wins. */
    readonly species: readonly { readonly pattern: RegExp; readonly animals: readonly HarvestAnimal[] }[];
    /** Labels for species we don't store (skipped, counted). Checked after `species`. */
    readonly otherSpecies: RegExp;
    /** Species when a label names none ("Archery Either Sex"). */
    readonly defaultAnimals: readonly HarvestAnimal[];
    /** Label text → canonical weapon type; first match wins. */
    readonly weapons: readonly { readonly pattern: RegExp; readonly weapon: string }[];
    /** Label text → tags used to choose between hunts with the same dates. */
    readonly tags: readonly { readonly pattern: RegExp; readonly tag: SpecificationTag }[];
    /** `areaKey` of a source area name → our public land or hunt location name, where no rule finds it. */
    readonly areaAliases: Readonly<Record<string, string>>;
  };

  /** Linking booklet listings to public lands (`services/locations.ts`, `services/hunt-land-links.ts`). */
  readonly landLinks: {
    /**
     * `areaKey` of a booklet listing (whole, or without a trailing bracket) → the land it names,
     * where no rule finds it ("Chattahoochee National Forest (Outside of WMAS) (East of I-75)").
     */
    readonly aliases: Readonly<Record<string, string>>;
  };

  /** Matching published land outlines to public lands (`services/land-outline-build.ts`). */
  readonly outlines: {
    /** Source spellings → ours before matching ("Wildlife Management Area" → "WMA"). */
    readonly nameWords: readonly { readonly pattern: RegExp; readonly replacement: string }[];
    /**
     * `areaKey` of a source name (after `nameWords`) → our land, for outlines only (on top of
     * `harvest.areaAliases`). Loose prefix matches are refused here, so names like "McDuffie PFA &
     * Hatchery" need one.
     */
    readonly aliases: Readonly<Record<string, string>>;
    /**
     * A land → the name whose outline it borrows (a guess staff should check): a sub-area's parent where
     * the name has no dash to split on ("Ohoopee Dunes North WMA"), or a neighbouring published area.
     * Our land names or source names (after `nameWords`).
     */
    readonly parents: Readonly<Record<string, string>>;
    /**
     * A sub-area with no outline of its own (see `parents`) → its counties, read from its published map: the
     * parent's outline also covers counties it doesn't reach. These always win, so take an entry out once a map
     * outlines the sub-area itself.
     */
    readonly unitCounties: Readonly<Record<string, readonly string[]>>;
    /**
     * A land the booklet lists as several of our lands at once ("Chattahoochee Fall Line WMA—Almo,
     * Ft. Perry, Hilliard") → those lands: its outline is theirs together (still `own`).
     */
    readonly unions: Readonly<Record<string, readonly string[]>>;
    /**
     * Source names (after `nameWords`) whose land is the published outline minus every other land's own
     * (`basis: 'outside'`): a national forest "Outside of WMAs", whose WMAs are lands with their own
     * rules. A split of one (`splits`) is clipped from that shape too.
     */
    readonly outside: readonly string[];
    /** Lands whose outline is a published outline clipped on one side of `splitLine`. */
    readonly splits: readonly {
      readonly land: string;
      /** The source outline's name, after `nameWords`. */
      readonly sourceName: string;
      readonly side: 'east' | 'west';
    }[];
    /** The dividing line, south to north, as [longitude, latitude] (I-75 through north Georgia). */
    readonly splitLine: readonly (readonly [number, number])[];
    /**
     * Corps of Engineers lakes: each project's land and the shapes its outline is worked out from
     * (`basis: 'corps'`): its PAD-US units, minus the lake (USACE's reservoir) and the project's
     * recreation areas, minus every other land's own outline (DNR's WMAs on Corps land).
     */
    readonly corps: readonly CorpsOutline[];
  };

  /**
   * The booklet's main weapons, in the season calendar's order; the Web gives each position its own
   * colour (`FilterOptions.weaponOrder`). Other weapons come after them and share one colour.
   */
  readonly weaponOrder: readonly string[];

  /**
   * The animals the "Recommended" sort knows how to rate (`domain/recommend.ts`): the Web offers it
   * only when every animal searched is one of them (`FilterOptions.recommendAnimals`).
   */
  readonly recommendAnimals: readonly string[];

  /**
   * Animal (the booklet's name), or an animal group's label (a picked group's calendar bars) → the
   * icon the Web draws beside it; any other animal gets `paw`.
   */
  readonly animalIcons: Readonly<Record<string, AnimalIconKey>>;

  /**
   * Feral hogs on public land (`domain/feral-hogs.ts`): which seasons let hogs be taken, with what
   * weapon, and the booklet's wording that says a land has them.
   */
  readonly feralHogs: FeralHogRule;

  /** Which statewide seasons a Corps project's rule-made hunts follow (`domain/corps.ts`). */
  readonly corps: CorpsSeasonRule;

  /**
   * Trophy antlers (`domain/antlers.ts`): the animals they apply to, the antler factor and estimate
   * numbers, the Deer Registry's address and county spellings, and the publishers credited.
   */
  readonly trophy: TrophyRule;

  /**
   * Quota hunt application windows by animal (`open` and `close` as `MM-DD`), with the state DNR page
   * as source. Dates from July onward fall in `seasonStartYear`, earlier ones in `seasonStartYear + 1`
   * (same rule as `rutPeak`, so Turkey's February deadline lands in the season's second calendar year).
   */
  readonly quotaDeadlines: Readonly<Record<string, QuotaDeadline>>;
}

/** One animal's quota application window as month-day (`MM-DD`). */
export interface QuotaDeadline {
  readonly open: string;
  readonly close: string;
  readonly sourceUrl: string;
}

/** One animal's resolved quota application window for a specific hunt year. */
export interface ResolvedQuotaDeadline {
  readonly animal: string;
  readonly open: string;
  readonly close: string;
  readonly sourceUrl: string;
  readonly closed: boolean;
  readonly closedMessage: string | null;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/** Resolves a `MM-DD` deadline date into `YYYY-MM-DD` for `seasonStartYear` (same July boundary as `rutPeak`). */
export function seasonMonthDay(mmdd: string, seasonStartYear: number): string {
  const month = Number(mmdd.slice(0, 2));
  const year = month >= 7 ? seasonStartYear : seasonStartYear + 1;
  return `${String(year)}-${mmdd}`;
}

/** Human-readable month and day for an ISO date, e.g. `"2026-09-01"` -> `"September 1"`. */
export function monthDayLabel(isoDate: string): string {
  const month = Number(isoDate.slice(5, 7));
  const day = Number(isoDate.slice(8, 10));
  return `${MONTH_NAMES[month - 1] ?? isoDate.slice(5, 7)} ${String(day)}`;
}

/**
 * Looks up an animal's quota deadline for a hunt year (case-insensitive key match), or null if the
 * profile defines none. `open` falls in `seasonStartYear` when `open <= close` in calendar order;
 * for Turkey (`open: '06-01'`, `close: '02-15'`), `open` is in `seasonStartYear` and `close` is in
 * `seasonStartYear + 1`.
 */
export function quotaDeadlineFor(
  profile: Pick<BookletProfile, 'quotaDeadlines'>,
  animal: string,
  seasonStartYear: number,
  today: string,
): ResolvedQuotaDeadline | null {
  const target = animal.trim().toLowerCase();
  const entry = Object.entries(profile.quotaDeadlines).find(([name]) => name.trim().toLowerCase() === target);
  if (!entry) return null;
  const [name, rule] = entry;
  // Opening dates in June open the application window before the hunt year begins (e.g. June 1, 2026 for the 2026-27 season).
  const openYear = rule.open >= '06' ? seasonStartYear : seasonStartYear + 1;
  const open = `${String(openYear)}-${rule.open}`;
  const close = seasonMonthDay(rule.close, seasonStartYear);
  const closed = today > close;
  return {
    animal: name,
    open,
    close,
    sourceUrl: rule.sourceUrl,
    closed,
    closedMessage: closed ? `Applications closed ${monthDayLabel(close)}` : null,
  };
}

/** One Corps of Engineers project's land and the published shapes its outline comes from. */
export interface CorpsOutline {
  /** Our public land's name, exactly ("West Point Lake (USACE)"). */
  readonly land: string;
  /** PAD-US `Unit_Nm` of the project's fee land in Georgia ("West Point Recreation Area"). */
  readonly padusUnits: readonly string[];
  /** USACE reservoir `NAME` (`usace_rez`): the lake, taken out. */
  readonly reservoir: string;
  /** USACE recreation areas' `RECPROJECTSITENAME` (`usace_recreation_areas`): parks and ramps, taken out. */
  readonly recreationSite: string;
}

/** Picking the statewide seasons a Corps project's hunts follow (`corpsSourceSeasons`). */
export interface CorpsSeasonRule {
  /** Statewide listings for private land only ("Statewide (Private Lands)"): never followed. */
  readonly privateLandsName: RegExp;
  /** Statewide listings for public land ("Statewide (Public Lands)", "… (WMAs, VPAs & National Forest)"): preferred. */
  readonly publicLandsName: RegExp;
  /** County Zone listings that are county lists, not zones ("Extended Archery Counties"): never followed. */
  readonly countyListName: RegExp;
  /** Weapons whose seasons are never followed (Falconry, Trapping). */
  readonly excludedWeapons: readonly string[];
}
