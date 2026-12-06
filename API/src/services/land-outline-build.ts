/**
 * Builds the committed land outlines (`seed/land-shapes.geojson`) from published shapes, for
 * `npm run import-land-shapes`. Pure: the sources' shapes, our lands and hunt places in, the seed out.
 *
 * Order, per land: its own name in the first source that has it (Georgia DNR, then PAD-US); a profile
 * split (the national forest clipped at I-75); else, for a sub-area ("Townsend WMA— Buck Island
 * Tract"), its parent's outline. The last two are guesses, marked for staff.
 */
import intersect from '@turf/intersect';
import simplify from '@turf/simplify';
import type { Feature, MultiPolygon, Polygon, Position } from 'geojson';
import type { BookletProfile } from '../config/profile.js';
import {
  LAND_OUTLINES_FORMAT,
  LandOutlinesSeedSchema,
  type LandOutlineFeature,
  type LandOutlinesSeed,
  type OutlineBasis,
  type OutlineGeometry,
  type OutlineSource,
  type PublishedOutlines,
} from '../domain/land-outlines.js';
import type { WmaMatchMethod } from '../domain/harvest.js';
import { areaKey } from '../parser/text.js';
import { createAreaResolver, type HuntPlace } from './harvest-names.js';
import { looseKey } from './locations.js';

/** Simplification tolerance in degrees (about 10 m) and decimals kept (about 1 m). */
const SIMPLIFY_TOLERANCE = 0.0001;
const DECIMALS = 5;
/** Matches too loose for shapes: a greenway, a hatchery or a boat ramp shares its first words with a WMA. */
const REFUSED_METHODS: ReadonlySet<WmaMatchMethod> = new Set(['prefix']);
/** How far past Georgia the split half-planes reach. */
const HALF_PLANE = { south: 30, north: 37, west: -86.5, east: -80 };

export interface OutlineBuildInput {
  readonly lands: readonly { readonly id: number; readonly name: string }[];
  readonly huntPlaces: readonly HuntPlace[];
  readonly profile: BookletProfile;
  /** Most trusted first. */
  readonly published: readonly PublishedOutlines[];
}

/** How a land got its outline, for the importer's report. */
export interface OutlineMatch {
  readonly land: string;
  readonly source: OutlineSource;
  readonly sourceNames: readonly string[];
  readonly basis: OutlineBasis;
  /** How the source name was matched (`own` only). */
  readonly methods: readonly WmaMatchMethod[];
}

export interface OutlineBuild {
  readonly seed: LandOutlinesSeed;
  readonly matches: readonly OutlineMatch[];
  /** Our lands left without an outline. */
  readonly missing: readonly string[];
}

interface Parts {
  readonly source: OutlineSource;
  readonly names: Set<string>;
  readonly methods: Set<WmaMatchMethod>;
  readonly polygons: Position[][][];
}

/** A source's shapes grouped by (renamed) name. */
interface NamedShapes {
  readonly source: OutlineSource;
  readonly name: string;
  readonly polygons: Position[][][];
}

export function buildLandOutlines(input: OutlineBuildInput): OutlineBuild {
  const { profile } = input;
  const rename = (name: string): string =>
    profile.outlines.nameWords
      .reduce((n, w) => n.replace(w.pattern, w.replacement), name)
      .replace(/\s+/g, ' ')
      .trim();
  const areaResolver = createAreaResolver({
    huntPlaces: input.huntPlaces,
    lands: input.lands,
    aliases: { ...profile.harvest.areaAliases, ...profile.outlines.aliases },
  });
  // A loose prefix match would take "Chattahoochee River Greenway" for Chattahoochee WMA: refused.
  const resolve = (name: string): ReturnType<typeof areaResolver> => {
    const hit = areaResolver(name);
    return hit && !REFUSED_METHODS.has(hit.method) ? hit : null;
  };

  // Every source's shapes by name, most trusted source first.
  const named: NamedShapes[] = input.published.flatMap(({ source, polygons }) => {
    const byName = new Map<string, NamedShapes>();
    for (const p of polygons) {
      const name = rename(p.name);
      if (name === '') continue;
      const entry = byName.get(name) ?? { source: source.key, name, polygons: [] };
      entry.polygons.push(...polygonsOf(p.geometry));
      byName.set(name, entry);
    }
    return [...byName.values()];
  });

  // 1. Own outlines: each source name matched to a land; a land keeps the first source that has it.
  const parentOf = (name: string): string | null => profile.outlines.parents[name] ?? dashParent(name);
  const own = new Map<number, Parts>();
  const landNames = new Map(input.lands.map((l) => [l.id, l.name]));
  for (const shapes of named) {
    const hit = resolve(shapes.name);
    if (hit?.publicLandId == null) continue;
    // "Clarks Hill WMA" is the whole of "Clarks Hill WMA – East": a parent outline (step 3), not its own.
    const parentName = parentOf(landNames.get(hit.publicLandId) ?? '');
    if (parentName !== null && areaKey(parentName) === areaKey(shapes.name)) continue;
    const parts = own.get(hit.publicLandId);
    if (parts && parts.source !== shapes.source) continue;
    const entry = parts ?? { source: shapes.source, names: new Set(), methods: new Set(), polygons: [] };
    entry.names.add(shapes.name);
    entry.methods.add(hit.method);
    entry.polygons.push(...shapes.polygons);
    own.set(hit.publicLandId, entry);
  }

  /** A source's shapes for a name, most trusted source first (exact name, then loosely). */
  const shapesNamed = (name: string): NamedShapes | null =>
    named.find((s) => areaKey(s.name) === areaKey(name)) ??
    named.find((s) => looseKey(s.name) === looseKey(name)) ??
    null;

  const features: LandOutlineFeature[] = [];
  const matches: OutlineMatch[] = [];
  const missing: string[] = [];
  const splits = new Map(profile.outlines.splits.map((s) => [s.land, s]));

  for (const land of [...input.lands].sort((a, b) => a.name.localeCompare(b.name))) {
    const add = (
      source: OutlineSource,
      sourceNames: readonly string[],
      basis: OutlineBasis,
      parent: string | null,
      polygons: Position[][][],
      methods: readonly WmaMatchMethod[] = [],
    ): void => {
      const geometry = tidy(polygons);
      if (!geometry) {
        missing.push(land.name);
        return;
      }
      features.push({
        type: 'Feature',
        properties: { land: land.name, source, source_name: sourceNames.join('; '), basis, parent },
        geometry,
      });
      matches.push({ land: land.name, source, sourceNames, basis, methods });
    };

    // 2. A split: a named outline clipped on one side of the line.
    const split = splits.get(land.name);
    if (split) {
      const shapes = shapesNamed(split.sourceName);
      const clipped = shapes ? clip(shapes.polygons, halfPlane(profile.outlines.splitLine, split.side)) : [];
      if (shapes && clipped.length > 0) add(shapes.source, [shapes.name], 'split', split.sourceName, clipped);
      else missing.push(land.name);
      continue;
    }

    const parts = own.get(land.id);
    if (parts) {
      add(parts.source, [...parts.names].sort(), 'own', null, parts.polygons, [...parts.methods]);
      continue;
    }

    // 3. A sub-area: its parent land's own outline, else a source outline named like the parent.
    const parentName = parentOf(land.name);
    if (parentName !== null) {
      const parentLand = resolve(parentName)?.publicLandId;
      const parentParts = parentLand == null ? undefined : own.get(parentLand);
      if (parentParts) {
        add(parentParts.source, [...parentParts.names].sort(), 'parent', parentName, parentParts.polygons);
        continue;
      }
      const shapes = shapesNamed(parentName);
      if (shapes) {
        add(shapes.source, [shapes.name], 'parent', parentName, shapes.polygons);
        continue;
      }
    }
    missing.push(land.name);
  }

  const seed = LandOutlinesSeedSchema.parse({
    type: 'FeatureCollection',
    format: LAND_OUTLINES_FORMAT,
    sources: input.published.map((p) => p.source),
    features,
  });
  return { seed, matches, missing };
}

