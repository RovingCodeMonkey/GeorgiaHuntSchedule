/**
 * Feral hogs on public land (docs/plans/2026-12-feral-hogs.md). Hogs have no season of their own on
 * WMAs and National Forest land: DNR lets hunters take them during the other seasons open there,
 * with those seasons' weapons. So a land known to have hogs gets generated "hog-rule" hunt rows, one
 * per run of seasons with the same hog weapon and tags. Which land has hogs is staff's mark, else the
 * booklet's own evidence (its Feral Hog rows, or a line saying hogs may be taken).
 *
 * Everything here is pure; `services/feral-hogs.ts` reads the rows and writes the result.
 */
import type { LocationType } from './hunt.js';
import { SPECIALTY_TAGS } from './vocabulary.js';

/**
 * Bumped whenever the rule below makes different rows from the same data: start-up then rebuilds
 * every season's hog rows.
 */
export const HOG_RULE_VERSION = '1';

/** The profile's words for the rule (`BookletProfile.feralHogs`). */
export interface FeralHogRule {
  /** The animal name of hog rows, as the booklet spells it ("Feral Hog"). */
  readonly animal: string;
  /** Location types whose seasons make hog rows. */
  readonly locationTypes: readonly LocationType[];
  /** Federal Land makes hog rows only when its name matches (National Forest land). */
  readonly federalLandName: RegExp;
  /** Seasons whose hog weapon is the season's own (deer and bear: incidental take). */
  readonly sameWeaponAnimals: readonly string[];
  /** Turkey: a season with no weapon named gives `turkeyWeapon`. */
  readonly turkeyAnimals: readonly string[];
  readonly turkeyWeapon: string;
  /** Small game: a season with no weapon named, or small game weapons, gives `smallGameWeapon`. */
  readonly smallGameAnimals: readonly string[];
  readonly smallGameWeapon: string;
  /** Small-game weapons that never take hogs (falconry, trapping). */
  readonly smallGameExcluded: readonly string[];
  /** The weapon name of a season that names none. */
  readonly noWeapon: string;
  /** A listing line that lets hogs be taken during its season (the coyote line, mostly). */
  readonly evidenceText: RegExp;
  /** On such a line: hogs may be hunted with dogs, unless `noDogsText` says otherwise. */
  readonly withDogsText: RegExp;
  readonly noDogsText: RegExp;
  /** `bag_limit_notes` of every hog row: DNR's limits on public land. */
  readonly notes: string;
}

export type HogMarkStatus = 'yes' | 'no';

/** Staff's mark on a land (`locationName` '' = the whole land) or one of its sections. */
export interface HogMark {
  readonly publicLandId: number;
  readonly locationName: string;
  readonly status: HogMarkStatus;
  readonly note: string | null;
}

/** A hunt row the rule reads: a season at a public land, or a booklet Feral Hog row. */
export interface HogSourceHunt {
  readonly id: number;
  readonly seasonStartYear: number;
  readonly locationType: LocationType;
  readonly locationName: string;
  readonly publicLandId: number | null;
  readonly counties: readonly string[];
  readonly animal: string;
  readonly weaponType: string;
  readonly startDate: string | null;
  readonly endDate: string | null;
  /** Canonical tags ("Quota", "Dog Hunting", "State Season"…). */
  readonly tags: readonly string[];
  readonly bagLimitNotes: string;
  readonly sourcePage: number;
  readonly sourceText: string;
}

/** Why a land reads as having hogs without staff's mark. */
export interface HogEvidence {
  readonly publicLandId: number;
  readonly seasonStartYear: number;
  readonly locationName: string;
  /** `hunt`: the booklet prints a Feral Hog hunt there; `text`: a line says hogs may be taken. */
  readonly kind: 'hunt' | 'text';
  /** The line quoted (the hunt's source text, or the matching notes). */
  readonly text: string;
  readonly page: number;
}

/** Where a land or section's status comes from. */
export type HogStatusSource = 'staff' | 'evidence' | 'none';

export interface HogStatus {
  /** `yes`: hog rows are made there. */
  readonly status: HogMarkStatus | 'unknown';
  readonly source: HogStatusSource;
}

/** A generated hog row, ready to store, with the seasons it came from. */
export interface HogRow {
  readonly seasonStartYear: number;
  readonly publicLandId: number;
  readonly locationType: LocationType;
  readonly locationName: string;
  readonly counties: readonly string[];
  readonly animal: string;
  readonly weaponType: string;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly specifications: readonly string[];
  readonly bagLimitNotes: string;
  readonly sourcePage: number;
  readonly sourceText: string;
  /** Source hunt ids, in date order. */
  readonly sourceIds: readonly number[];
}

/**
 * Tags a hog row keeps from its season: who may hunt, dogs, archery-only areas, and undated markers.
 * Deer-only tags (`DEER_ONLY_TAGS`: Buck Only, Either-Sex…) are dropped.
 */
const KEPT_TAGS: ReadonlySet<string> = new Set([
  ...SPECIALTY_TAGS,
  'Dog Hunting',
  'Archery Only Area',
  'State Season',
  'Dates Not Published',
]);

