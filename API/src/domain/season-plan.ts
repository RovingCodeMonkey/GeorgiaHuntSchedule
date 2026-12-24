/**
 * Pure deterministic season planner (`docs/plans/2026-12-ai-hunt-planning/README.md`).
 *
 * Turns target days (named dates, weekdays, free dates, or default weekends) minus avoided/booked
 * days into contiguous runs, fills each run with the best non-quota hunt according to the hunter's
 * priority order (rut and Bonus as yes/no first, then already-in-plan/booked avoidance, peak-rut day
 * count, numeric priorities, and hunt id), merges adjacent same-place trips, and compiles the
 * separate "Worth applying for" quota list with deadlines.
 */
import { z } from 'zod';
import { DayRangeSchema, nextDay, normalizeDays, previousDay, subtractDays, type DayRange } from './mark-days.js';
import { WeekdaySchema, type Weekday } from './hunt.js';
import { rutStages, type LandRut } from './rut.js';
import type { StoredHunt } from './stores.js';
import { SPECIALTY_TAGS } from './vocabulary.js';

export const PLAN_PRIORITIES = ['peak_rut', 'bonus', 'success', 'distance'] as const;
export type PlanPriority = (typeof PLAN_PRIORITIES)[number];

export const DEFAULT_PLAN_PRIORITIES: readonly PlanPriority[] = ['peak_rut', 'bonus', 'success', 'distance'];
export const DEFAULT_MAX_TRIP_DAYS = 7;
export const DEFAULT_WEEKDAYS: readonly Weekday[] = ['Sat', 'Sun'];
export const PLAN_DISCLAIMER = 'Confirm dates in the official regulations before you go.';

export const PLAN_DAYS_SOURCES = ['named', 'free_dates', 'weekends'] as const;
export type PlanDaysSource = (typeof PLAN_DAYS_SOURCES)[number];

export const PlanNearSchema = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  max_miles: z.number().positive().max(1000).optional(),
});
export type PlanNear = z.infer<typeof PlanNearSchema>;

export const PlanDaysInputSchema = z.object({
  weekdays: z.array(WeekdaySchema).min(1).max(7).optional(),
  ranges: z.array(DayRangeSchema).min(1).max(200).optional(),
  avoid: z.array(DayRangeSchema).max(200).optional(),
});
export type PlanDaysInput = z.infer<typeof PlanDaysInputSchema>;

export const SeasonPlanInputSchema = z.object({
  season: z.number().int().min(2000).max(2100).optional(),
  animals: z.array(z.string().trim().min(1).max(60)).min(1).max(20).optional(),
  weapons: z.array(z.string().trim().min(1).max(80)).min(1).max(20).optional(),
  days: PlanDaysInputSchema.optional(),
  days_source: z.enum(PLAN_DAYS_SOURCES).optional(),
  max_trip_days: z.number().int().min(1).max(30).default(DEFAULT_MAX_TRIP_DAYS),
  priorities: z
    .array(z.enum(PLAN_PRIORITIES))
    .min(1)
    .max(PLAN_PRIORITIES.length)
    .refine((list) => new Set(list).size === list.length, { error: 'Priorities must not repeat' })
    .optional(),
  near: PlanNearSchema.optional(),
  max_trips: z.number().int().min(1).max(60).optional(),
  include_specialty: z.boolean().default(false),
  today: z.iso.date().optional(),
});
export type SeasonPlanInput = z.input<typeof SeasonPlanInputSchema>;
export type ParsedSeasonPlanInput = z.output<typeof SeasonPlanInputSchema>;

export interface PlanQuotaDeadlineDto {
  readonly animal: string;
  readonly open: string;
  readonly close: string;
  readonly source_url: string;
  readonly closed: boolean;
  readonly closed_message: string | null;
}

export interface PlanRutSourceDto {
  readonly key: string;
  readonly name: string;
  readonly url: string;
}

export interface PlanBookedHuntDto {
  readonly hunt_id: number;
  readonly location_name: string;
  readonly animal: string;
  readonly weapon_type: string;
  readonly days: readonly DayRange[];
}

export interface PlanAlternativeDto {
  readonly hunt_id: number;
  readonly public_land_id: number | null;
  readonly location_name: string;
  readonly counties: readonly string[];
  readonly animal: string;
  readonly weapon_type: string;
  readonly start_date: string | null;
  readonly end_date: string | null;
  readonly days: readonly DayRange[];
  readonly specifications: readonly string[];
  readonly bag_limit_notes: string;
  readonly source_page: number;
  readonly peak_rut_days: number;
  readonly rut_counties: readonly string[];
  readonly rut_low_sample: boolean;
  readonly avg_success: number | null;
  readonly avg_seasons: number | null;
  readonly distance_miles: number | null;
  readonly reason: string;
}