/** "Townsend WMA— Buck Island Tract" → "Townsend WMA"; null without a dash between words. */
export function dashParent(name: string): string | null {
  const m = /^(.+?)\s*(?:[—–]|\s-\s)\s*\S/.exec(name);
  const parent = m?.[1]?.trim();
  return parent === undefined || parent === '' ? null : parent;
}

function polygonsOf(geometry: Polygon | MultiPolygon): Position[][][] {
  return geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
}

/** The half-plane east or west of a south-to-north line, as a polygon reaching past Georgia. */
function halfPlane(line: readonly (readonly [number, number])[], side: 'east' | 'west'): Polygon {
  const first = line[0];
  const last = line.at(-1);
  if (!first || !last) throw new Error('outlines.splitLine needs points');
  const edge = side === 'east' ? HALF_PLANE.east : HALF_PLANE.west;
  const ring: Position[] = [
    ...line.map(([lon, lat]) => [lon, lat]),
    [last[0], HALF_PLANE.north],
    [edge, HALF_PLANE.north],
    [edge, HALF_PLANE.south],
    [first[0], HALF_PLANE.south],
    [first[0], first[1]],
  ];
  return { type: 'Polygon', coordinates: [ring] };
}

/** The parts of the polygons inside a clip polygon. */
function clip(polygons: Position[][][], by: Polygon): Position[][][] {
  const shape: Feature<MultiPolygon> = {
    type: 'Feature',
    properties: {},
    geometry: { type: 'MultiPolygon', coordinates: polygons },
  };
  const cut = intersect({
    type: 'FeatureCollection',
    features: [shape, { type: 'Feature', properties: {}, geometry: by }],
  });
  return cut ? polygonsOf(cut.geometry) : [];
}

/** Simplified (about 10 m), rounded (5 decimals), with collapsed rings and polygons dropped; null when none is left. */
export function tidy(polygons: Position[][][]): OutlineGeometry | null {
  if (polygons.length === 0) return null;
  const simplified = simplify(
    { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: polygons } },
    { tolerance: SIMPLIFY_TOLERANCE, highQuality: true, mutate: false },
  ).geometry as MultiPolygon;
  const round = (n: number): number => Math.round(n * 10 ** DECIMALS) / 10 ** DECIMALS;
  const coordinates = simplified.coordinates.flatMap((poly) => {
    const rings = poly.map((ring) =>
      dedupe(ring.map(([lon = 0, lat = 0]): [number, number] => [round(lon), round(lat)])),
    );
    const [outer, ...holes] = rings;
    if (!outer || outer.length < 4) return [];
    return [[outer, ...holes.filter((h) => h.length >= 4)]];
  });
  return coordinates.length === 0 ? null : { type: 'MultiPolygon', coordinates };
}

/** Drops positions equal to the one before (rounding can merge them), keeping the ring closed. */
function dedupe(ring: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const p of ring) {
    const prev = out.at(-1);
    if (prev?.[0] !== p[0] || prev[1] !== p[1]) out.push(p);
  }
  return out;
}
