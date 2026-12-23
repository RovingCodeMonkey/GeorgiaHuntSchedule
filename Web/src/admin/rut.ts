/**
 * The deer rut map's form and upload (pure): staff fix a county's peak week or its "Less certain"
 * flag in the map in use, or upload a new map. The server checks it again (Georgia's counties, the
 * format) and previews it before anything changes.
 */
import type { SourceFormInput } from './api';

export type RutMap = Extract<SourceFormInput, { counties: readonly { peak_start: string }[] }>;
export type RutMapCounty = RutMap['counties'][number];

/** True for the rut map among the forms' inputs. */
export function isRutMap(input: SourceFormInput): input is RutMap {
  return 'format' in input && 'counties' in input && !('areas' in input);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "11-03" → "Nov 3" (the week a county's peak starts). */
export function peakWeekLabel(peakStart: string): string {
  const [month, day] = peakStart.split('-').map(Number);
  const name = month === undefined ? undefined : MONTHS[month - 1];
  return name && day ? `${name} ${String(day)}` : peakStart;
}

/** Season order: weeks before July come after December (a January peak is late, not early). */
const seasonOrder = (peakStart: string): string => (peakStart < '07' ? `1${peakStart}` : `0${peakStart}`);

/** The map's peak weeks, earliest in the season first: the choices in each county's week select. */
export function rutWeeks(map: RutMap): string[] {
  return [...new Set(map.counties.map((c) => c.peak_start))].sort((a, b) =>
    seasonOrder(a).localeCompare(seasonOrder(b)),
  );
}

export function withPeak(map: RutMap, county: string, peakStart: string): RutMap {
  return {
    ...map,
    counties: map.counties.map((c) => (c.county === county ? { ...c, peak_start: peakStart } : c)),
  };
}

export function withLowSample(map: RutMap, county: string, lowSample: boolean): RutMap {
  return {
    ...map,
    counties: map.counties.map((c) => (c.county === county ? { ...c, low_sample: lowSample } : c)),
  };
}

/** Counties whose name starts a word with the filter (all when it is blank). */
export function filterCounties(map: RutMap, filter: string): RutMapCounty[] {
  const q = filter.trim().toLowerCase();
  if (q === '') return map.counties;
  return map.counties.filter((c) =>
    c.county
      .toLowerCase()
      .split(/[\s-]+/)
      .some((word) => word.startsWith(q)),
  );
}

/** What would change, in words ("Appling: Nov 3 → Nov 10 · Clay: no longer less certain"). */
export function rutChanges(from: RutMap, to: RutMap): string {
  const before = new Map(from.counties.map((c) => [c.county, c]));
  const parts = to.counties.flatMap((c) => {
    const old = before.get(c.county);
    if (!old) return [];
    const changes: string[] = [];
    if (old.peak_start !== c.peak_start) {
      changes.push(`${peakWeekLabel(old.peak_start)} → ${peakWeekLabel(c.peak_start)}`);
    }
    if (old.low_sample !== c.low_sample) changes.push(c.low_sample ? 'less certain' : 'no longer less certain');
    return changes.length === 0 ? [] : [`${c.county}: ${changes.join(', ')}`];
  });
  return parts.length === 0 ? 'No counties changed' : parts.join(' · ');
}

/** True when an upload needs the map's name, key and link typed beside it (a CSV holds only the counties). */
export function needsMapFields(fileName: string): boolean {
  return /\.csv$/i.test(fileName);
}
