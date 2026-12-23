/**
 * Trophy antlers (domain/antlers.ts): matching a trophy list to our public lands, the clashes it has
 * with staff's scores, each land's score, and the app's own scores (a tract's parent, or the
 * calculated estimate), worked out again whenever the list, the Deer Registry or the WMA check-in
 * summaries change. Loaded through the `antlers` and `deer-registry` data sources.
 */
import type { BookletProfile } from '../config/profile.js';
import {
  bestAntlers,
  clashOutcome,
  estimateEighths,
  parentLandName,
  type AntlerClash,
  type AntlersSeed,
  type CalculatedLandAntlers,
  type ClashChoices,
  type LandAntlers,
  type ListedLandAntlers,
  type StaffAntlerResolution,
  type StoredStaffAntlers,
  type HuntAntlers,
  type LandTrophy,
  type ShownCountyRecord,
  type TrophyRule,
} from '../domain/antlers.js';
import { countyKey } from '../domain/county-graph.js';
import type { LooseMatch } from '../domain/data-sources.js';
import type { Stores } from '../domain/stores.js';
import { areaKey } from '../parser/text.js';
import { matchWmaNames } from './area-harvest.js';
import type { StoredHunt } from '../domain/stores.js';
import { areaAliasesOf } from './place-aliases.js';

/** What matching a list found. */
export interface AntlerMatches {
  /** One row per land (a land two rows name keeps the higher score). */
  readonly rows: ListedLandAntlers[];
  readonly unmatched: string[];
  readonly loose: LooseMatch[];
  /** Areas listed twice with different scores (stop the load). */
  readonly listedTwice: string[];
  /** Lands two rows name ("Rich Mountain WMA: Rich Mountain WMA, Rich Mountain WMA (East)"). */
  readonly sameLand: string[];
}

/**
 * The lands a list row may name: "Sandhills WMA (East & West)" → bare "Sandhills WMA", parts
 * "Sandhills WMA East" and "Sandhills WMA West"; "Lola VPA / Collins Road VPA" and "Rum Creek WMA &
 * Berry Creek Tract" → their halves.
 */
export function splitAreaName(name: string): { readonly bare: string; readonly parts: string[] } {
  const bare = name
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const inside = /\(([^)]*)\)/.exec(name)?.[1] ?? '';
  const sides = inside.split(/\s*(?:&|\/|,|\band\b)\s*/).filter((w) => w !== '');
  const parts =
    sides.length >= 2
      ? sides.map((side) => `${bare} ${side}`)
      : bare
          .split(/\s+\/\s+|\s+&\s+(?=[A-Z])/)
          .map((p) => p.trim())
          .filter((p) => p !== '');
  return { bare, parts: parts.length >= 2 ? [...new Set(parts)] : [] };
}