export interface PlanTripDto extends PlanAlternativeDto {
  readonly alternatives: readonly PlanAlternativeDto[];
}

export interface PlanQuotaHuntDto {
  readonly hunt_id: number;
  readonly public_land_id: number | null;
  readonly location_name: string;
  readonly counties: readonly string[];
  readonly animal: string;
  readonly weapon_type: string;
  readonly start_date: string | null;
  readonly end_date: string | null;
  readonly specifications: readonly string[];
  readonly bag_limit_notes: string;
  readonly source_page: number;
  readonly peak_rut_days: number;
  readonly rut_counties: readonly string[];
  readonly rut_low_sample: boolean;
  readonly avg_success: number | null;
  readonly avg_seasons: number | null;
  readonly distance_miles: number | null;
  readonly reason: string;
}

export interface PlanQuotaListDto {
  readonly deadlines: readonly PlanQuotaDeadlineDto[];
  readonly closed: boolean;
  readonly closed_message: string | null;
  readonly hunts: readonly PlanQuotaHuntDto[];
}

export interface PlanOpenDaysDto {
  readonly from: string;
  readonly to: string;
  readonly reason: string;
}

export interface SeasonPlanResult {
  readonly season: number;
  readonly state: string;
  readonly days_source: PlanDaysSource;
  readonly target_days: readonly DayRange[];
  readonly booked: readonly PlanBookedHuntDto[];
  readonly trips: readonly PlanTripDto[];
  readonly totals: {
    readonly trips: number;
    readonly days: number;
    readonly peak_rut_days: number;
    readonly bonus_hunts: number;
  };
  readonly open_days: readonly PlanOpenDaysDto[];
  readonly quota: PlanQuotaListDto;
  readonly rut_source: PlanRutSourceDto | null;
  readonly disclaimer: string;
}

export interface PlanHuntEntry {
  readonly hunt: StoredHunt;
  readonly rut: LandRut | null;
}

export interface PlanSeasonOptions {
  readonly season: number;
  readonly state: string;
  readonly animals: readonly string[];
  readonly weapons?: readonly string[] | undefined;
  readonly days?: PlanDaysInput | undefined;
  readonly daysSource?: PlanDaysSource | undefined;
  readonly maxTripDays?: number | undefined;
  readonly priorities?: readonly PlanPriority[] | undefined;
  readonly maxMiles?: number | undefined;
  readonly maxTrips?: number | undefined;
  readonly includeSpecialty?: boolean | undefined;
  readonly entries: readonly PlanHuntEntry[];
  readonly booked?: readonly PlanBookedHuntDto[] | undefined;
  readonly quotaDeadlines?: readonly PlanQuotaDeadlineDto[] | undefined;
  readonly rutSource?: PlanRutSourceDto | null | undefined;
}

const WEEKDAY_ORDER: readonly Weekday[] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_SPEC_RE = /^Days:\s*(.+)$/i;
const SPECIALTY_TAG_SET: ReadonlySet<string> = new Set(SPECIALTY_TAGS);

/** Day of week (UTC, ISO YYYY-MM-DD) matching `Weekday`. */
export function weekdayOf(iso: string): Weekday {
  const index = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return WEEKDAY_ORDER[index] ?? 'Sun';
}

/** Inclusive count of calendar days across one or more non-overlapping ranges. */
export function countDays(ranges: readonly DayRange[]): number {
  let total = 0;
  for (const r of normalizeDays(ranges)) {
    const start = Date.parse(`${r.from}T00:00:00Z`);
    const end = Date.parse(`${r.to}T00:00:00Z`);
    if (end >= start) total += Math.round((end - start) / 86_400_000) + 1;
  }
  return total;
}

/** Expands inclusive date ranges to sorted distinct ISO day strings. */
export function expandRanges(ranges: readonly DayRange[]): string[] {
  const out: string[] = [];
  for (const r of normalizeDays(ranges)) {
    let day = r.from;
    while (day <= r.to) {
      out.push(day);
      day = nextDay(day);
    }
  }
  return out;
}

/** Collapses sorted ISO day strings into merged inclusive `DayRange`s. */
export function collapseDays(days: readonly string[]): DayRange[] {
  if (days.length === 0) return [];
  return normalizeDays(days.map((d) => ({ from: d, to: d })));
}

