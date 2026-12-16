/**
 * Builds the committed land outlines (`seed/land-shapes.geojson`) from published shapes, for
 * `npm run import-land-shapes`. Pure: the sources' shapes, our lands and hunt places in, the seed out.
 *
 * Order, per land: its own name in the first source that has it (Georgia DNR, the refuges, the army
 * posts, then PAD-US), minus every other land's own outline for a national forest outside its WMAs
 * (`outlines.outside`); a profile split (the national forest clipped at I-75); else, for a sub-area
 * ("Townsend WMA— Buck Island Tract"), its parent's outline. The last two are guesses, marked for staff.
 * A Corps land with hunting areas traced from its maps (`seed/corps-hunting-areas.geojson`) takes their
 * union first (`corps-areas`), and each area becomes one of its marked areas; else it is worked out from
 * federal maps (`corps`).
 */
import bbox from '@turf/bbox';
import difference from '@turf/difference';
import intersect from '@turf/intersect';
import simplify from '@turf/simplify';
import type { Feature, MultiPolygon, Polygon, Position } from 'geojson';
import type { BookletProfile } from '../config/profile.js';
import { corpsOutlineBasis, type CorpsAreaFeature, type CorpsAreasSeed } from '../domain/corps-areas.js';
import {
  LAND_OUTLINES_FORMAT,
  LandOutlinesSeedSchema,
  type LandOutlineFeature,
  type LandOutlinesSeed,
  type OutlineBasis,
  type OutlineGeometry,
  type CorpsCuts,
  type OutlineSource,
  type PublishedOutlines,
} from '../domain/land-outlines.js';
import { areaSqMi } from '../domain/county-harvest.js';
import type { WmaMatchMethod } from '../domain/harvest.js';
import {
  LAND_AREAS_FORMAT,
  LandAreasSeedSchema,
  areaKindOf,
  type LandAreaFeature,
  type LandAreasSeed,
  type PublishedArea,
} from '../domain/land-areas.js';
import { areaKey } from '../parser/text.js';
import { createAreaResolver, type HuntPlace } from './harvest-names.js';
import { looseKey } from './locations.js';

/** Simplification tolerance in degrees (about 10 m) and decimals kept (about 1 m). */
const SIMPLIFY_TOLERANCE = 0.0001;
const DECIMALS = 5;
/**
 * Matches too loose for shapes: a greenway, a hatchery or a boat ramp shares its first words with a
 * WMA, and a tract we don't list ("TOWNSEND WMA - NORTH") is not its whole WMA.
 */
const REFUSED_METHODS: ReadonlySet<WmaMatchMethod> = new Set(['prefix', 'parent']);
/** The source whose properties carry DNR's designated areas. */
const AREAS_SOURCE: OutlineSource = 'ga-dnr-wma';
/** A designated area belongs to a land when this much of it lies inside (the rest is simplification slop). */
const AREA_INSIDE_SHARE = 0.1;
/** Smaller clipped pieces are dropped (about 1.3 acres). */
const MIN_AREA_SQ_MI = 0.002;
/**
 * Smaller pieces of a worked-out outline (a Corps land, a forest outside its WMAs) are dropped (10
 * acres): slivers left along a WMA's or a lake's edge.
 */
const MIN_PIECE_SQ_MI = 10 / 640;
/** How far past Georgia the split half-planes reach. */
const HALF_PLANE = { south: 30, north: 37, west: -86.5, east: -80 };

export interface OutlineBuildInput {
  readonly lands: readonly { readonly id: number; readonly name: string }[];
  readonly huntPlaces: readonly HuntPlace[];
  readonly profile: BookletProfile;
  /** Most trusted first. */
  readonly published: readonly PublishedOutlines[];
  /** DNR's designated areas, by property name. */
  readonly areas?: readonly PublishedArea[];
  /** The Corps' lakes and recreation areas, cut out of a Corps land (`profile.outlines.corps`). */
  readonly corps?: CorpsCuts | null;
  /** A Corps project's hunting areas read off its maps: the land's outline and named areas when given. */
  readonly corpsAreas?: CorpsAreasSeed | null;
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
  /** The designated areas inside lands with an outline of DNR's hunting map. */
  readonly areas: LandAreasSeed;
  readonly matches: readonly OutlineMatch[];
  /** Our lands left without an outline. */
  readonly missing: readonly string[];
}

interface Parts {
  readonly source: OutlineSource;
  readonly names: Set<string>;
  readonly methods: Set<WmaMatchMethod>;
  readonly polygons: Position[][][];
  /** The polygons held, as JSON: a property and its tract name share their shapes. */
  readonly seen: Set<string>;
}

