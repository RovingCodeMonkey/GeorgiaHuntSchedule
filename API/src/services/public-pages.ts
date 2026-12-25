/**
 * What the public pages say without the app: for search engines, shared links, and readers without JavaScript
 * (`http/pages/`). The same facts as the app shows, read from the same stores, with nothing merged or left out silently.
 */
import { dateRange } from '../domain/day-words.js';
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

/** Why a hunt has no dates; null when it has. */
export function undatedText({ specifications: tags, start_date: start, end_date: end }: StoredHunt): string | null {
  if (start !== null && end !== null) return null;
  return tags.includes('State Season') ? 'State season' : 'Dates not published';
}

/** The rules shown on the hunt's card, each once: "Quota: 30" says "Quota" too. */
export function huntRules(hunt: StoredHunt): string[] {
  const { specifications: tags } = hunt;
  const dated = undatedText(hunt) === null;
  const numbered = tags.some((t) => t.startsWith('Quota: '));
  return tags.filter((t) => !(t === 'Quota' && numbered) && (dated || !UNDATED_TAGS.includes(t)));
}

export const isForEveryone = ({ specifications: tags }: StoredHunt): boolean =>
  !tags.some((t) => LIMITED_TAGS.includes(t));

function pageHunt(hunt: StoredHunt, landName: string): PageHunt {
  const { start_date: start, end_date: end } = hunt;
  return {
    animal: hunt.animal === NOT_SPECIFIED ? null : hunt.animal,
    weapon: hunt.weapon_type === NOT_SPECIFIED ? null : hunt.weapon_type,
    notes: hunt.bag_limit_notes.trim(),
    forEveryone: isForEveryone(hunt),
    dates: start !== null && end !== null ? dateRange(start, end) : (undatedText(hunt) ?? ''),
    start,
    place: hunt.location_name === landName ? null : hunt.location_name,
    rules: huntRules(hunt),
  };
}
