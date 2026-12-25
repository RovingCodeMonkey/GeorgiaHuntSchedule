import type { BookletProfile } from '../config/profile.js';
import {
  STATE_SEASON_MARK,
  type DraftHunt,
  type LocationType,
  type MonthDay,
  type RawDateRange,
  type SeasonLimit,
  type SpecificationTag,
} from '../domain/hunt.js';
import { SEASON_ROLLOVER_MONTH } from '../domain/season-dates.js';
import type { CountyZone } from '../domain/county-zone.js';
import type { LocationIndex, LocationInfo } from './locations.js';

const PUBLIC_AREA_TYPES: ReadonlySet<LocationType> = new Set(['WMA', 'PFA', 'VPA', 'State Park', 'Federal Land']);

export interface StateSeasonResult {
  readonly drafts: DraftHunt[];
  readonly warnings: string[];
}

/**
 * Fills "State Season(s)" listings with the matching statewide dates and
 * enriches area drafts with counties from the locations file.
 *
 * For each state-season draft and each animal it covers (after expansion and
 * note-based exclusions), the statewide rows for that animal are cloned:
 *  - deer use the area's zone colour tables ("Zone Green"), one set per zone;
 *  - animals with county-defined zones (bear) use the zone holding the area's county;
 *  - other animals use the public-land variant if one exists, else "Statewide";
 *  - special methods (falconry, trapping) are not part of the general season;
 *  - a draft whose weapon comes from its label ("PRIMITIVE", "ARCHERY & PRIMITIVE") takes only that weapon's rows,
 *    when the state has a season for that weapon;
 *  - a draft that limits the season ("through Jan. 1", "after Nov. 11") takes only the days left (`limitSources`);
 *  - one open "during small game dates" takes only the days of the area's own small game season (`smallGameDates`).
 * Every resolved row is tagged "State Season".
 */
export function resolveStateSeasons(
  drafts: readonly DraftHunt[],
  statewide: readonly DraftHunt[],
  locations: LocationIndex,
  profile: BookletProfile,
  countyZones: readonly CountyZone[] = [],
): StateSeasonResult {
  const config = profile.stateSeasons;
  const warnings: string[] = [];
  const out: DraftHunt[] = [];

  for (const draft of drafts) {
    const isPlace = PUBLIC_AREA_TYPES.has(draft.location_type);
    const location = isPlace ? locations.find(draft.location_name, draft.location_type) : null;
    // The booklet prints no counties for a place, so any on the draft are the LLM's guess: a place has its land's
    // counties or none, which is what `relinkRecords` gives it too.
    const enriched: DraftHunt = isPlace ? { ...draft, counties: location?.counties ?? [] } : draft;

    if (!draft.follows_state_season) {
      out.push(enriched);
      continue;
    }

    const animals = coveredAnimals(draft, profile);
    const openDates = smallGameDates(draft, drafts, profile);
    let resolvedAny = false;
    for (const animal of animals) {
      let sources = config.zoneAnimals.includes(animal)
        ? zoneSources(animal, location?.zones ?? [], statewide)
        : generalSources(animal, draft, statewide, profile);
      if (sources.length === 0 && location) {
        sources = countyZoneSources(animal, location, countyZones, statewide, locations);
      }
      if (sources.length === 0) {
        // Area not in the locations file, or its zone is not in this year's tables.
        sources = unzonedSources(animal, draft, statewide, profile);
        if (sources.length > 0) {
          warnings.push(
            `Zone not determined for ${draft.location_name} (${animal}); used ${[...new Set(sources.map((s) => s.source.location_name))].join(', ')} dates — review`,
          );
        }
      }

      // Only where the state has a season for that weapon: small game under "SHOTGUN & ARCHERY" follows its one season.
      const ownSeason = (s: DraftHunt): boolean => s.weapon_type === draft.weapon_type;
      if (draft.own_weapon_season && statewide.some((s) => s.animals.includes(animal) && ownSeason(s))) {
        sources = sources.filter((s) => ownSeason(s.source));
      }
      if (draft.season_limit) sources = limitSources(sources, draft.season_limit);
      if (openDates) sources = overlapSources(sources, openDates);
      if (sources.length === 0) continue;
      resolvedAny = true;
      if (archeryOnlyDraft(draft) && config.zoneAnimals.includes(animal)) {
        // An archery-only area follows the zone's dates, never its weapons: one Archery span per zone.
        for (const span of zoneSpans(sources)) {
          out.push({
            ...enriched,
            animals: [animal],
            date_ranges: [span.range],
            follows_state_season: true,
            specifications: mergeTags(draft.specifications, ['State Season']),
            bag_limit_notes: [draft.bag_limit_notes, span.zoneNote].filter(Boolean).join('; '),
            source_text: `${draft.source_text}${STATE_SEASON_MARK}${span.names}: first opening to last closing`,
          });
        }
        continue;
      }
      // Another animal there (an area archery only for every animal) keeps the statewide Archery rows when the
      // animal has some, never a firearms season cloned under the Archery weapon.
      const archerySources = archeryOnlyDraft(draft) ? sources.filter((s) => s.source.weapon_type === 'Archery') : [];
      for (const { source, zoneNote } of archerySources.length > 0 ? archerySources : sources) {
        out.push({
          ...enriched,
          animals: [animal],
          weapon_type: isGenericWeapon(draft.weapon_type) ? source.weapon_type : draft.weapon_type,
          date_ranges: source.date_ranges,
          follows_state_season: true,
          specifications: mergeTags(draft.specifications, source.specifications, ['State Season']),
          bag_limit_notes: [draft.bag_limit_notes, zoneNote].filter(Boolean).join('; '),
          source_text: `${draft.source_text}${STATE_SEASON_MARK}${source.location_name}: ${source.source_text}`,
        });
      }
    }

    if (!resolvedAny) {
      warnings.push(
        `No statewide season found for ${draft.location_name} (${draft.animals.join(', ')}); left without dates`,
      );
      out.push({ ...enriched, specifications: mergeTags(draft.specifications, [], ['State Season']) });
    }
  }
  return { drafts: out, warnings };
}

