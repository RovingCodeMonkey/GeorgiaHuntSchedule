/**
 * Deer rut timing: Georgia DNR and UGA's county rut map gives one peak week per county (the week
 * of peak deer movement, the same every year). Stages are our estimate around that week, anchored
 * to each county's own peak. Pure, and exported to the Web as `@ga-hunts/api/rut`, so stage dates
 * are computed by one function on both sides.
 */
import { z } from 'zod';

export const RUT_FORMAT = 'ga-hunts/rut/v1';

/**
 * The stages, in order, as days from P (the first day of the county's peak week). Contiguous and
 * not overlapping: every day from P−28 to P+41 has exactly one stage. Changing an offset here
 * changes it everywhere.
 */
export const RUT_STAGES = [
  { key: 'pre', label: 'Pre-rut', from: -28, to: -15 },
  { key: 'chasing', label: 'Seeking & chasing', from: -14, to: -1 },
  { key: 'peak', label: 'Peak breeding', from: 0, to: 13 },
  { key: 'post', label: 'Post-rut', from: 14, to: 27 },
  { key: 'second', label: 'Second rut', from: 28, to: 41 },
] as const;

export type RutStageKey = (typeof RUT_STAGES)[number]['key'];
export const RUT_STAGE_KEYS = ['pre', 'chasing', 'peak', 'post', 'second'] as const satisfies readonly RutStageKey[];

/** One stage's dates for one county and hunt year (ISO, inclusive). */
export interface RutStageDates {
  readonly key: RutStageKey;
  readonly label: string;
  readonly from: string;
  readonly to: string;
}

/** "MM-DD". */
export const PeakStartSchema = z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Use MM-DD');

/**
 * The peak week's first day in a hunt year. Peaks from July on fall in the season's start year,
 * earlier ones in the next calendar year (Georgia's are all October to December).
 */
export function rutPeak(peakStart: string, seasonStartYear: number): string {
  const month = Number(peakStart.slice(0, 2));
  const year = month >= 7 ? seasonStartYear : seasonStartYear + 1;
  return `${String(year)}-${peakStart}`;
}

/** Every stage's dates for a county with this peak week, in the hunt year starting `seasonStartYear`. */
export function rutStages(peakStart: string, seasonStartYear: number): RutStageDates[] {
  const peak = rutPeak(peakStart, seasonStartYear);
  return RUT_STAGES.map((s) => ({ key: s.key, label: s.label, from: addDays(peak, s.from), to: addDays(peak, s.to) }));
}

/** The stage on an ISO date, or null outside P−28..P+41 ("No rut activity"). */
export function rutStageOn(peakStart: string, seasonStartYear: number, date: string): RutStageKey | null {
  return rutStages(peakStart, seasonStartYear).find((s) => s.from <= date && date <= s.to)?.key ?? null;
}

export function rutStageLabel(key: RutStageKey): string {
  return RUT_STAGES.find((s) => s.key === key)?.label ?? key;
}

/**
 * Six display zones grouping the 11 peak weeks (legend, Statewide map). Zones are never used for
 * matching or dates: those always use the county's own week.
 */
export const RUT_ZONES = [
  { key: 'R1', name: 'Mid–late October', last: '10-26' },
  { key: 'R2', name: 'Turn of November', last: '11-02' },
  { key: 'R3', name: 'Early November', last: '11-09' },
  { key: 'R4', name: 'Mid November', last: '11-16' },
  { key: 'R5', name: 'Late November', last: '11-30' },
  { key: 'R6', name: 'December', last: '12-31' },
] as const;

export type RutZone = (typeof RUT_ZONES)[number];

/** The display zone of a peak week ("MM-DD", October to December). */
export function rutZone(peakStart: string): RutZone {
  return RUT_ZONES.find((z) => peakStart <= z.last) ?? RUT_ZONES[5];
}

export const RutCountySchema = z.object({
  county: z.string().trim().min(1),
  peak_start: PeakStartSchema,
  /** Fewer than 100 collisions behind it (asterisked on DNR's map): shown as "Less certain". */
  low_sample: z.boolean(),
});
export type RutCounty = z.infer<typeof RutCountySchema>;

export const RutSourceSchema = z.object({
  /** Stable id of this map ("ga-dnr-dvc-2015"); a newer map gets a new key. */
  key: z.string().trim().min(1),
  name: z.string().trim().min(1),
  url: z.url(),
  pdf: z.url().optional(),
  method: z.string().optional(),
  note: z.string().optional(),
  tableau: z.url().optional(),
});
export type RutSource = z.infer<typeof RutSourceSchema>;

/** A rut map as committed (`seed/rut-ga.json`) and as exported. */
export const RutSeedSchema = z
  .object({
    format: z.literal(RUT_FORMAT),
    source: RutSourceSchema,
    counties: z.array(RutCountySchema).min(1),
  })
  .refine((s) => new Set(s.counties.map((c) => c.county.toLowerCase())).size === s.counties.length, {
    error: 'A county is listed twice',
  });
export type RutSeed = z.infer<typeof RutSeedSchema>;

/**
 * One part of an area: its counties that share a peak week (and the same certainty). An area
 * spanning several weeks has several parts; the app shows every part, never an average.
 */
export interface RutPart {
  readonly peak_start: string;
  readonly counties: readonly string[];
  /** Every county of this part is low-sample ("Less certain"). */
  readonly low_sample: boolean;
}

/** A land's rut, or null when none of its counties has rut data. */
export interface LandRut {
  readonly parts: readonly RutPart[];
}

/**
 * Groups a land's counties into parts by peak week, firm counties apart from low-sample ones, so a
 * "Less certain" tag sits only on the part it applies to. Earliest week first, then firm first;
 * counties sorted by name.
 */
export function rutParts(counties: readonly RutCounty[]): RutPart[] {
  const groups = new Map<string, { peak_start: string; low_sample: boolean; counties: string[] }>();
  for (const c of counties) {
    const key = `${c.peak_start}:${String(c.low_sample)}`;
    const group = groups.get(key) ?? { peak_start: c.peak_start, low_sample: c.low_sample, counties: [] };
    group.counties.push(c.county);
    groups.set(key, group);
  }
  return [...groups.values()]
    .sort((a, b) => a.peak_start.localeCompare(b.peak_start) || Number(a.low_sample) - Number(b.low_sample))
    .map((g) => ({
      peak_start: g.peak_start,
      counties: [...new Set(g.counties)].sort((x, y) => x.localeCompare(y)),
      low_sample: g.low_sample,
    }));
}

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