/** Each list row's lands: its `lands` by exact name, else its name matched like other sources'. */
export async function matchAntlerAreas(
  stores: Stores,
  seed: AntlersSeed,
  profile: BookletProfile,
): Promise<AntlerMatches> {
  const lands = await stores.publicLands.listDetailed();
  const byKey = new Map(lands.map((l) => [areaKey(l.name), l]));
  const guessed = seed.areas.filter((a) => !a.lands);
  const names = guessed.flatMap((a) => {
    const { bare, parts } = splitAreaName(a.name);
    return [a.name, bare, ...parts];
  });
  const found =
    names.length === 0
      ? { lands: new Map<string, number>(), loose: [] as LooseMatch[], unmatched: [], ignored: [] }
      : await matchWmaNames(stores, names, profile, () => null, await areaAliasesOf(stores, profile));
  const looseByName = new Map(found.loose.map((l) => [l.sourceName, l]));

  const unmatched = new Set<string>();
  const loose = new Map<string, LooseMatch>();
  const scoresByName = new Map<string, Set<string>>();
  const best = new Map<number, ListedLandAntlers>();
  const sources = new Map<number, Set<string>>();

  for (const area of seed.areas) {
    const nameKey = areaKey(area.name);
    const scores = scoresByName.get(nameKey) ?? new Set<string>();
    scores.add(`${String(area.score_eighths)}|${String(area.non_typical)}|${String(area.estimate)}`);
    scoresByName.set(nameKey, scores);

    const ids: number[] = [];
    if (area.lands) {
      for (const landName of area.lands) {
        const land = byKey.get(areaKey(landName));
        if (land) ids.push(land.id);
        else unmatched.add(`${area.name} (${landName})`);
      }
    } else {
      // Two or more halves naming different lands win; else the whole name; else a half or the bare name.
      const { bare, parts } = splitAreaName(area.name);
      const halves = parts.flatMap((part) => {
        const id = found.lands.get(part);
        return id === undefined ? [] : [{ part, id }];
      });
      const tried =
        new Set(halves.map((h) => h.id)).size >= 2
          ? halves
          : [area.name, bare, ...halves.map((h) => h.part)]
              .flatMap((n) => {
                const id = found.lands.get(n);
                return id === undefined ? [] : [{ part: n, id }];
              })
              .slice(0, 1);
      for (const { part, id } of tried) {
        ids.push(id);
        const match = looseByName.get(part);
        if (match || part !== area.name) {
          loose.set(part, {
            sourceName: area.name,
            matchedName: match?.matchedName ?? part,
            method: match?.method ?? 'parts',
          });
        }
      }
      if (ids.length === 0) unmatched.add(area.name);
    }

    for (const landId of new Set(ids)) {
      const row: ListedLandAntlers = {
        landId,
        kind: area.estimate ? 'estimate' : 'scored',
        score_eighths: area.score_eighths,
        non_typical: area.non_typical,
        method: area.method,
        sourceName: area.name,
      };
      const named = sources.get(landId) ?? new Set<string>();
      named.add(area.name);
      sources.set(landId, named);
      const seen = best.get(landId);
      if (!seen || ranksAbove(row, seen)) best.set(landId, row);
    }
  }

  const landNames = new Map(lands.map((l) => [l.id, l.name]));
  return {
    rows: [...best.values()].sort((a, b) => a.landId - b.landId),
    unmatched: [...unmatched].sort(),
    loose: [...loose.values()],
    listedTwice: [...scoresByName.entries()]
      .filter(([, scores]) => scores.size > 1)
      .map(([key]) => seed.areas.find((a) => areaKey(a.name) === key)?.name ?? key)
      .sort(),
    sameLand: [...sources.entries()]
      .filter(([, named]) => named.size > 1)
      .map(([id, named]) => `${landNames.get(id) ?? String(id)}: ${[...named].sort().join(', ')}`)
      .sort(),
  };
}

/** A scored buck beats a listed estimate; then the higher score. */
function ranksAbove(a: ListedLandAntlers, b: ListedLandAntlers): boolean {
  if (a.kind !== b.kind) return a.kind === 'scored';
  return a.score_eighths > b.score_eighths;
}

/**
 * What a list does to staff's scores: the clashes staff must answer, and the scores it removes
 * because the list now agrees.
 */
export async function antlerClashes(
  stores: Stores,
  rows: readonly ListedLandAntlers[],
): Promise<{ readonly clashes: AntlerClash[]; readonly agrees: number[] }> {
  const [staff, lands] = await Promise.all([stores.antlers.staff(), stores.publicLands.listDetailed()]);
  const listed = new Map(rows.map((r) => [r.landId, r]));
  const names = new Map(lands.map((l) => [l.id, l.name]));
  const clashes: AntlerClash[] = [];
  const agrees: number[] = [];
  for (const [landId, score] of staff) {
    const row = listed.get(landId) ?? null;
    const outcome = clashOutcome(score, row);
    if (outcome === 'drop') agrees.push(landId);
    if (outcome === 'clash') {
      clashes.push({
        landId,
        landName: names.get(landId) ?? String(landId),
        staff: score,
        listed: row && {
          kind: row.kind,
          score_eighths: row.score_eighths,
          non_typical: row.non_typical,
          method: row.method,
        },
      });
    }
  }
  clashes.sort((a, b) => a.landName.localeCompare(b.landName));
  return { clashes, agrees: agrees.sort((a, b) => a - b) };
}

/**
 * The resolutions applying a list makes: scores the list now agrees with are removed; each answered
 * clash keeps staff's score (remembering the new row) or removes it. Clashes must all be answered.
 */
export function antlerResolutions(
  clashes: readonly AntlerClash[],
  agrees: readonly number[],
  choices: ClashChoices,
): StaffAntlerResolution[] {
  const out: StaffAntlerResolution[] = agrees.map((landId) => ({ landId, action: 'remove', why: 'agrees' }));
  for (const clash of clashes) {
    const answer = choices[String(clash.landId)];
    if (answer?.choice === 'list') out.push({ landId: clash.landId, action: 'remove', why: 'chosen' });
    else out.push({ landId: clash.landId, action: 'rebase', base: clash.listed });
  }
  return out;
}

