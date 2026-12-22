/**
 * US Army Corps of Engineers lakes (pure). Each project in Georgia is a public land (`origin: 'corps'`,
 * outline `basis: 'corps'`) with the project's own rules: a permit, rules in brief, a contact, and the
 * hunts the project allows. Those hunts follow Georgia's seasons, so the site makes them itself as
 * **rule-made hunts** (`hunts.origin = 'corps-rule'`), the way the feral hog rule does
 * (`domain/feral-hogs.ts`): from the hunt year's statewide or zone seasons for the land's counties,
 * cut to the project's weapons.
 *
 * The list is `seed/corps-lands.json` (the `corps-lands` data source; staff edit it in the admin area).
 * Only what a project's published rules say goes in: a project whose rules don't name animals and
 * weapons gets no hunts, only its contact and "check the project's rules".
 */
import { z } from 'zod';
import type { CorpsSeasonRule } from '../config/profile.js';
import type { HogRow, HogSourceHunt } from './feral-hogs.js';
import { SPECIALTY_TAGS } from './vocabulary.js';

export const CORPS_LANDS_FORMAT = 'ga-hunts/corps-lands/v1';
/** Bump whenever the rule makes different rows from the same data: start-up then rebuilds every season. */
export const CORPS_RULE_VERSION = '2';

/** Whether hunting there needs the project's permit: yes, only in some areas, no, or the rules don't say. */
export const PERMIT_NEEDS = ['yes', 'some', 'no', 'unknown'] as const;
export type PermitNeed = (typeof PERMIT_NEEDS)[number];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD');
/** Only web links: a stored link is rendered as an anchor. */
const webUrl = z.url().refine((u) => /^https?:\/\//i.test(u), 'must be an http(s) link');
const line = z.string().trim().min(1).max(300);

/** One hunt a project allows: an animal, cut to one weapon or with the season's own. */
export const CorpsHuntSchema = z.object({
  /** The booklet's animal ("Deer"). */
  animal: z.string().trim().min(1),
  /** The only weapon allowed ("Archery"): the animal's seasons run together under it. Null: each season's own. */
  weapon: z.string().trim().min(1).nullable(),
  /** Follows another animal's seasons ("Deer": feral hogs during deer season). Null: the animal's own. */
  during: z.string().trim().min(1).nullable(),
  /** Shown with the hunt ("Only in the Bartow Beach Road, Macedonia and Webster Overlook areas"). */
  note: line.nullable(),
});
export type CorpsHunt = z.infer<typeof CorpsHuntSchema>;

export const CorpsProjectSchema = z.object({
  /** Stable key ("allatoona"). */
  key: z.string().regex(/^[a-z0-9-]+$/, 'lower-case letters, digits and dashes'),
  /** Our public land's name, exactly ("Allatoona Lake (USACE)"). */
  land: z.string().trim().min(1),
  /** The project's name ("Allatoona Lake"). */
  name: z.string().trim().min(1),
  phone: z.string().trim().min(1).max(40).nullable(),
  /** The project's hunting page. */
  url: webUrl.nullable(),
  permit: z.object({
    needed: z.enum(PERMIT_NEEDS),
    /** In brief ("$25 a season, about 500 a year, first come first served"). */
    text: line.nullable(),
    url: webUrl.nullable(),
  }),
  /** The project's rules in brief, one per line. */
  rules: z.array(line).max(20),
  hunts: z.array(CorpsHuntSchema).max(20),
  /** Where the rules were read. */
  sources: z.array(webUrl).max(10),
  as_of: isoDate,
});
export type CorpsProject = z.infer<typeof CorpsProjectSchema>;

export const CorpsLandsSeedSchema = z
  .object({
    format: z.literal(CORPS_LANDS_FORMAT),
    projects: z.array(CorpsProjectSchema).max(50),
  })
  .superRefine((seed, ctx) => {
    const keys = new Set<string>();
    const lands = new Set<string>();
    seed.projects.forEach((p, i) => {
      if (keys.has(p.key)) ctx.addIssue({ code: 'custom', path: ['projects', i, 'key'], message: `${p.key} twice` });
      if (lands.has(p.land))
        ctx.addIssue({ code: 'custom', path: ['projects', i, 'land'], message: `${p.land} twice` });
      keys.add(p.key);
      lands.add(p.land);
    });
  });
export type CorpsLandsSeed = z.infer<typeof CorpsLandsSeedSchema>;

/** A project on its land, as the rule reads it. */
export interface CorpsLand {
  readonly publicLandId: number;
  readonly name: string;
  readonly counties: readonly string[];
  readonly project: CorpsProject;
}

const SPECIALTY: ReadonlySet<string> = new Set(SPECIALTY_TAGS);

/**
 * The statewide-side seasons a Corps land's hunts of an animal follow, one list per zone: the zones
 * holding one of the land's counties (a lake often spans two), else one list of the statewide seasons
 * (the public-land listing when there is one: Corps land is public). Never private-land listings,
 * county lists (extended archery…), falconry or trapping, specialty seasons (youth, quota…), or
 * undated ones.
 */
export function corpsSourceZones(
  hunts: readonly HogSourceHunt[],
  animal: string,
  landCounties: readonly string[],
  zoneCounties: ReadonlyMap<string, readonly string[]>,
  rule: CorpsSeasonRule,
): HogSourceHunt[][] {
  const usable = hunts.filter(
    (h) =>
      h.animal === animal &&
      h.startDate !== null &&
      !rule.excludedWeapons.includes(h.weaponType) &&
      !rule.privateLandsName.test(h.locationName) &&
      !h.tags.some((t) => SPECIALTY.has(t)),
  );
  const counties = new Set(landCounties);
  const zones = new Map<string, HogSourceHunt[]>();
  for (const h of usable) {
    if (h.locationType !== 'County Zone' || rule.countyListName.test(h.locationName)) continue;
    const covered = h.counties.length > 0 ? h.counties : (zoneCounties.get(h.locationName) ?? []);
    if (!covered.some((c) => counties.has(c))) continue;
    zones.set(h.locationName, [...(zones.get(h.locationName) ?? []), h]);
  }
  if (zones.size > 0) return [...zones.values()];
  const statewide = usable.filter((h) => h.locationType === 'Statewide');
  const publicOnes = statewide.filter((h) => rule.publicLandsName.test(h.locationName));
  const chosen = publicOnes.length > 0 ? publicOnes : statewide;
  return chosen.length > 0 ? [chosen] : [];
}

const DAY_MS = 86_400_000;
const dayOf = (iso: string | null): number => Date.parse(`${iso ?? ''}T00:00:00Z`) / DAY_MS;
const isoOf = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10);
const lastDayOf = (h: HogSourceHunt): number => dayOf(h.endDate ?? h.startDate);