/** Parses `"Days: Wed, Sat"` from a hunt's `specifications` array; null means every day of the week. */
export function parseAllowedWeekdays(specifications: readonly string[]): ReadonlySet<Weekday> | null {
  for (const spec of specifications) {
    const match = DAY_SPEC_RE.exec(spec.trim());
    if (!match?.[1]) continue;
    const found = new Set<Weekday>();
    for (const token of match[1].split(/[,\s/]+/)) {
      const parsed = WeekdaySchema.safeParse(token.trim());
      if (parsed.success) found.add(parsed.data);
    }
    if (found.size > 0) return found;
  }
  return null;
}

interface PeakLookup {
  isPeak(day: string): boolean;
  peakInfo(days: readonly string[]): { count: number; counties: string[]; lowSample: boolean };
}

function buildPeakLookup(entry: PlanHuntEntry, season: number): PeakLookup {
  if (entry.hunt.animal.toLowerCase() !== 'deer' || !entry.rut || entry.rut.parts.length === 0) {
    return {
      isPeak: () => false,
      peakInfo: () => ({ count: 0, counties: [], lowSample: false }),
    };
  }
  const peakParts = entry.rut.parts.map((part) => {
    const stage = rutStages(part.peak_start, season).find((s) => s.key === 'peak');
    return {
      from: stage?.from ?? '',
      to: stage?.to ?? '',
      counties: part.counties,
      lowSample: part.low_sample,
    };
  });
  const matchingParts = (day: string): typeof peakParts =>
    peakParts.filter((p) => p.from !== '' && p.from <= day && day <= p.to);
  return {
    isPeak: (day) => matchingParts(day).length > 0,
    peakInfo: (days) => {
      let count = 0;
      const counties = new Set<string>();
      let lowSample = false;
      for (const day of days) {
        const hit = matchingParts(day);
        if (hit.length > 0) {
          count += 1;
          for (const p of hit) {
            for (const c of p.counties) counties.add(c);
            if (p.lowSample) lowSample = true;
          }
        }
      }
      return { count, counties: [...counties].sort((a, b) => a.localeCompare(b)), lowSample };
    },
  };
}

interface PreparedCandidate {
  readonly entry: PlanHuntEntry;
  readonly allowedWeekdays: ReadonlySet<Weekday> | null;
  readonly isQuota: boolean;
  readonly isBonus: boolean;
  readonly peak: PeakLookup;
  readonly avgSuccess: number | null;
  readonly distanceMiles: number | null;
}

interface ScoredChoice {
  readonly candidate: PreparedCandidate;
  readonly days: readonly string[];
  readonly ranges: readonly DayRange[];
  readonly peakDays: number;
  readonly peakCounties: readonly string[];
  readonly peakLowSample: boolean;
  readonly coveredDays: number;
  readonly alreadyUsed: boolean;
}

function isSpecialtyHunt(hunt: StoredHunt): boolean {
  return hunt.specificationTags.some((tag) => SPECIALTY_TAG_SET.has(tag));
}

function prepareCandidates(options: PlanSeasonOptions): PreparedCandidate[] {
  const animalSet = new Set(options.animals.map((a) => a.trim().toLowerCase()));
  const weaponSet =
    options.weapons && options.weapons.length > 0 ? new Set(options.weapons.map((w) => w.trim().toLowerCase())) : null;
  const includeSpecialty = options.includeSpecialty ?? false;
  const maxMiles = options.maxMiles;

  const out: PreparedCandidate[] = [];
  for (const entry of options.entries) {
    const h = entry.hunt;
    if (h.seasonStartYear !== options.season) continue;
    if (!animalSet.has(h.animal.toLowerCase())) continue;
    if (weaponSet && !weaponSet.has(h.weapon_type.toLowerCase())) continue;
    if (h.start_date === null || h.end_date === null || h.start_date > h.end_date) continue;
    if (h.origin === 'hog-rule') continue;
    if (maxMiles !== undefined && (h.distanceMiles === null || h.distanceMiles > maxMiles)) continue;
    const isQuota = h.specificationTags.includes('Quota');
    // Specialty hunts (Youth, Veteran, Mobility-Impaired, Specialty, Hunt & Learn) are hidden unless asked for;
    // Quota hunts are evaluated separately for the "Worth applying for" list.
    if (!includeSpecialty && !isQuota && isSpecialtyHunt(h)) continue;
    if (!includeSpecialty && isQuota && h.specificationTags.some((t) => t !== 'Quota' && SPECIALTY_TAG_SET.has(t))) {
      continue;
    }
    out.push({
      entry,
      allowedWeekdays: parseAllowedWeekdays(h.specifications),
      isQuota,
      isBonus: h.specificationTags.includes('Bonus'),
      peak: buildPeakLookup(entry, options.season),
      avgSuccess: h.harvest?.avgSuccess ?? null,
      distanceMiles: h.distanceMiles,
    });
  }
  return out;
}