/** A source's shapes grouped by (renamed) name. */
interface NamedShapes {
  readonly source: OutlineSource;
  readonly name: string;
  readonly polygons: Position[][][];
}

/** A source's name in our words (`outlines.nameWords`: "National Wildlife Refuge" → "NWR"). */
export function sourceName(profile: BookletProfile, name: string): string {
  return profile.outlines.nameWords
    .reduce((n, w) => n.replace(w.pattern, w.replacement), name)
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildLandOutlines(input: OutlineBuildInput): OutlineBuild {
  const { profile } = input;
  const rename = (name: string): string => sourceName(profile, name);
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
    const entry = parts ?? {
      source: shapes.source,
      names: new Set(),
      methods: new Set(),
      polygons: [],
      seen: new Set(),
    };
    entry.names.add(shapes.name);
    entry.methods.add(hit.method);
    for (const polygon of shapes.polygons) {
      const key = JSON.stringify(polygon);
      if (entry.seen.has(key)) continue;
      entry.seen.add(key);
      entry.polygons.push(polygon);
    }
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
  const landIds = new Map(input.lands.map((l) => [areaKey(l.name), l.id]));
  const unions = new Map(Object.entries(profile.outlines.unions).map(([land, parts]) => [areaKey(land), parts]));
  const corpsLands = new Map(profile.outlines.corps.map((c) => [areaKey(c.land), c]));
  const corpsIds = new Set(input.lands.filter((l) => corpsLands.has(areaKey(l.name))).map((l) => l.id));
  let corpsUsed = false;
  // A national forest outside its WMAs: the published outline minus every other land's own (worked out once).
  const outsideNames = new Set(profile.outlines.outside.map((n) => areaKey(rename(n))));
  const isOutside = (parts: Parts): boolean => [...parts.names].some((n) => outsideNames.has(areaKey(n)));
  const outsideShapes = new Map<string, Position[][][]>();
  const outsideOf = (shapes: NamedShapes): Position[][][] => {
    const key = areaKey(shapes.name);
    const done = outsideShapes.get(key);
    if (done) return done;
    const others = [...own.entries()]
      .filter(([id, p]) => !corpsIds.has(id) && !isOutside(p))
      .flatMap(([, p]) => p.polygons);
    const left = subtract(shapes.polygons, others).filter(
      (poly) => areaSqMi({ type: 'Polygon', coordinates: poly }) >= MIN_PIECE_SQ_MI,
    );
    outsideShapes.set(key, left);
    return left;
  };
  /** Lands outlined by DNR's hunting map: where its designated areas go. */
  const mapped: { land: string; names: readonly string[]; geometry: OutlineGeometry }[] = [];
  /** Corps hunting areas, already on their lands. */
  const corpsAreaFeatures: LandAreaFeature[] = [];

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
      if (basis === 'own' && source === AREAS_SOURCE) mapped.push({ land: land.name, names: sourceNames, geometry });
    };

    // 2. A split: a named outline (outside its WMAs, for a forest) clipped on one side of the line.
    const split = splits.get(land.name);
    if (split) {
      const shapes = shapesNamed(split.sourceName);
      const base = shapes && outsideNames.has(areaKey(shapes.name)) ? outsideOf(shapes) : shapes?.polygons;
      const clipped = base ? clip(base, halfPlane(profile.outlines.splitLine, split.side)) : [];
      if (shapes && clipped.length > 0) add(shapes.source, [shapes.name], 'split', split.sourceName, clipped);
      else missing.push(land.name);
      continue;
    }

    // A Corps lake whose hunting maps were read: where hunting is allowed only in its designated areas,
    // they are its outline; every area is one of its named areas.
    const corpsMapped = (input.corpsAreas?.features ?? []).filter(
      (f) => areaKey(f.properties.land) === areaKey(land.name),
    );
    const corpsBasis = corpsOutlineBasis(corpsMapped);
    if (corpsBasis) {
      const outlined = corpsMapped.filter((f) => f.properties.outline);
      add(
        'usace',
        outlined.map((f) => f.properties.name).sort(),
        corpsBasis,
        null,
        joined(outlined.map((f) => f.geometry.coordinates)),
      );
      for (const f of corpsMapped) {
        const geometry = tidy(f.geometry.coordinates);
        if (!geometry) continue;
        const { name, designation } = f.properties;
        corpsAreaFeatures.push({ type: 'Feature', properties: { land: land.name, name, designation }, geometry });
      }
      continue;
    }

    // A Corps lake's land: the project's land minus the lake, its parks and every land's own outline.
    const corps = corpsLands.get(areaKey(land.name));
    if (corps) {
      const units = corps.padusUnits.map((u) => areaKey(rename(u)));
      const base = named.filter((n) => n.source === 'pad-us' && units.includes(areaKey(n.name)));
      if (base.length === 0) {
        missing.push(land.name);
        continue;
      }
      const cuts = [
        ...(input.corps?.reservoirs ?? []).filter((r) => areaKey(r.name) === areaKey(corps.reservoir)),
        ...(input.corps?.recreation ?? []).filter((r) => areaKey(r.name) === areaKey(corps.recreationSite)),
      ].flatMap((r) => polygonsOf(r.geometry));
      const others = [...own.entries()].filter(([id]) => !corpsIds.has(id)).flatMap(([, p]) => p.polygons);
      const left = subtract(
        base.flatMap((b) => b.polygons),
        [...cuts, ...others],
      ).filter((poly) => areaSqMi({ type: 'Polygon', coordinates: poly }) >= MIN_PIECE_SQ_MI);
      if (input.corps && cuts.length > 0) corpsUsed = true;
      // Its hunting map's exceptions: an area it opens (archery only) is land too, even where a
      // recreation area was cut; the others (no hunting) are named only where they lie on the land.
      const opened = corpsMapped.filter((f) => areaKindOf(f.properties.designation) !== 'no-hunting');
      const open = opened.length > 0 ? joined([left, ...opened.map((f) => f.geometry.coordinates)]) : left;
      add('pad-us', base.map((b) => b.name).sort(), 'corps', null, open);
      const outline = tidy(open);
      if (outline) corpsAreaFeatures.push(...markedAreas(land.name, outline, corpsMapped));
      continue;
    }

    const parts = own.get(land.id);
    if (parts && isOutside(parts)) {
      const names = [...parts.names].sort();
      const left = outsideOf({ source: parts.source, name: names[0] ?? land.name, polygons: parts.polygons });
      add(parts.source, names, 'outside', null, left, [...parts.methods]);
      continue;
    }
    if (parts) {
      add(parts.source, [...parts.names].sort(), 'own', null, parts.polygons, [...parts.methods]);
      continue;
    }

    // A land listed as several of ours at once: their own outlines together.
    const members = unions.get(areaKey(land.name));
    if (members) {
      const memberParts = members.map((m) => {
        const id = landIds.get(areaKey(m));
        return id === undefined ? undefined : own.get(id);
      });
      const first = memberParts[0];
      if (first && memberParts.every((p) => p !== undefined)) {
        const all = memberParts;
        add(
          first.source,
          [...new Set(all.flatMap((p) => [...p.names]))].sort(),
          'own',
          null,
          all.flatMap((p) => p.polygons),
          [...new Set(all.flatMap((p) => [...p.methods]))],
        );
      } else missing.push(land.name);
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

  const corpsMaps = corpsAreaFeatures.length > 0 && input.corpsAreas ? [input.corpsAreas.source] : [];
  const sources = [
    ...input.published.map((p) => p.source),
    ...(corpsUsed && input.corps ? [input.corps.source] : []),
    ...corpsMaps,
  ];
  const seed = LandOutlinesSeedSchema.parse({
    type: 'FeatureCollection',
    format: LAND_OUTLINES_FORMAT,
    sources,
    features,
  });
  const areaSources = [...sources.filter((s) => s.key === AREAS_SOURCE), ...corpsMaps];
  const areas = LandAreasSeedSchema.parse({
    type: 'FeatureCollection',
    format: LAND_AREAS_FORMAT,
    sources: areaSources.length > 0 ? areaSources : sources,
    features: [...landAreas(mapped, input.areas ?? []), ...corpsAreaFeatures],
  });
  return { seed, areas, matches, missing };
}

/**
 * Each designated area on the lands outlined from its property ("WEST POINT WMA") or one of the
 * property's tracts ("TOWNSEND WMA - BUCK ISLAND"), clipped to the land: a tract gets only the areas
 * inside it.
 */
export function landAreas(
  lands: readonly { land: string; names: readonly string[]; geometry: OutlineGeometry }[],
  areas: readonly PublishedArea[],
): LandAreaFeature[] {
  const out: LandAreaFeature[] = [];
  for (const land of [...lands].sort((a, b) => a.land.localeCompare(b.land))) {
    const keys = land.names.map(areaKey);
    for (const area of areas) {
      const property = areaKey(area.property);
      if (!keys.some((k) => k === property || k.startsWith(`${property} `))) continue;
      // DNR draws a few slivers with too few points to be a ring: they are not areas.
      const polygons = polygonsOf(area.geometry).filter((poly) => (poly[0]?.length ?? 0) >= 4);
      if (polygons.length === 0) continue;
      const pieces = clip(
        polygons.map((poly) => poly.filter((ring) => ring.length >= 4)),
        land.geometry,
      );
      const inside = pieces.length === 0 ? 0 : areaSqMi({ type: 'MultiPolygon', coordinates: pieces });
      if (
        inside < MIN_AREA_SQ_MI ||
        inside < AREA_INSIDE_SHARE * areaSqMi({ type: 'MultiPolygon', coordinates: polygons })
      )
        continue;
      const geometry = tidy(pieces);
      if (!geometry) continue;
      out.push({
        type: 'Feature',
        properties: { land: land.land, name: area.name, designation: area.designation },
        geometry,
      });
    }
  }
  return out;
}

/**
 * A Corps land's marked areas (from a map that marks only the exceptions on land open around the lake)
 * clipped to its worked-out outline, kept as `landAreas` keeps DNR's.
 */
function markedAreas(land: string, outline: OutlineGeometry, features: readonly CorpsAreaFeature[]): LandAreaFeature[] {
  const out: LandAreaFeature[] = [];
  for (const f of features) {
    const pieces = clip(f.geometry.coordinates, outline);
    const inside = pieces.length === 0 ? 0 : areaSqMi({ type: 'MultiPolygon', coordinates: pieces });
    if (inside < MIN_AREA_SQ_MI || inside < AREA_INSIDE_SHARE * areaSqMi(f.geometry)) continue;
    const geometry = tidy(pieces);
    if (!geometry) continue;
    const { name, designation } = f.properties;
    out.push({ type: 'Feature', properties: { land, name, designation }, geometry });
  }
  return out;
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

/**
 * Polygons without rings too short or too flat to be one (a few sources draw them, and a cut can leave
 * one): turf refuses them.
 */
function rings(polygons: Position[][][]): Position[][][] {
  return polygons.flatMap((poly) => {
    const [outer, ...holes] = poly;
    return outer && isRing(outer) ? [[outer, ...holes.filter(isRing)]] : [];
  });
}

/** At least 4 positions enclosing some area (all on one line is not a ring). */
function isRing(ring: readonly Position[]): boolean {
  if (ring.length < 4) return false;
  let twiceArea = 0;
  for (let i = 0; i + 1 < ring.length; i++) {
    const [x1 = 0, y1 = 0] = ring[i] ?? [];
    const [x2 = 0, y2 = 0] = ring[i + 1] ?? [];
    twiceArea += x1 * y2 - x2 * y1;
  }
  return Math.abs(twiceArea) > 1e-12;
}

/** The parts of the polygons inside a clip polygon. */
function clip(input: Position[][][], by: Polygon | MultiPolygon): Position[][][] {
  const polygons = rings(input);
  if (polygons.length === 0) return [];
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

/** Areas together without overlaps (an archery-only block inside a hunting area counts once). */
function joined(areas: readonly Position[][][][]): Position[][][] {
  let out: Position[][][] = [];
  for (const area of areas) out = [...subtract(out, area), ...area];
  return out;
}

/** The polygons with every cutter that overlaps them taken out. */
function subtract(input: Position[][][], cutting: Position[][][]): Position[][][] {
  const polygons = rings(input);
  const cutters = rings(cutting);
  if (polygons.length === 0) return [];
  const shape: Feature<MultiPolygon> = {
    type: 'Feature',
    properties: {},
    geometry: { type: 'MultiPolygon', coordinates: polygons },
  };
  const [w, s, e, n] = bbox(shape);
  const near = cutters.filter((c) => {
    const [cw, cs, ce, cn] = bbox({ type: 'Polygon', coordinates: c });
    return cw <= e && ce >= w && cs <= n && cn >= s;
  });
  if (near.length === 0) return polygons;
  const cut = difference({
    type: 'FeatureCollection',
    features: [
      shape,
      ...near.map((c): Feature<Polygon> => ({
        type: 'Feature',
        properties: {},
        geometry: { type: 'Polygon', coordinates: c },
      })),
    ],
  });
  return cut ? polygonsOf(cut.geometry) : [];
}

/** Simplified (about 10 m), rounded (5 decimals), with collapsed rings and polygons dropped; null when none is left. */
export function tidy(input: Position[][][]): OutlineGeometry | null {
  // Rings with fewer than 4 distinct-in-a-row positions (DNR's map has a few) break simplification.
  const polygons = rings(
    input.map((poly) => poly.map((ring) => dedupe(ring.map(([lon = 0, lat = 0]): [number, number] => [lon, lat])))),
  );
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