/** One open day of a Corps hunt: the seasons covering it and the tags they all share. */
interface CorpsDay {
  readonly key: string;
  readonly tags: readonly string[];
  readonly sources: readonly HogSourceHunt[];
}

/**
 * Day by day over the zones' seasons: a day is open only when every zone has a season open on it, so
 * no day shows open where part of the land is closed. Tags (with `keepTags`) are those every covering
 * season shares.
 */
function corpsDays(zones: readonly (readonly HogSourceHunt[])[], keepTags: boolean): Map<number, CorpsDay> {
  const out = new Map<number, CorpsDay>();
  const all = zones.flat();
  if (all.length === 0) return out;
  const first = Math.min(...all.map((h) => dayOf(h.startDate)));
  const last = Math.max(...all.map(lastDayOf));
  for (let day = first; day <= last; day++) {
    const covering = zones.map((zone) => zone.filter((h) => dayOf(h.startDate) <= day && day <= lastDayOf(h)));
    if (covering.some((c) => c.length === 0)) continue;
    const sources = covering.flat();
    const tags = keepTags
      ? (sources[0]?.tags ?? []).filter((t) => !SPECIALTY.has(t) && sources.every((h) => h.tags.includes(t)))
      : [];
    out.set(day, { key: tags.join('|'), tags, sources });
  }
  return out;
}

interface CorpsRun {
  readonly from: number;
  to: number;
  readonly day: CorpsDay;
  readonly sources: HogSourceHunt[];
}

/** Consecutive open days with the same tags, as runs. */
function corpsRuns(days: ReadonlyMap<number, CorpsDay>): CorpsRun[] {
  const runs: CorpsRun[] = [];
  for (const [day, info] of [...days.entries()].sort((a, b) => a[0] - b[0])) {
    const last = runs.at(-1);
    if (last?.to === day - 1 && last.day.key === info.key) {
      last.to = day;
      for (const s of info.sources) if (!last.sources.includes(s)) last.sources.push(s);
      continue;
    }
    runs.push({ from: day, to: day, day: info, sources: [...info.sources] });
  }
  return runs;
}

/** "Follows Georgia's seasons: Deer · Archery, Zone Cyan, 2026-09-12 – 2026-10-09; …". */
export function corpsSourceText(seasons: readonly HogSourceHunt[]): string {
  const parts = [
    ...new Set(
      [...seasons]
        .sort((a, b) => (a.startDate ?? '').localeCompare(b.startDate ?? '') || a.id - b.id)
        .map((s) => {
          const dates =
            s.endDate === null || s.endDate === s.startDate
              ? (s.startDate ?? '')
              : `${s.startDate ?? ''} – ${s.endDate}`;
          return `${s.animal} · ${s.weaponType}, ${s.locationName}, ${dates}`;
        }),
    ),
  ];
  return `Follows Georgia’s seasons: ${parts.join('; ')}`;
}