/** True when seasons at this place follow the hog rule (WMAs, PFAs, VPAs, parks, National Forest land). */
export function hogRuleApplies(locationType: LocationType, locationName: string, rule: FeralHogRule): boolean {
  if (locationType === 'Federal Land') return rule.federalLandName.test(locationName);
  return rule.locationTypes.includes(locationType);
}

/** True when the line lets hogs be taken during its season. */
export function hogEvidenceText(
  hunt: Pick<HogSourceHunt, 'bagLimitNotes' | 'sourceText'>,
  rule: FeralHogRule,
): boolean {
  return rule.evidenceText.test(hunt.bagLimitNotes) || rule.evidenceText.test(hunt.sourceText);
}

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();
const among = (name: string, list: readonly string[]): boolean => list.some((n) => same(n, name));

/**
 * The weapon and tags hogs may be taken with during this season, or null when the season lets no
 * hogs be taken (waterfowl, dove, alligator, falconry, trapping, the booklet's own hog hunts…).
 */
export function hogWeapon(
  hunt: Pick<HogSourceHunt, 'animal' | 'weaponType' | 'tags' | 'bagLimitNotes' | 'sourceText'>,
  rule: FeralHogRule,
): { readonly weapon: string; readonly tags: readonly string[] } | null {
  if (same(hunt.animal, rule.animal)) return null;
  const said = hogEvidenceText(hunt, rule);
  let weapon: string | null = null;
  if (among(hunt.animal, rule.sameWeaponAnimals)) {
    weapon = hunt.weaponType;
  } else if (among(hunt.animal, rule.turkeyAnimals)) {
    weapon = same(hunt.weaponType, rule.noWeapon) ? rule.turkeyWeapon : hunt.weaponType;
  } else if (among(hunt.animal, rule.smallGameAnimals)) {
    if (same(hunt.weaponType, rule.noWeapon) || same(hunt.weaponType, rule.smallGameWeapon)) {
      weapon = rule.smallGameWeapon;
    } else if (!among(hunt.weaponType, rule.smallGameExcluded)) {
      weapon = hunt.weaponType;
    }
  } else if (said) {
    weapon = hunt.weaponType;
  }
  if (weapon === null) return null;

  const tags = new Set(hunt.tags.filter((t) => KEPT_TAGS.has(t)));
  if (said) {
    const text = `${hunt.bagLimitNotes} ${hunt.sourceText}`;
    if (rule.noDogsText.test(text)) tags.delete('Dog Hunting');
    else if (rule.withDogsText.test(text)) tags.add('Dog Hunting');
  }
  return { weapon, tags: [...tags].sort() };
}

/** The booklet's evidence of hogs: its own Feral Hog rows and lines saying hogs may be taken. */
export function hogEvidence(hunts: readonly HogSourceHunt[], rule: FeralHogRule): HogEvidence[] {
  const out: HogEvidence[] = [];
  for (const h of hunts) {
    if (h.publicLandId === null) continue;
    const kind = same(h.animal, rule.animal) ? 'hunt' : hogEvidenceText(h, rule) ? 'text' : null;
    if (kind === null) continue;
    const notesSay = rule.evidenceText.test(h.bagLimitNotes);
    out.push({
      publicLandId: h.publicLandId,
      seasonStartYear: h.seasonStartYear,
      locationName: h.locationName,
      kind,
      text: kind === 'text' && notesSay ? h.bagLimitNotes : h.sourceText,
      page: h.sourcePage,
    });
  }
  // Newest first, then by page: the line staff see first is the latest booklet's.
  return out.sort(
    (a, b) => b.seasonStartYear - a.seasonStartYear || a.page - b.page || a.locationName.localeCompare(b.locationName),
  );
}

/**
 * A land or section's status: staff's mark on the section, else on the whole land, else the
 * booklet's evidence (anywhere on the land, any season), else unknown.
 */
export function hogStatus(
  publicLandId: number,
  locationName: string | null,
  marks: readonly HogMark[],
  evidenceLands: ReadonlySet<number>,
): HogStatus {
  const section =
    locationName === null || locationName === ''
      ? undefined
      : marks.find(
          (m) => m.publicLandId === publicLandId && m.locationName !== '' && same(m.locationName, locationName),
        );
  const land = marks.find((m) => m.publicLandId === publicLandId && m.locationName === '');
  const mark = section ?? land;
  if (mark) return { status: mark.status, source: 'staff' };
  if (evidenceLands.has(publicLandId)) return { status: 'yes', source: 'evidence' };
  return { status: 'unknown', source: 'none' };
}

const DAY_MS = 86_400_000;

function nextDay(iso: string): string {
  return new Date(Date.parse(iso) + DAY_MS).toISOString().slice(0, 10);
}

interface Candidate {
  readonly hunt: HogSourceHunt;
  readonly weapon: string;
  readonly tags: readonly string[];
}