/** Filters days from a contiguous run where the hunt is open (respecting `"Days: Wed, Sat"`). */
function coveredDaysIn(candidate: PreparedCandidate, runDays: readonly string[]): string[] {
  const start = candidate.entry.hunt.start_date ?? '';
  const end = candidate.entry.hunt.end_date ?? '';
  const allowed = candidate.allowedWeekdays;
  return runDays.filter((d) => d >= start && d <= end && (allowed === null || allowed.has(weekdayOf(d))));
}

/**
 * Picks the best contiguous stretch of up to `maxTripDays` calendar days inside `runDays` for a
 * candidate: most peak-rut days, then most covered days, then earliest start date.
 */
function bestStretch(
  candidate: PreparedCandidate,
  runDays: readonly string[],
  maxTripDays: number,
): {
  stretchDays: string[];
  covered: string[];
  peakDays: number;
  peakCounties: string[];
  peakLowSample: boolean;
} | null {
  const covered = coveredDaysIn(candidate, runDays);
  if (covered.length === 0) return null;
  if (runDays.length <= maxTripDays) {
    const info = candidate.peak.peakInfo(covered);
    return {
      stretchDays: [...runDays],
      covered,
      peakDays: info.count,
      peakCounties: info.counties,
      peakLowSample: info.lowSample,
    };
  }
  const coveredSet = new Set(covered);
  let best: { startIdx: number; endIdx: number; peakDays: number; coveredCount: number } | null = null;
  for (let startIdx = 0; startIdx < runDays.length; startIdx += 1) {
    const first = runDays[startIdx];
    if (!first || !coveredSet.has(first)) continue;
    const limitIdx = Math.min(runDays.length - 1, startIdx + maxTripDays - 1);
    let lastCoveredIdx = startIdx;
    let peakCount = 0;
    let coveredCount = 0;
    for (let j = startIdx; j <= limitIdx; j += 1) {
      const day = runDays[j];
      if (!day) continue;
      if (coveredSet.has(day)) {
        lastCoveredIdx = j;
        coveredCount += 1;
        if (candidate.peak.isPeak(day)) peakCount += 1;
      }
    }
    const candidateScore = { startIdx, endIdx: lastCoveredIdx, peakDays: peakCount, coveredCount };
    if (
      !best ||
      candidateScore.peakDays > best.peakDays ||
      (candidateScore.peakDays === best.peakDays && candidateScore.coveredCount > best.coveredCount) ||
      (candidateScore.peakDays === best.peakDays &&
        candidateScore.coveredCount === best.coveredCount &&
        candidateScore.startIdx < best.startIdx)
    ) {
      best = candidateScore;
    }
  }
  if (!best) return null;
  const windowDays = runDays.slice(best.startIdx, best.endIdx + 1);
  const windowCovered = windowDays.filter((d) => coveredSet.has(d));
  const info = candidate.peak.peakInfo(windowCovered);
  return {
    stretchDays: windowCovered,
    covered: windowCovered,
    peakDays: info.count,
    peakCounties: info.counties,
    peakLowSample: info.lowSample,
  };
}

function compareNumeric(priority: 'success' | 'distance', a: ScoredChoice, b: ScoredChoice): number {
  if (priority === 'success') {
    if (a.candidate.avgSuccess === null && b.candidate.avgSuccess === null) return 0;
    if (a.candidate.avgSuccess === null) return 1;
    if (b.candidate.avgSuccess === null) return -1;
    return b.candidate.avgSuccess - a.candidate.avgSuccess;
  }
  if (a.candidate.distanceMiles === null && b.candidate.distanceMiles === null) return 0;
  if (a.candidate.distanceMiles === null) return 1;
  if (b.candidate.distanceMiles === null) return -1;
  return a.candidate.distanceMiles - b.candidate.distanceMiles;
}

