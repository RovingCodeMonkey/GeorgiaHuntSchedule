/**
 * Builds the committed list of public lands (`seed/public-lands.json`) for `npm run import-lands`.
 * Pure: the owner's locations file, the previous file, every booklet listing, the published map's
 * shapes and the county outlines in, the file out.
 *
 * The owner's lands come first, as typed. A booklet place of a public-land type that links to none of
 * them gets a land of its own when a published map outlines it (matched as the outline build matches
 * names, so the outline follows), when the profile lists it as several lands at once
 * (`outlines.unions`), or when a map outlines the parent the profile gives it (`outlines.parents`: a
 * refuge's hunt unit). It is named as the newest booklet spells it (without trailing brackets; a
 * renamed place under the name `landLinks.aliases` gives it), takes the listing's type, and its
 * counties are those its outline covers, unless the profile names them (`outlines.unitCounties`, for a unit that only
 * borrows its parent's outline). Lands an earlier run added stay, so a land never disappears from the file.
 */
import bbox from '@turf/bbox';
import intersect from '@turf/intersect';
import type { MultiPolygon, Polygon } from 'geojson';
import type { BookletProfile } from '../config/profile.js';
import { areaSqMi } from '../domain/county-harvest.js';
import type { WmaMatchMethod } from '../domain/harvest.js';
import type { LocationType } from '../domain/hunt.js';
import type { PublishedPolygon } from '../domain/land-outlines.js';
import type { LocationInfo } from '../domain/location.js';
import {
  PUBLIC_LANDS_FORMAT,
  PublicLandsSeedSchema,
  type LandOrigin,
  type PublicLandsSeed,
  type SeedLand,
} from '../domain/public-lands-seed.js';
import { areaKey, toTitleCase } from '../parser/text.js';
import { createAreaResolver } from './harvest-names.js';
import { landKeyOf } from './hunt-land-links.js';
import { sourceName } from './land-outline-build.js';
import { buildLocationIndex, listingNames } from './locations.js';
import { landTypeOf } from './public-lands.js';

/** Matches refused, as in the outline build. */
const REFUSED_METHODS: ReadonlySet<WmaMatchMethod> = new Set(['prefix', 'parent']);
/** A county counts when the outline covers this much of it, or this share of the outline lies in it. */
const MIN_COUNTY_SQ_MI = 0.1;
const MIN_COUNTY_SHARE = 0.02;

/** One booklet listing (every hunt year). */
export interface BookletListing {
  readonly seasonStartYear: number;
  readonly locationType: LocationType;
  readonly locationName: string;
}

export interface LandCatalogInput {
  readonly profile: BookletProfile;
  /** The owner's locations file. */
  readonly owner: readonly LocationInfo[];
  /** The committed file before this run, or null. */
  readonly previous: PublicLandsSeed | null;
  readonly listings: readonly BookletListing[];
  /** A published map's shapes by name, and the origin lands made from them get. */
  readonly maps: readonly { readonly origin: LandOrigin; readonly polygons: readonly PublishedPolygon[] }[];
  readonly counties: readonly { readonly name: string; readonly geometry: Polygon | MultiPolygon }[];
  /** The latest deer zone map: each zone's counties. */
  readonly deerZones: readonly { readonly name: string; readonly counties: readonly string[] }[];
  /** PAD-US shapes by `Unit_Nm`: the Corps lakes' land (`profile.outlines.corps`); absent: Corps lands not added. */
  readonly corpsUnits?: readonly PublishedPolygon[];
}

export interface LandCatalog {
  readonly seed: PublicLandsSeed;
  /** Lands this run added, with the map names they were matched to. */
  readonly added: readonly { readonly land: SeedLand; readonly sourceNames: readonly string[] }[];
  /** Booklet places still without a land (newest spelling). */
  readonly unplaced: readonly { readonly locationType: LocationType; readonly name: string }[];
}

/** A booklet place without a land: its newest spelling, without trailing brackets. */
interface Candidate {
  readonly id: number;
  readonly name: string;
  readonly locationType: LocationType;
}

const PUBLIC_LAND_TYPES: ReadonlySet<LocationType> = new Set(['WMA', 'PFA', 'VPA', 'State Park', 'Federal Land']);