/**
 * A rule-made row's notes: the project's note, then the bag rules of the seasons it follows (each
 * distinct note once, in the seasons' order: a lake in two zones gets both). A hunt that follows
 * another animal's seasons (`during`: hogs during deer season) gets only the project's note, since
 * that animal's bag rules don't apply to it. Each part ends a sentence, so one never runs into the next.
 */
export function corpsNotes(wanted: CorpsHunt, sources: readonly HogSourceHunt[]): string {
  const zone = wanted.during === null ? sources.map((s) => s.bagLimitNotes) : [];
  const parts = [...new Set([wanted.note ?? '', ...zone].map((n) => n.trim()).filter((n) => n !== ''))];
  return parts.length < 2 ? (parts[0] ?? '') : parts.map((n) => (/[.!?]$/.test(n) ? n : `${n}.`)).join(' ');
}

/**
 * One hunt year's rule-made rows for these Corps lands. An animal the booklet (or staff) already lists
 * at the land that year gets none (`listed`: the land's own listing wins). Where the land spans zones,
 * only the days every zone is open count (`corpsDays`). A hunt cut to one weapon runs the animal's
 * seasons together under it (one row per run of open days, no tags: they differ between seasons); a
 * hunt with the seasons' own weapons gets one row per weapon and run of days with the same tags
 * (specialty tags never come along).
 */
export function corpsRows(
  seasonStartYear: number,
  lands: readonly CorpsLand[],
  hunts: readonly HogSourceHunt[],
  zoneCounties: ReadonlyMap<string, readonly string[]>,
  rule: CorpsSeasonRule,
  listed: ReadonlyMap<number, ReadonlySet<string>> = new Map(),
): HogRow[] {
  const rows: HogRow[] = [];
  for (const land of lands) {
    for (const wanted of land.project.hunts) {
      if (listed.get(land.publicLandId)?.has(wanted.animal)) continue;
      const zones = corpsSourceZones(hunts, wanted.during ?? wanted.animal, land.counties, zoneCounties, rule);
      const ownSeasons = wanted.weapon === null && wanted.during === null;
      const weapons =
        wanted.weapon === null ? [...new Set(zones.flat().map((h) => h.weaponType))].sort() : [wanted.weapon];
      for (const weapon of weapons) {
        const byWeapon = wanted.weapon === null ? zones.map((z) => z.filter((h) => h.weaponType === weapon)) : zones;
        for (const run of corpsRuns(corpsDays(byWeapon, ownSeasons))) {
          rows.push({
            seasonStartYear,
            publicLandId: land.publicLandId,
            locationType: 'Federal Land',
            locationName: land.name,
            counties: [...land.counties],
            animal: wanted.animal,
            weaponType: weapon,
            startDate: isoOf(run.from),
            endDate: isoOf(run.to),
            specifications: [...run.day.tags],
            bagLimitNotes: corpsNotes(wanted, run.sources),
            sourcePage: Math.min(...run.sources.map((s) => s.sourcePage)),
            sourceText: corpsSourceText(run.sources),
            sourceIds: run.sources.map((s) => s.id),
          });
        }
      }
    }
  }
  return rows.sort(
    (a, b) =>
      a.publicLandId - b.publicLandId ||
      a.animal.localeCompare(b.animal) ||
      (a.startDate ?? '').localeCompare(b.startDate ?? '') ||
      a.weaponType.localeCompare(b.weaponType),
  );
}

/** `HuntDto.corps` and `PublicLandDto.corps`: the project a hunt or land belongs to. */
export interface CorpsProjectDto {
  readonly key: string;
  readonly name: string;
  readonly phone: string | null;
  readonly url: string | null;
  readonly permit: { readonly needed: PermitNeed; readonly text: string | null; readonly url: string | null };
  readonly rules: readonly string[];
  readonly as_of: string;
}

/** `HuntDto.corps`: the project, and whether the site made this hunt from the project's rules. */
export interface HuntCorpsDto extends CorpsProjectDto {
  readonly rule_made: boolean;
}

/** `PublicLandDto.corps`: the project and the hunts its rules allow. */
export interface LandCorpsDto extends CorpsProjectDto {
  readonly hunts: readonly {
    readonly animal: string;
    readonly weapon: string | null;
    readonly during: string | null;
    readonly note: string | null;
  }[];
}

export function toCorpsProjectDto(p: CorpsProject): CorpsProjectDto {
  return {
    key: p.key,
    name: p.name,
    phone: p.phone,
    url: p.url,
    permit: { ...p.permit },
    rules: [...p.rules],
    as_of: p.as_of,
  };
}