/**
 * Compares two candidate choices by the plan's exact rule:
 * 1. Boolean priorities (`peak_rut`, `bonus`) and any numeric priorities in the hunter's order;
 *    specifically, when a numeric priority follows the boolean ones (the default order),
 *    already-used/booked avoidance and peak-rut day count break ties before `success`/`distance`.
 * 2. Lower `hunt.id` breaks any remaining tie for complete determinism.
 */
export function compareChoices(a: ScoredChoice, b: ScoredChoice, priorities: readonly PlanPriority[]): number {
  const seenNumeric: ('success' | 'distance')[] = [];
  let tieBreakersDone = false;

  const runTieBreakers = (): number => {
    if (tieBreakersDone) return 0;
    tieBreakersDone = true;
    // Unused (neither in plan nor already booked) beats reused.
    if (a.alreadyUsed !== b.alreadyUsed) return a.alreadyUsed ? 1 : -1;
    // More days in estimated peak rut wins.
    if (a.peakDays !== b.peakDays) return b.peakDays - a.peakDays;
    // If neither has peak rut days, more covered days wins.
    if (a.peakDays === 0 && b.peakDays === 0 && a.coveredDays !== b.coveredDays) {
      return b.coveredDays - a.coveredDays;
    }
    return 0;
  };

  for (const p of priorities) {
    if (p === 'peak_rut') {
      const aHas = a.peakDays > 0 ? 1 : 0;
      const bHas = b.peakDays > 0 ? 1 : 0;
      if (aHas !== bHas) return bHas - aHas;
    } else if (p === 'bonus') {
      const aHas = a.candidate.isBonus ? 1 : 0;
      const bHas = b.candidate.isBonus ? 1 : 0;
      if (aHas !== bHas) return bHas - aHas;
    } else {
      const tb = runTieBreakers();
      if (tb !== 0) return tb;
      seenNumeric.push(p);
      const cmp = compareNumeric(p, a, b);
      if (cmp !== 0) return cmp;
    }
  }

  const tb = runTieBreakers();
  if (tb !== 0) return tb;

  for (const fallback of ['success', 'distance'] as const) {
    if (seenNumeric.includes(fallback)) continue;
    const cmp = compareNumeric(fallback, a, b);
    if (cmp !== 0) return cmp;
  }

  return a.candidate.entry.hunt.id - b.candidate.entry.hunt.id;
}

function buildReason(choice: ScoredChoice): string {
  const parts: string[] = [];
  const animalLower = choice.candidate.entry.hunt.animal.toLowerCase();
  if (choice.peakDays > 0) {
    const countyNote = choice.peakCounties.length > 0 ? ` (${choice.peakCounties.join(', ')})` : '';
    const certainty = choice.peakLowSample ? ', less certain' : '';
    parts.push(
      `${String(choice.peakDays)} ${choice.peakDays === 1 ? 'day' : 'days'} in estimated peak rut${countyNote}${certainty}`,
    );
  }
  if (choice.candidate.isBonus) parts.push('Bonus hunt');
  if (choice.candidate.avgSuccess !== null) {
    const pct = Math.round(choice.candidate.avgSuccess * 100);
    parts.push(`${String(pct)}% avg ${animalLower} per hunter who checked in`);
  }
  if (choice.candidate.distanceMiles !== null) {
    parts.push(`${String(Math.round(choice.candidate.distanceMiles))} mi away`);
  }
  return parts.length > 0
    ? parts.join(' · ')
    : `Open ${String(choice.coveredDays)} ${choice.coveredDays === 1 ? 'day' : 'days'}`;
}

function toAlternativeDto(choice: ScoredChoice): PlanAlternativeDto {
  const h = choice.candidate.entry.hunt;
  return {
    hunt_id: h.id,
    public_land_id: h.publicLandId,
    location_name: h.location_name,
    counties: h.counties,
    animal: h.animal,
    weapon_type: h.weapon_type,
    start_date: h.start_date,
    end_date: h.end_date,
    days: choice.ranges,
    specifications: h.specificationTags,
    bag_limit_notes: h.bag_limit_notes,
    source_page: h.source_page,
    peak_rut_days: choice.peakDays,
    rut_counties: choice.peakCounties,
    rut_low_sample: choice.peakLowSample,
    avg_success: h.harvest?.avgSuccess ?? null,
    avg_seasons: h.harvest?.avgSeasons ?? null,
    distance_miles: h.distanceMiles,
    reason: buildReason(choice),
  };
}