export function buildPublicLandsSeed(input: LandCatalogInput): LandCatalog {
  const { profile } = input;
  // A row listed twice in the owner's file (Ossabaw Island) counts once: the first.
  const firstRows = new Map<string, LocationInfo>();
  for (const l of input.owner) if (!firstRows.has(areaKey(l.name))) firstRows.set(areaKey(l.name), l);
  const owner: SeedLand[] = [...firstRows.values()].map((l) => ({
    name: toTitleCase(l.name, profile.listings.acronyms),
    type: landTypeOf(l.name, profile),
    origin: 'owner',
    counties: [...l.counties],
    zones: [...l.zones],
    point: l.position ? { lat: l.position.lat, lon: l.position.lon } : null,
  }));
  const zonesOf = (counties: readonly string[]): string[] =>
    input.deerZones
      .filter((z) => z.counties.some((c) => counties.includes(c)))
      .map((z) => z.name)
      .sort();
  const unitCounties = new Map(
    Object.entries(profile.outlines.unitCounties).map(([land, counties]) => [areaKey(land), counties]),
  );
  const ownerKeys = new Set(owner.map((l) => areaKey(l.name)));
  const kept = (input.previous?.lands ?? [])
    .filter((l) => l.origin !== 'owner' && !ownerKeys.has(areaKey(l.name)))
    .map((l) => {
      const counties = unitCounties.get(areaKey(l.name));
      return counties ? { ...l, counties: [...counties], zones: zonesOf(counties) } : l;
    });
  const base = [...owner, ...kept];

  const candidates = unlinkedPlaces(input.listings, base, profile);
  const lands = base.map((l, i) => ({ id: -(i + 1), name: l.name }));
  const resolve = createAreaResolver({
    huntPlaces: [],
    lands: [...lands, ...candidates],
    aliases: { ...profile.harvest.areaAliases, ...profile.outlines.aliases },
  });
  const byId = new Map(candidates.map((c) => [c.id, c]));

  // Each map's shapes on the places they name; the first map that names a place wins.
  const found = new Map<number, { origin: LandOrigin; names: Set<string>; polygons: (Polygon | MultiPolygon)[] }>();
  for (const map of input.maps) {
    const here = new Map<number, { names: Set<string>; polygons: (Polygon | MultiPolygon)[] }>();
    for (const p of map.polygons) {
      const hit = resolve(sourceName(profile, p.name));
      if (!hit || REFUSED_METHODS.has(hit.method) || hit.publicLandId === null) continue;
      if (!byId.has(hit.publicLandId) || found.has(hit.publicLandId)) continue;
      const entry = here.get(hit.publicLandId) ?? { names: new Set(), polygons: [] };
      entry.names.add(p.name);
      entry.polygons.push(p.geometry);
      here.set(hit.publicLandId, entry);
    }
    for (const [id, entry] of here) found.set(id, { origin: map.origin, ...entry });
  }

  const added: { land: SeedLand; sourceNames: string[] }[] = [];
  const unplaced: { locationType: LocationType; name: string }[] = [];
  const baseByKey = new Map(base.map((l) => [areaKey(l.name), l]));
  const unions = new Map(Object.entries(profile.outlines.unions).map(([land, parts]) => [areaKey(land), parts]));
  const parents = new Map(Object.entries(profile.outlines.parents).map(([land, parent]) => [areaKey(land), parent]));
  /** A map's shapes under one name (in our words), with the map's origin; undefined when it has none. */
  const shapesOf = (
    map: LandCatalogInput['maps'][number],
    name: string,
  ): { origin: LandOrigin; names: Set<string>; polygons: (Polygon | MultiPolygon)[] } | undefined => {
    const shapes = map.polygons.filter((p) => areaKey(sourceName(profile, p.name)) === areaKey(name));
    if (shapes.length === 0) return undefined;
    return { origin: map.origin, names: new Set(shapes.map((s) => s.name)), polygons: shapes.map((s) => s.geometry) };
  };

  for (const c of candidates) {
    const members = unions.get(areaKey(c.name))?.map((m) => baseByKey.get(areaKey(m)));
    if (members?.every((m) => m !== undefined)) {
      const counties = [...new Set(members.flatMap((m) => m.counties))].sort();
      const zones = [...new Set(members.flatMap((m) => m.zones))].sort();
      added.push({
        land: { name: c.name, type: c.locationType, origin: 'dnr', counties, zones, point: null },
        sourceNames: members.map((m) => m.name),
      });
      continue;
    }
    // A sub-area the maps don't outline (a refuge's hunt unit): its parent's shapes give its counties, unless
    // the profile knows them.
    const parent = parents.get(areaKey(c.name));
    const hit =
      found.get(c.id) ??
      (parent === undefined ? undefined : input.maps.map((m) => shapesOf(m, parent)).find((s) => s !== undefined));
    if (!hit) {
      unplaced.push({ locationType: c.locationType, name: c.name });
      continue;
    }
    const counties = [...(unitCounties.get(areaKey(c.name)) ?? countiesCovered(hit.polygons, input.counties))];
    added.push({
      land: { name: c.name, type: c.locationType, origin: hit.origin, counties, zones: zonesOf(counties), point: null },
      sourceNames: [...hit.names].sort(),
    });
  }

  // Each Corps lake (`profile.outlines.corps`) the file lacks: its counties from the project's PAD-US units.
  const held = new Set([...base, ...added.map((a) => a.land)].map((l) => areaKey(l.name)));
  for (const corps of input.corpsUnits ? profile.outlines.corps : []) {
    if (held.has(areaKey(corps.land))) continue;
    const units = corps.padusUnits.map(areaKey);
    const shapes = (input.corpsUnits ?? []).filter((u) => units.includes(areaKey(u.name)));
    if (shapes.length === 0) {
      unplaced.push({ locationType: landTypeOf(corps.land, profile) ?? 'Federal Land', name: corps.land });
      continue;
    }
    const counties = countiesCovered(
      shapes.map((u) => u.geometry),
      input.counties,
    );
    added.push({
      land: {
        name: corps.land,
        type: landTypeOf(corps.land, profile),
        origin: 'corps',
        counties,
        zones: zonesOf(counties),
        point: null,
      },
      sourceNames: [...new Set(shapes.map((u) => u.name))].sort(),
    });
  }

  const seed = PublicLandsSeedSchema.parse({
    format: PUBLIC_LANDS_FORMAT,
    lands: [...base, ...added.map((a) => a.land)].sort((a, b) => a.name.localeCompare(b.name)),
  });
  return { seed, added, unplaced };
}