/**
 * The hog rows for these seasons. A season makes hog rows when its place follows the rule, has hogs
 * (`hasHogs`, by land and section) and the season lets hogs be taken (`hogWeapon`). Seasons at one
 * location name with the same hog weapon and tags merge into one row per run of overlapping or
 * touching dates; undated seasons make one undated row per weapon and tags.
 */
export function hogRows(
  hunts: readonly HogSourceHunt[],
  hasHogs: (publicLandId: number, locationName: string) => boolean,
  rule: FeralHogRule,
): HogRow[] {
  const groups = new Map<string, Candidate[]>();
  for (const hunt of hunts) {
    if (hunt.publicLandId === null) continue;
    if (!hogRuleApplies(hunt.locationType, hunt.locationName, rule)) continue;
    if (!hasHogs(hunt.publicLandId, hunt.locationName)) continue;
    const made = hogWeapon(hunt, rule);
    if (made === null) continue;
    const key = JSON.stringify([
      hunt.seasonStartYear,
      hunt.publicLandId,
      hunt.locationType,
      hunt.locationName,
      made.weapon,
      made.tags,
      hunt.startDate === null,
    ]);
    const list = groups.get(key) ?? [];
    list.push({ hunt, ...made });
    groups.set(key, list);
  }

  const rows: HogRow[] = [];
  for (const list of groups.values()) {
    const dated = list.filter((c) => c.hunt.startDate !== null);
    if (dated.length === 0) {
      rows.push(rowOf(list, null, null, rule));
      continue;
    }
    dated.sort(
      (a, b) =>
        (a.hunt.startDate ?? '').localeCompare(b.hunt.startDate ?? '') ||
        endOf(a.hunt).localeCompare(endOf(b.hunt)) ||
        a.hunt.id - b.hunt.id,
    );
    let run: Candidate[] = [];
    let runEnd = '';
    for (const c of dated) {
      const start = c.hunt.startDate ?? '';
      if (run.length > 0 && start > nextDay(runEnd)) {
        rows.push(rowOf(run, run[0]?.hunt.startDate ?? null, runEnd, rule));
        run = [];
      }
      if (run.length === 0) runEnd = endOf(c.hunt);
      run.push(c);
      if (endOf(c.hunt) > runEnd) runEnd = endOf(c.hunt);
    }
    rows.push(rowOf(run, run[0]?.hunt.startDate ?? null, runEnd, rule));
  }
  return rows.sort(
    (a, b) =>
      a.publicLandId - b.publicLandId ||
      a.locationName.localeCompare(b.locationName) ||
      (a.startDate ?? '').localeCompare(b.startDate ?? '') ||
      a.weaponType.localeCompare(b.weaponType),
  );
}

/** A hunt without an end date is one day. */
function endOf(hunt: HogSourceHunt): string {
  return hunt.endDate ?? hunt.startDate ?? '';
}

function rowOf(
  run: readonly Candidate[],
  startDate: string | null,
  endDate: string | null,
  rule: FeralHogRule,
): HogRow {
  const [first] = run;
  if (!first) throw new Error('A hog row needs a season');
  const counties = [...new Set(run.flatMap((c) => c.hunt.counties))].sort();
  return {
    seasonStartYear: first.hunt.seasonStartYear,
    publicLandId: first.hunt.publicLandId ?? 0,
    locationType: first.hunt.locationType,
    locationName: first.hunt.locationName,
    counties,
    animal: rule.animal,
    weaponType: first.weapon,
    startDate,
    endDate,
    specifications: first.tags,
    bagLimitNotes: rule.notes,
    sourcePage: Math.min(...run.map((c) => c.hunt.sourcePage)),
    sourceText: hogSourceText(run.map((c) => c.hunt)),
    sourceIds: run.map((c) => c.hunt.id),
  };
}

/** What made a hog row: "Feral hogs may be taken during: Deer · Archery, 2026-09-12 – 2026-10-09; …". */
export function hogSourceText(
  seasons: readonly Pick<HogSourceHunt, 'animal' | 'weaponType' | 'startDate' | 'endDate'>[],
): string {
  const parts = [
    ...new Set(
      seasons.map((s) => {
        const dates =
          s.startDate === null
            ? 'dates not published'
            : s.endDate === null || s.endDate === s.startDate
              ? s.startDate
              : `${s.startDate} – ${s.endDate}`;
        return `${s.animal} · ${s.weaponType}, ${dates}`;
      }),
    ),
  ];
  return `Feral hogs may be taken during: ${parts.join('; ')}`;
}

/** `HuntDto.hog_rule`: the seasons a generated hog hunt follows, in date order. */
export interface HogRuleDto {
  readonly seasons: readonly {
    readonly animal: string;
    readonly weapon_type: string;
    readonly start_date: string | null;
    readonly end_date: string | null;
  }[];
}

/** `PublicLandDto.feralHogs`: whether the land has hogs (`no` reads as unknown: we never claim none). */
export interface LandFeralHogsDto {
  readonly status: 'yes' | 'unknown';
  /** The profile's hog animal ("Feral Hog"), so the area page can search its hog hunts. */
  readonly animal: string;
  /** Sections staff marked as having no hogs, while the land has them. */
  readonly sections_without: readonly string[];
}