/** A land's score from its stored rows (the calculated row is a parent's buck or an estimate). */
export function scoreOf(rows: {
  readonly staff: StoredStaffAntlers | null;
  readonly listed: ListedLandAntlers | null;
  readonly calculated: CalculatedLandAntlers | null;
}): LandAntlers | null {
  const calc = rows.calculated;
  return bestAntlers({
    staff: rows.staff,
    listed: rows.listed,
    parent: calc?.kind === 'parent' ? { ...calc, kind: 'scored', source: 'parent' } : null,
    calculatedEighths: calc?.kind === 'estimate' ? calc.score_eighths : null,
  });
}

/** Every land's score, by land id (lands without one are left out). */
export async function landAntlerScores(stores: Stores): Promise<Map<number, LandAntlers>> {
  const [staff, listed, calculated] = await Promise.all([
    stores.antlers.staff(),
    stores.antlers.listed(),
    stores.antlers.calculated(),
  ]);
  const out = new Map<number, LandAntlers>();
  for (const landId of new Set([...staff.keys(), ...listed.keys(), ...calculated.keys()])) {
    const best = scoreOf({
      staff: staff.get(landId) ?? null,
      listed: listed.get(landId) ?? null,
      calculated: calculated.get(landId) ?? null,
    });
    if (best) out.set(landId, best);
  }
  return out;
}

/**
 * Works out the app's own scores again: for each land without a scored buck of its own (staff's or
 * the list's), its parent area's scored buck, else the calculated estimate from its counties'
 * registry bucks per 100 sq mi and the bucks checked in on it per season. Writes only on change.
 */
export async function refreshAntlerEstimates(
  stores: Stores,
  profile: BookletProfile,
): Promise<{ readonly parents: number; readonly estimates: number; readonly changed: boolean }> {
  const rule = profile.trophy;
  const [lands, staff, listed, registry, areas, stats] = await Promise.all([
    stores.publicLands.listDetailed(),
    stores.antlers.staff(),
    stores.antlers.listed(),
    stores.antlers.registryByCounty(),
    stores.areaHarvest.countyAreas(),
    stores.harvestStats.allStatsForMatch(),
  ]);
  const byKey = new Map(lands.map((l) => [areaKey(l.name), l]));
  const registryByKey = new Map([...registry].map(([county, r]) => [countyKey(county), r.count]));
  const areaByKey = new Map([...areas].map(([county, sqMi]) => [countyKey(county), sqMi]));

  // Bucks checked in per season on each land (seasons with a buck count only).
  const bucks = new Map<number, Map<number, number>>();
  for (const s of stats) {
    if (s.publicLandId === null || s.harvestedMale === null || !rule.animals.includes(s.animal)) continue;
    const seasons = bucks.get(s.publicLandId) ?? new Map<number, number>();
    seasons.set(s.seasonStartYear, (seasons.get(s.seasonStartYear) ?? 0) + s.harvestedMale);
    bucks.set(s.publicLandId, seasons);
  }
  const perSeason = (landId: number): number | null => {
    const seasons = bucks.get(landId);
    if (!seasons || seasons.size === 0) return null;
    return [...seasons.values()].reduce((a, b) => a + b, 0) / seasons.size;
  };
  /** A land's own scored buck: staff's (when scored) or the list's. */
  const ownScored = (landId: number): CalculatedLandAntlers | null => {
    const s = staff.get(landId);
    if (s) return s.kind === 'scored' ? { landId, kind: 'parent', ...valueOf(s), sourceName: null } : null;
    const l = listed.get(landId);
    return l?.kind === 'scored' ? { landId, kind: 'parent', ...valueOf(l), sourceName: null } : null;
  };

  const rows: CalculatedLandAntlers[] = [];
  let parents = 0;
  for (const land of lands) {
    if (staff.has(land.id) || listed.get(land.id)?.kind === 'scored') continue;
    const parentName = parentLandName(land.name);
    const parent = parentName === null ? undefined : byKey.get(areaKey(parentName));
    const parentScore = parent && parent.id !== land.id ? ownScored(parent.id) : null;
    if (parent && parentScore) {
      rows.push({ ...parentScore, landId: land.id, kind: 'parent', sourceName: parent.name });
      parents++;
      continue;
    }
    const densities = land.counties.flatMap((county) => {
      const sqMi = areaByKey.get(countyKey(county));
      return sqMi && sqMi > 0 ? [((registryByKey.get(countyKey(county)) ?? 0) / sqMi) * 100] : [];
    });
    const estimate = estimateEighths(densities, perSeason(land.id), rule.estimate);
    if (estimate !== null) {
      rows.push({
        landId: land.id,
        kind: 'estimate',
        score_eighths: estimate,
        non_typical: false,
        method: null,
        sourceName: null,
      });
    }
  }
  const changed = await stores.antlers.replaceCalculated(rows);
  return { parents, estimates: rows.length - parents, changed };
}