/** Animals a state-season draft covers, after expansion ("Small Game"), note exclusions and hunts of their own. */
export function coveredAnimals(draft: DraftHunt, profile: BookletProfile): string[] {
  const { expansion, exclusions } = profile.stateSeasons;
  let animals = [...new Set(draft.animals.flatMap((a) => expansion[a] ?? [a]))];
  const notes = `${draft.bag_limit_notes} ${draft.source_text}`;
  for (const rule of exclusions) {
    if (!rule.pattern.test(notes)) continue;
    if (rule.keepOnly) animals = animals.filter((a) => rule.keepOnly?.includes(a));
    if (rule.remove) animals = animals.filter((a) => !rule.remove?.includes(a));
  }
  return animals.filter((a) => !draft.except_animals?.includes(a));
}

interface Source {
  readonly source: DraftHunt;
  readonly zoneNote: string;
}

/** The days a limited state season leaves of its sources; a source with none left goes. */
function limitSources(sources: readonly Source[], limit: SeasonLimit): Source[] {
  const { from, to, without = [] } = limit;
  const ranges = sources.flatMap((s) => s.source.date_ranges);
  const lastOpening = Math.max(...ranges.map((r) => seasonOrder(r.start)));
  const within = (r: RawDateRange, whole: RawDateRange): boolean =>
    seasonOrder(whole.start) <= seasonOrder(r.start) && seasonOrder(r.end) <= seasonOrder(whole.end);

  return sources.flatMap(({ source, zoneNote }) => {
    const left = source.date_ranges
      .filter((r) => !limit.lastSplit || seasonOrder(r.start) === lastOpening)
      .filter((r) => !without.some((w) => within(r, w)))
      .map((r) => ({
        start: from && seasonOrder(from) > seasonOrder(r.start) ? from : r.start,
        end: to && seasonOrder(to) < seasonOrder(r.end) ? to : r.end,
      }))
      .filter((r) => seasonOrder(r.start) <= seasonOrder(r.end));
    return left.length > 0 ? [{ source: { ...source, date_ranges: left }, zoneNote }] : [];
  });
}

