/**
 * Matches the area names of the state's harvest summaries to our places. Spellings differ from
 * the booklet's ("Otting WMA" / "Otting Tract WMA", "West Point WMA - Dixie Creek" /
 * "West Point WMA— Dixie Creek Area"), so names are compared in steps from strict to loose, and
 * the first step with exactly one answer wins. Pure.
 */
import type { WmaMatchMethod } from '../domain/harvest.js';
import { areaKey } from '../parser/text.js';
import { looseKey } from './locations.js';

/** A hunt location of the season (deer or bear) and the public land it is linked to, if any. */
export interface HuntPlace {
  readonly locationName: string;
  readonly publicLandId: number | null;
}

export interface LandPlace {
  readonly id: number;
  readonly name: string;
}

export interface AreaResolution {
  /** Set when the area is (or belongs to) a public land: then every hunt linked to it matches. */
  readonly publicLandId: number | null;
  /** Set when the area is only a hunt location name (no public-land row). */
  readonly locationName: string | null;
  /** Our name it was matched to, for review. */
  readonly matchedName: string;
  readonly method: WmaMatchMethod;
}

export interface AreaResolverInput {
  readonly huntPlaces: readonly HuntPlace[];
  readonly lands: readonly LandPlace[];
  /** `areaKey(source name)` → our name (profile `harvest.areaAliases`). */
  readonly aliases: Readonly<Record<string, string>>;
}

interface Candidate {
  readonly name: string;
  readonly resolution: Omit<AreaResolution, 'method'>;
}

type KeyFn = (name: string) => string;

/** Short spellings the source uses. */
const TOKEN_SYNONYMS: Readonly<Record<string, string>> = { FT: 'FORT', MT: 'MOUNTAIN', MTN: 'MOUNTAIN' };

/** Builds a resolver over the season's hunt locations and every public land. */
export function createAreaResolver(input: AreaResolverInput): (sourceName: string) => AreaResolution | null {
  const landNames = new Map(input.lands.map((l) => [l.id, l.name]));
  // Every name is kept (one land may be listed under several); matches are de-duplicated by place.
  const fromHunts: Candidate[] = input.huntPlaces.map((p) => ({
    name: p.locationName,
    resolution:
      p.publicLandId === null
        ? { publicLandId: null, locationName: p.locationName, matchedName: p.locationName }
        : {
            publicLandId: p.publicLandId,
            locationName: null,
            matchedName: landNames.get(p.publicLandId) ?? p.locationName,
          },
  }));
  const fromLands: Candidate[] = input.lands.map((l) => ({
    name: l.name,
    resolution: { publicLandId: l.id, locationName: null, matchedName: l.name },
  }));
  // Hunt locations first: they are what statistics link to. Lands catch areas with no hunts this season.
  const pools = [fromHunts, fromLands];

  // Candidates' keys are computed once: older seasons match against every season's hunt locations
  // (thousands of names), and each source name tries every step.
  const cached = <T,>(fn: (name: string) => T): ((name: string) => T) => {
    const seen = new Map<string, T>();
    return (name) => {
      if (!seen.has(name)) seen.set(name, fn(name));
      return seen.get(name) as T;
    };
  };
  const keyOf = new Map<KeyFn, KeyFn>([
    [areaKey, cached(areaKey)],
    [looseKey, cached(looseKey)],
  ]);
  const tokensOf = cached(tokens);
  const byKey = (fn: KeyFn, name: string): Candidate | null => {
    const key = keyOf.get(fn) ?? fn;
    const wanted = key(name);
    return firstUnique(pools, (c) => key(c.name) === wanted);
  };
  const byTokens = (name: string): Candidate | null => {
    const wanted = tokensOf(name);
    if (wanted.size < 2) return null; // one word would match too much
    return firstUnique(pools, (c) => {
      const have = tokensOf(c.name);
      return [...wanted].every((t) => have.has(t));
    });
  };
  const loose = keyOf.get(looseKey) ?? looseKey;
  const byPrefix = (name: string): Candidate | null => {
    const wanted = loose(name);
    return firstUnique(pools, (c) => {
      const k = loose(c.name);
      return k.length > 4 && (wanted.startsWith(`${k} `) || k.startsWith(`${wanted} `));
    });
  };

  const direct = (name: string): { candidate: Candidate; method: WmaMatchMethod } | null => {
    const steps: readonly [WmaMatchMethod, () => Candidate | null][] = [
      ['exact', () => byKey(areaKey, name)],
      ['loose', () => byKey(looseKey, name)],
      ['tokens', () => byTokens(name)],
      ['prefix', () => byPrefix(name)],
    ];
    for (const [method, step] of steps) {
      const candidate = step();
      if (candidate) return { candidate, method };
    }
    return null;
  };

  return (sourceName) => {
    const alias = input.aliases[areaKey(sourceName)];
    if (alias !== undefined) {
      const hit = direct(alias);
      if (hit) return { ...hit.candidate.resolution, method: 'alias' };
    }
    const hit = direct(sourceName);
    if (hit) return { ...hit.candidate.resolution, method: hit.method };

    // A tract we don't list: fall back to its WMA ("Ocmulgee WMA - West Lake Road Tract").
    const parent = /^(.*?\bWMA)\b/i.exec(sourceName)?.[1];
    if (parent !== undefined && areaKey(parent) !== areaKey(sourceName)) {
      const candidate = byKey(areaKey, parent) ?? byKey(looseKey, parent);
      if (candidate) return { ...candidate.resolution, method: 'parent' };
    }
    return null;
  };
}

/** Words of a name after noise removal, with synonyms and plurals folded ("Springs" = "Spring"). */
function tokens(name: string): Set<string> {
  return new Set(
    looseKey(name)
      .split(' ')
      .filter((t) => t !== '' && t !== '&')
      .map((t) => TOKEN_SYNONYMS[t] ?? t)
      .map((t) => (t.length > 3 && t.endsWith('S') && !t.endsWith('SS') ? t.slice(0, -1) : t)),
  );
}

/** The first pool with exactly one matching place (several names may lead to one place). */
function firstUnique(pools: readonly (readonly Candidate[])[], match: (c: Candidate) => boolean): Candidate | null {
  for (const pool of pools) {
    const hits = dedupe(pool.filter(match));
    if (hits.length === 1) return hits[0] ?? null;
    if (hits.length > 1) return null; // ambiguous: don't guess
  }
  return null;
}

function placeId(c: Candidate): string {
  return c.resolution.publicLandId === null ? `name:${c.name}` : `land:${String(c.resolution.publicLandId)}`;
}

function dedupe(candidates: readonly Candidate[]): Candidate[] {
  const seen = new Map<string, Candidate>();
  for (const c of candidates) if (!seen.has(placeId(c))) seen.set(placeId(c), c);
  return [...seen.values()];
}