function valueOf(v: { score_eighths: number; non_typical: boolean; method: CalculatedLandAntlers['method'] }): {
  score_eighths: number;
  non_typical: boolean;
  method: CalculatedLandAntlers['method'];
} {
  return { score_eighths: v.score_eighths, non_typical: v.non_typical, method: v.method };
}

// ---------------------------------------------------------------------------
// What hunters see (the hunt cards, the area page and the exports)
// ---------------------------------------------------------------------------

/**
 * Each county's record, keyed by `countyKey`: the higher of the list's and the registry's, saying
 * which gave it (county-wide: both include private land). The list's wins a tie.
 */
export async function countyRecords(stores: Stores): Promise<Map<string, ShownCountyRecord>> {
  const [listed, registry] = await Promise.all([stores.antlers.countyRecords(), stores.antlers.registryByCounty()]);
  const out = new Map<string, ShownCountyRecord>(listed.map((r) => [countyKey(r.county), { ...r, source: 'list' }]));
  for (const [county, { best }] of registry) {
    const key = countyKey(county);
    const seen = out.get(key);
    if (!seen || best.score_eighths > seen.score_eighths) out.set(key, { ...best, county, source: 'registry' });
  }
  return out;
}

/** The counties' records, in the counties' own order. */
const recordsOf = (counties: readonly string[], records: ReadonlyMap<string, ShownCountyRecord>): ShownCountyRecord[] =>
  counties.flatMap((c) => records.get(countyKey(c)) ?? []);

/** The score and county record of each hunt that shows one: a trophy animal's, at a land with a score. */
export async function huntAntlers(
  stores: Stores,
  hunts: readonly Pick<StoredHunt, 'id' | 'animal' | 'publicLandId'>[],
  rule: TrophyRule,
): Promise<Map<number, HuntAntlers>> {
  const out = new Map<number, HuntAntlers>();
  const rated = hunts.filter((h) => h.publicLandId !== null && rule.animals.includes(h.animal));
  if (rated.length === 0) return out;
  const [scores, records, lands] = await Promise.all([
    landAntlerScores(stores),
    countyRecords(stores),
    stores.publicLands.listDetailed(),
  ]);
  const counties = new Map(lands.map((l) => [l.id, l.counties]));
  for (const hunt of rated) {
    const landId = hunt.publicLandId;
    const score = landId === null ? undefined : scores.get(landId);
    if (landId === null || !score) continue;
    const highest = recordsOf(counties.get(landId) ?? [], records).sort((a, b) => b.score_eighths - a.score_eighths)[0];
    out.set(hunt.id, { ...score, county: highest ?? null });
  }
  return out;
}

/**
 * The area page's "Trophy bucks": the land's score, its place among the lands with a scored buck
 * (equal scores share one; none for an estimate), and every county's record.
 */
export async function landTrophy(
  stores: Stores,
  land: { readonly id: number; readonly counties: readonly string[] },
  rule: TrophyRule,
): Promise<LandTrophy> {
  const [scores, records] = await Promise.all([landAntlerScores(stores), countyRecords(stores)]);
  const antlers = scores.get(land.id) ?? null;
  const scored = [...scores.values()].filter((s) => s.kind === 'scored');
  return {
    antlers,
    place: antlers?.kind === 'scored' ? scored.filter((s) => s.score_eighths > antlers.score_eighths).length + 1 : null,
    scored_areas: scored.length,
    county_records: recordsOf(land.counties, records),
    publishers: rule.publishers,
  };
}
