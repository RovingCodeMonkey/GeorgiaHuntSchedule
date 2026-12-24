/**
 * What the public pages say without the app: for search engines, shared links, and readers without JavaScript
 * (`http/pages/`). The same facts as the app shows, read from the same stores, with nothing merged or left out silently.
 */
import type { SpecificationTag } from '../domain/hunt.js';
import type { Stores, StoredHunt } from '../domain/stores.js';
import { NOT_SPECIFIED } from '../domain/vocabulary.js';

/** One hunt as a line of the dates table. */
export interface PageHunt {
  /** null for a land whose entry in the booklet is only text: how to get a permit, where to look for dates. */
  readonly animal: string | null;
  /** null when the booklet names none. */
  readonly weapon: string | null;
  /** "Sep 12 – Oct 16, 2026", or why there are no dates. */
  readonly dates: string;
  /** ISO, for "First dates"; null when undated. */
  readonly start: string | null;
  /** The part of the land it is for, when the booklet names one other than the land itself. */
  readonly place: string | null;
  /** The rules shown on the hunt's card ("Quota: 30", "Youth"). */
  readonly rules: readonly string[];
  /** The booklet's own words about the hunt; empty for none. */
  readonly notes: string;
  /** Whether anyone may hunt, or only some people (youth, veterans…). */
  readonly forEveryone: boolean;
}

/** Tags of hunts for some people only. A quota hunt isn't one: anyone may apply. */
const LIMITED_TAGS: readonly string[] = [
  'Youth',
  'Mobility-Impaired',
  'Hunt & Learn',
  'Veteran',
  'Specialty',
] satisfies SpecificationTag[];

export interface AreaFacts {
  readonly id: number;
  readonly name: string;
  readonly counties: readonly string[];
  /** The latest hunt year, which the area page opens with; null before any booklet is imported. */
  readonly season: number | null;
  /** That year's hunts, soonest first. Hunts made by the feral hog rule are left out, as in the app's list. */
  readonly hunts: readonly PageHunt[];
}

export async function latestSeason(stores: Stores): Promise<number | null> {
  return (await stores.hunts.seasons()).at(-1) ?? null;
}

/** null for a land we don't have. */
export async function areaFacts(stores: Stores, id: number): Promise<AreaFacts | null> {
  const [land, season] = await Promise.all([stores.publicLands.get(id), latestSeason(stores)]);
  if (!land) return null;
  const { name, counties } = land;
  if (season === null) return { id, name, counties, season, hunts: [] };
  const { hunts } = await stores.hunts.searchHunts(
    { publicLandIds: [id], seasonStartYears: [season], hideHogRule: true },
    { sort: [{ key: 'start_date', descending: false }], limit: 1000 },
  );
  return { id, name, counties, season, hunts: hunts.map((h) => pageHunt(h, name)) };
}

/** The lands with a hunt in the latest hunt year, by name: the area pages worth listing. */
export async function listedAreas(stores: Stores): Promise<{ readonly id: number; readonly name: string }[]> {
  const season = await latestSeason(stores);
  if (season === null) return [];
  const [{ lands }, all] = await Promise.all([
    stores.hunts.locationSummary({ seasonStartYears: [season], hideHogRule: true }),
    stores.publicLands.listDetailed(),
  ]);
  const withHunts = new Set(lands.map((l) => l.publicLandId));
  return all.filter((l) => withHunts.has(l.id)).map(({ id, name }) => ({ id, name }));
}

/** Tags said in the dates column instead, when a hunt has no dates. */
const UNDATED_TAGS: readonly string[] = ['State Season', 'Dates Not Published'];

function pageHunt(hunt: StoredHunt, landName: string): PageHunt {
  const { specifications: tags, start_date: start, end_date: end } = hunt;
  const dated = start !== null && end !== null;
  const numbered = tags.some((t) => t.startsWith('Quota: '));
  return {
    animal: hunt.animal === NOT_SPECIFIED ? null : hunt.animal,
    weapon: hunt.weapon_type === NOT_SPECIFIED ? null : hunt.weapon_type,
    notes: hunt.bag_limit_notes.trim(),
    forEveryone: !tags.some((t) => LIMITED_TAGS.includes(t)),
    dates: dated ? dateRange(start, end) : tags.includes('State Season') ? 'State season' : 'Dates not published',
    start,
    place: hunt.location_name === landName ? null : hunt.location_name,
    rules: tags.filter((t) => !(t === 'Quota' && numbered) && (dated || !UNDATED_TAGS.includes(t))),
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-09-12" → "Sep 12". */
export const monthDay = (iso: string): string =>
  `${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ''} ${String(Number(iso.slice(8, 10)))}`;

/** As the app writes them (`Web/src/search/format.ts`): "Sep 12 – Oct 16, 2026", "Dec 19, 2026 – Jan 31, 2027". */
export function dateRange(start: string, end: string): string {
  const [startYear, endYear] = [start.slice(0, 4), end.slice(0, 4)];
  if (start === end) return `${monthDay(start)}, ${startYear}`;
  return `${monthDay(start)}${startYear === endYear ? '' : `, ${startYear}`} – ${monthDay(end)}, ${endYear}`;
}