function emptyRunReason(options: PlanSeasonOptions): string {
  const animals = options.animals.map((a) => a.toLowerCase()).join('/');
  const dist = options.maxMiles !== undefined ? ` within ${String(Math.round(options.maxMiles))} miles` : '';
  return `No ${animals} hunt open${dist}`;
}

/** Resolves `days` input into merged contiguous target ranges, subtracting `avoid`. */
export function resolveTargetRuns(
  days: PlanDaysInput | undefined,
  seasonSpan: DayRange | null,
  explicitSource?: PlanDaysSource,
): { runs: DayRange[]; source: PlanDaysSource } {
  const avoid = days?.avoid ?? [];
  const hasRanges = (days?.ranges?.length ?? 0) > 0;
  const hasWeekdays = (days?.weekdays?.length ?? 0) > 0;

  let source: PlanDaysSource;
  if (explicitSource) {
    source = explicitSource;
  } else if (
    hasRanges ||
    (hasWeekdays && !(days?.weekdays?.length === 2 && days.weekdays.includes('Sat') && days.weekdays.includes('Sun')))
  ) {
    source = 'named';
  } else {
    source = 'weekends';
  }

  let base: DayRange[] = [];
  if (hasRanges && days?.ranges) {
    const allowed = hasWeekdays ? new Set(days.weekdays) : null;
    if (allowed) {
      base = collapseDays(expandRanges(days.ranges).filter((d) => allowed.has(weekdayOf(d))));
    } else {
      base = normalizeDays(days.ranges);
    }
  } else if (seasonSpan) {
    const allowed = new Set<Weekday>(hasWeekdays && days?.weekdays ? days.weekdays : DEFAULT_WEEKDAYS);
    base = collapseDays(expandRanges([seasonSpan]).filter((d) => allowed.has(weekdayOf(d))));
  }

  const runs = avoid.length > 0 ? subtractDays(base, avoid) : base;
  return { runs, source };
}

interface RawTrip {
  readonly winner: ScoredChoice;
  readonly alternatives: readonly ScoredChoice[];
}

function scoreCandidatesForRun(
  candidates: readonly PreparedCandidate[],
  runDays: readonly string[],
  maxTripDays: number,
  priorities: readonly PlanPriority[],
  usedHuntIds: ReadonlySet<number>,
  bookedHuntIds: ReadonlySet<number>,
  isShortRun: boolean,
): ScoredChoice[] {
  const scored: ScoredChoice[] = [];
  for (const candidate of candidates) {
    const stretch = isShortRun
      ? bestStretch(candidate, runDays, runDays.length)
      : bestStretch(candidate, runDays, maxTripDays);
    if (!stretch) continue;
    const ranges = collapseDays(stretch.covered);
    scored.push({
      candidate,
      days: stretch.covered,
      ranges,
      peakDays: stretch.peakDays,
      peakCounties: stretch.peakCounties,
      peakLowSample: stretch.peakLowSample,
      coveredDays: stretch.covered.length,
      alreadyUsed: usedHuntIds.has(candidate.entry.hunt.id) || bookedHuntIds.has(candidate.entry.hunt.id),
    });
  }
  scored.sort((a, b) => compareChoices(a, b, priorities));
  return scored;
}

function splitLongRun(
  runDays: readonly string[],
  regularCandidates: readonly PreparedCandidate[],
  maxTripDays: number,
  priorities: readonly PlanPriority[],
  usedHuntIds: Set<number>,
  bookedHuntIds: ReadonlySet<number>,
  trips: RawTrip[],
  openDays: PlanOpenDaysDto[],
  openReason: string,
): void {
  if (runDays.length === 0) return;
  if (runDays.length === 1) {
    // A single day left over after carving a trip from a longer run stays open.
    const day = runDays[0];
    if (day) openDays.push({ from: day, to: day, reason: 'Single day left over' });
    return;
  }
  const scored = scoreCandidatesForRun(
    regularCandidates,
    runDays,
    maxTripDays,
    priorities,
    usedHuntIds,
    bookedHuntIds,
    false,
  );
  const winner = scored[0];
  if (!winner) {
    const first = runDays[0];
    const last = runDays.at(-1);
    if (first && last) openDays.push({ from: first, to: last, reason: openReason });
    return;
  }
  const alternatives = scored
    .slice(1)
    .filter((c) => c.candidate.entry.hunt.id !== winner.candidate.entry.hunt.id)
    .slice(0, 3);
  trips.push({ winner, alternatives });
  usedHuntIds.add(winner.candidate.entry.hunt.id);

  const firstChosen = winner.days[0];
  const lastChosen = winner.days.at(-1);
  if (!firstChosen || !lastChosen) return;
  const left = runDays.filter((d) => d < firstChosen);
  const right = runDays.filter((d) => d > lastChosen);
  if (left.length > 0) {
    splitLongRun(
      left,
      regularCandidates,
      maxTripDays,
      priorities,
      usedHuntIds,
      bookedHuntIds,
      trips,
      openDays,
      openReason,
    );
  }
  if (right.length > 0) {
    splitLongRun(
      right,
      regularCandidates,
      maxTripDays,
      priorities,
      usedHuntIds,
      bookedHuntIds,
      trips,
      openDays,
      openReason,
    );
  }
}