/**
 * The dates of the area's small game season, for a draft open only on them ("Waterfowl allowed during state season dates
 * that overlap with small game dates."). Null when they take nothing off: the area's small game follows the state's
 * season, or it prints none. Hunts for some hunters only (Hunt & Learn) aren't the area's open dates.
 */
function smallGameDates(
  draft: DraftHunt,
  drafts: readonly DraftHunt[],
  profile: BookletProfile,
): readonly RawDateRange[] | null {
  const { smallGameDatesText, limitedHuntTags } = profile.stateSeasons;
  if (!smallGameDatesText.test(draft.source_text)) return null;
  const smallGame = drafts.filter(
    (d) =>
      d.area_key === draft.area_key &&
      d.animals.includes('Small Game') &&
      (d.location_name === draft.location_name || draft.location_name.startsWith(`${d.location_name} (`)) &&
      !d.specifications.some((tag) => limitedHuntTags.includes(tag)),
  );
  if (smallGame.some((d) => d.follows_state_season)) return null;
  const ranges = smallGame.flatMap((d) => d.date_ranges);
  return ranges.length > 0 ? ranges : null;
}

/** The days the sources share with these dates; a source with none goes. */
function overlapSources(sources: readonly Source[], dates: readonly RawDateRange[]): Source[] {
  return sources.flatMap(({ source, zoneNote }) => {
    const shared = source.date_ranges.flatMap((r) =>
      dates
        .map((d) => ({
          start: seasonOrder(d.start) > seasonOrder(r.start) ? d.start : r.start,
          end: seasonOrder(d.end) < seasonOrder(r.end) ? d.end : r.end,
        }))
        .filter((both) => seasonOrder(both.start) <= seasonOrder(both.end)),
    );
    return shared.length > 0 ? [{ source: { ...source, date_ranges: shared }, zoneNote }] : [];
  });
}

function zoneSources(animal: string, zones: readonly string[], statewide: readonly DraftHunt[]): Source[] {
  const multiZone = zones.length > 1;
  return zones.flatMap((zone) =>
    statewide
      .filter((s) => s.location_name.toLowerCase() === `zone ${zone.toLowerCase()}` && s.animals.includes(animal))
      .map((source) => ({ source, zoneNote: multiZone ? `Zone ${zone} portion` : '' })),
  );
}

function generalSources(
  animal: string,
  draft: DraftHunt,
  statewide: readonly DraftHunt[],
  profile: BookletProfile,
): Source[] {
  const { publicLandPreference, specialWeapons } = profile.stateSeasons;
  const wantsSpecial = specialWeapons.includes(draft.weapon_type);
  const candidates = statewide.filter(
    (s) =>
      s.location_type === 'Statewide' &&
      s.animals.includes(animal) &&
      (wantsSpecial ? s.weapon_type === draft.weapon_type : !specialWeapons.includes(s.weapon_type)),
  );
  for (const preferred of [...publicLandPreference, 'Statewide']) {
    const match = candidates.filter((c) => c.location_name === preferred);
    if (match.length > 0) return match.map((source) => ({ source, zoneNote: '' }));
  }
  return candidates.map((source) => ({ source, zoneNote: '' }));
}

/**
 * Zone by county: an explicit county list, or — for "… and all counties north" zones —
 * a position north of the boundary traced by locations in the listed counties.
 */
function countyZoneSources(
  animal: string,
  location: LocationInfo,
  zones: readonly CountyZone[],
  statewide: readonly DraftHunt[],
  locations: LocationIndex,
): Source[] {
  const candidates = zones.filter((z) => z.animal === animal);
  const sameCounty = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
  const zone =
    candidates.find((z) => location.counties.some((c) => z.counties.some((zc) => sameCounty(c, zc)))) ??
    candidates.find((z) => z.includesNorth && isNorthOf(location, z, locations));
  if (!zone) return [];
  return statewide
    .filter((s) => s.location_name === zone.name && s.animals.includes(animal))
    .map((source) => ({ source, zoneNote: '' }));
}

/**
 * True when the location lies north of the line through the zone's boundary counties
 * (approximated by the positions of known locations in those counties).
 */