/** Booklet places of a public-land type that link to none of the lands, newest spelling first. */
function unlinkedPlaces(
  listings: readonly BookletListing[],
  lands: readonly SeedLand[],
  profile: BookletProfile,
): Candidate[] {
  const index = buildLocationIndex(
    lands.map((l) => ({
      name: l.name,
      key: areaKey(l.name),
      zones: l.zones,
      counties: l.counties,
      position: l.point,
      locationType: l.type,
    })),
    profile.landLinks,
  );
  const newest = new Map<string, BookletListing & { readonly base: string }>();
  for (const l of listings) {
    if (!PUBLIC_LAND_TYPES.has(l.locationType)) continue;
    if (landKeyOf(index, l.locationType, l.locationName) !== null) continue;
    const named = listingNames(l.locationName).at(-1) ?? l.locationName;
    // A renamed place ("Fort Gordon") is the land its alias names, once that land is added.
    const base = profile.landLinks.aliases[areaKey(named)] ?? named;
    const key = areaKey(base);
    const seen = newest.get(key);
    if (!seen || l.seasonStartYear > seen.seasonStartYear) newest.set(key, { ...l, base });
  }
  return [...newest.values()]
    .sort((a, b) => a.base.localeCompare(b.base))
    .map((l, i) => ({ id: i + 1, name: l.base, locationType: l.locationType }));
}

/** The counties an outline covers (a sliver along a border doesn't count), by name. */
export function countiesCovered(
  shapes: readonly (Polygon | MultiPolygon)[],
  counties: readonly { readonly name: string; readonly geometry: Polygon | MultiPolygon }[],
): string[] {
  const polygons = shapes.flatMap((g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates));
  if (polygons.length === 0) return [];
  const land: MultiPolygon = { type: 'MultiPolygon', coordinates: polygons };
  const total = areaSqMi(land);
  const [w, s, e, n] = bbox(land);
  const out: string[] = [];
  for (const county of counties) {
    const [cw, cs, ce, cn] = bbox(county.geometry);
    if (cw > e || ce < w || cs > n || cn < s) continue;
    const cut = intersect({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: {}, geometry: land },
        { type: 'Feature', properties: {}, geometry: county.geometry },
      ],
    });
    const inside = cut ? areaSqMi(cut.geometry) : 0;
    if (inside >= MIN_COUNTY_SQ_MI || (total > 0 && inside / total >= MIN_COUNTY_SHARE)) out.push(county.name);
  }
  return out.sort();
}