function mergeAdjacentTrips(raw: readonly RawTrip[]): RawTrip[] {
  const sorted = [...raw].sort((a, b) => (a.winner.days[0] ?? '').localeCompare(b.winner.days[0] ?? ''));
  const merged: RawTrip[] = [];
  for (const trip of sorted) {
    const prev = merged.at(-1);
    const prevEnd = prev?.winner.days.at(-1);
    const curStart = trip.winner.days[0];
    if (
      prev &&
      prevEnd &&
      curStart &&
      prev.winner.candidate.entry.hunt.id === trip.winner.candidate.entry.hunt.id &&
      nextDay(prevEnd) === curStart
    ) {
      const days = [...new Set([...prev.winner.days, ...trip.winner.days])].sort();
      const info = prev.winner.candidate.peak.peakInfo(days);
      const combined: ScoredChoice = {
        ...prev.winner,
        days,
        ranges: collapseDays(days),
        peakDays: info.count,
        peakCounties: info.counties,
        peakLowSample: info.lowSample,
        coveredDays: days.length,
      };
      merged[merged.length - 1] = { winner: combined, alternatives: prev.alternatives };
    } else {
      merged.push(trip);
    }
  }
  return merged;
}

/** Runs the deterministic season planner over preloaded hunt entries and rut data. */
export function planSeason(options: PlanSeasonOptions): SeasonPlanResult {
  const priorities = options.priorities && options.priorities.length > 0 ? options.priorities : DEFAULT_PLAN_PRIORITIES;
  const maxTripDays = options.maxTripDays ?? DEFAULT_MAX_TRIP_DAYS;
  const candidates = prepareCandidates(options);
  const regularCandidates = candidates.filter((c) => !c.isQuota);
  const quotaCandidates = candidates.filter((c) => c.isQuota);

  let minStart: string | null = null;
  let maxEnd: string | null = null;
  for (const c of regularCandidates) {
    const s = c.entry.hunt.start_date;
    const e = c.entry.hunt.end_date;
    if (!s || !e) continue;
    if (minStart === null || s < minStart) minStart = s;
    if (maxEnd === null || e > maxEnd) maxEnd = e;
  }
  const seasonSpan: DayRange | null = minStart !== null && maxEnd !== null ? { from: minStart, to: maxEnd } : null;

  const booked = options.booked ?? [];
  const bookedHuntIds = new Set(booked.map((b) => b.hunt_id));
  const bookedRanges = booked.flatMap((b) => b.days);

  const resolved = resolveTargetRuns(options.days, seasonSpan, options.daysSource);
  const runs = bookedRanges.length > 0 ? subtractDays(resolved.runs, bookedRanges) : resolved.runs;

  const usedHuntIds = new Set<number>();
  const rawTrips: RawTrip[] = [];
  const openDays: PlanOpenDaysDto[] = [];
  const openReason = emptyRunReason(options);

  for (const run of runs) {
    const runDays = expandRanges([run]);
    if (runDays.length <= 3) {
      const scored = scoreCandidatesForRun(
        regularCandidates,
        runDays,
        runDays.length,
        priorities,
        usedHuntIds,
        bookedHuntIds,
        true,
      );
      const winner = scored[0];
      if (!winner) {
        openDays.push({ from: run.from, to: run.to, reason: openReason });
        continue;
      }
      const alternatives = scored
        .slice(1)
        .filter((c) => c.candidate.entry.hunt.id !== winner.candidate.entry.hunt.id)
        .slice(0, 3);
      rawTrips.push({ winner, alternatives });
      usedHuntIds.add(winner.candidate.entry.hunt.id);
    } else {
      splitLongRun(
        runDays,
        regularCandidates,
        maxTripDays,
        priorities,
        usedHuntIds,
        bookedHuntIds,
        rawTrips,
        openDays,
        openReason,
      );
    }
  }

  let trips = mergeAdjacentTrips(rawTrips);

  // `max_trips`: keep the best trips by the same comparison, not just the earliest, then re-sort chronologically.
  if (options.maxTrips !== undefined && trips.length > options.maxTrips) {
    trips = [...trips]
      .sort((a, b) => compareChoices(a.winner, b.winner, priorities))
      .slice(0, options.maxTrips)
      .sort((a, b) => (a.winner.days[0] ?? '').localeCompare(b.winner.days[0] ?? ''));
  }

  const tripDtos: PlanTripDto[] = trips.map((t) => ({
    ...toAlternativeDto(t.winner),
    alternatives: t.alternatives.map(toAlternativeDto),
  }));

  const sortedOpenDays = [...openDays].sort((a, b) => a.from.localeCompare(b.from));
  const mergedOpenDays: PlanOpenDaysDto[] = [];
  for (const item of sortedOpenDays) {
    const prev = mergedOpenDays.at(-1);
    if (prev?.reason === item.reason && item.from <= nextDay(prev.to)) {
      mergedOpenDays[mergedOpenDays.length - 1] = {
        from: prev.from,
        to: item.to > prev.to ? item.to : prev.to,
        reason: prev.reason,
      };
    } else {
      mergedOpenDays.push(item);
    }
  }

  // Quota list ("Worth applying for") for the same target days.
  const deadlines = options.quotaDeadlines ?? [];
  const allClosed = deadlines.length > 0 && deadlines.every((d) => d.closed);
  const closedMessage = allClosed ? (deadlines[0]?.closed_message ?? 'Applications closed') : null;
  const quotaHunts: PlanQuotaHuntDto[] = [];
  if (!allClosed) {
    const allTargetDays = expandRanges(runs);
    const openAnimals = new Set(
      deadlines.length === 0
        ? options.animals.map((a) => a.toLowerCase())
        : deadlines.filter((d) => !d.closed).map((d) => d.animal.toLowerCase()),
    );
    const quotaPool = quotaCandidates.filter((c) => openAnimals.has(c.entry.hunt.animal.toLowerCase()));
    const scoredQuota = scoreCandidatesForRun(
      quotaPool,
      allTargetDays,
      maxTripDays,
      priorities,
      new Set(),
      bookedHuntIds,
      true,
    );
    // Deduplicate by hunt id and keep top 10.
    const seenQuota = new Set<number>();
    for (const q of scoredQuota) {
      if (seenQuota.has(q.candidate.entry.hunt.id)) continue;
      seenQuota.add(q.candidate.entry.hunt.id);
      const dto = toAlternativeDto(q);
      quotaHunts.push({
        hunt_id: dto.hunt_id,
        public_land_id: dto.public_land_id,
        location_name: dto.location_name,
        counties: dto.counties,
        animal: dto.animal,
        weapon_type: dto.weapon_type,
        start_date: dto.start_date,
        end_date: dto.end_date,
        specifications: dto.specifications,
        bag_limit_notes: dto.bag_limit_notes,
        source_page: dto.source_page,
        peak_rut_days: dto.peak_rut_days,
        rut_counties: dto.rut_counties,
        rut_low_sample: dto.rut_low_sample,
        avg_success: dto.avg_success,
        avg_seasons: dto.avg_seasons,
        distance_miles: dto.distance_miles,
        reason: dto.reason,
      });
      if (quotaHunts.length >= 10) break;
    }
  }

  return {
    season: options.season,
    state: options.state,
    days_source: resolved.source,
    target_days: runs,
    booked,
    trips: tripDtos,
    totals: {
      trips: tripDtos.length,
      days: tripDtos.reduce((sum, t) => sum + countDays(t.days), 0),
      peak_rut_days: tripDtos.reduce((sum, t) => sum + t.peak_rut_days, 0),
      bonus_hunts: tripDtos.filter((t) => t.specifications.includes('Bonus')).length,
    },
    open_days: mergedOpenDays,
    quota: {
      deadlines,
      closed: allClosed,
      closed_message: closedMessage,
      hunts: quotaHunts,
    },
    rut_source: options.rutSource ?? null,
    disclaimer: PLAN_DISCLAIMER,
  };
}

/** Shifts a `DayRange` safely backwards (used by tests/helpers). */
export function rangeOfDays(from: string, to: string): DayRange {
  return from <= to ? { from, to } : { from: previousDay(to), to };
}