function isNorthOf(location: LocationInfo, zone: CountyZone, locations: LocationIndex): boolean {
  const here = location.position ?? countyPosition(location.counties, locations);
  if (!here) return false;
  const boundary = locations.all
    .filter(
      (l) => l.position && l.counties.some((c) => zone.counties.some((zc) => zc.toLowerCase() === c.toLowerCase())),
    )
    .map((l) => l.position)
    .filter((p): p is NonNullable<typeof p> => p !== null)
    .sort((a, b) => a.lon - b.lon);
  const first = boundary[0];
  const last = boundary.at(-1);
  if (!first || !last) return false;
  // Boundary latitude at this longitude: linear between neighbouring points, flat beyond the ends.
  let boundaryLat = here.lon <= first.lon ? first.lat : last.lat;
  for (let k = 1; k < boundary.length; k++) {
    const a = boundary[k - 1];
    const b = boundary[k];
    if (!a || !b || here.lon < a.lon || here.lon > b.lon) continue;
    const t = b.lon === a.lon ? 0 : (here.lon - a.lon) / (b.lon - a.lon);
    boundaryLat = a.lat + t * (b.lat - a.lat);
    break;
  }
  return here.lat > boundaryLat;
}

/** Mean position of the known locations in any of these counties (for rows without coordinates). */
function countyPosition(counties: readonly string[], locations: LocationIndex): LocationInfo['position'] {
  const wanted = new Set(counties.map((c) => c.toLowerCase()));
  const points = locations.all
    .filter((l) => l.counties.some((c) => wanted.has(c.toLowerCase())))
    .map((l) => l.position)
    .filter((p): p is NonNullable<typeof p> => p !== null);
  if (points.length === 0) return null;
  return {
    lat: points.reduce((sum, p) => sum + p.lat, 0) / points.length,
    lon: points.reduce((sum, p) => sum + p.lon, 0) / points.length,
  };
}

/**
 * Fallback when the area's zone is unknown: the statewide rows for the animal if the
 * booklet has them, otherwise every zone's rows, each labelled with its zone.
 */
function unzonedSources(
  animal: string,
  draft: DraftHunt,
  statewide: readonly DraftHunt[],
  profile: BookletProfile,
): Source[] {
  const general = generalSources(animal, draft, statewide, profile);
  if (general.length > 0) return general.map((s) => ({ ...s, zoneNote: 'Statewide dates; area zone not determined' }));
  return statewide
    .filter((s) => s.animals.includes(animal) && !profile.stateSeasons.specialWeapons.includes(s.weapon_type))
    .map((source) => ({ source, zoneNote: `${source.location_name} dates; area zone not determined` }));
}

/** A draft the listings parser gave Archery because its area is archery-only (or that prints Archery there). */
function archeryOnlyDraft(draft: DraftHunt): boolean {
  return draft.weapon_type === 'Archery' && draft.specifications.includes('Archery Only Area');
}

/** Hunt-year order of a month/day: July first, June last. */
function seasonOrder({ month, day }: MonthDay): number {
  return (month >= SEASON_ROLLOVER_MONTH ? month : month + 12) * 100 + day;
}

/** Each zone's sources folded into one range, from its first opening to its last closing. */
function zoneSpans(sources: readonly Source[]): { range: RawDateRange; zoneNote: string; names: string }[] {
  const byZone = new Map<string, Source[]>();
  for (const source of sources) byZone.set(source.zoneNote, [...(byZone.get(source.zoneNote) ?? []), source]);
  return [...byZone].flatMap(([zoneNote, group]) => {
    const ranges = group.flatMap((s) => s.source.date_ranges);
    const start = ranges.map((r) => r.start).sort((a, b) => seasonOrder(a) - seasonOrder(b))[0];
    const end = ranges.map((r) => r.end).sort((a, b) => seasonOrder(b) - seasonOrder(a))[0];
    if (!start || !end) return [];
    const names = [...new Set(group.map((s) => s.source.location_name))].join(', ');
    return [{ range: { start, end }, zoneNote, names }];
  });
}

function isGenericWeapon(weapon: string): boolean {
  return weapon === 'Not Specified' || weapon === 'Small Game Weapons';
}

function mergeTags(...groups: readonly (readonly SpecificationTag[])[]): SpecificationTag[] {
  return [...new Set(groups.flat())];
}
