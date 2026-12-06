/**
 * DNR's north Georgia acorn survey (see domain/mast.ts): loading the committed surveys with their
 * routes matched to public lands, and what a land or a Bear hunt shows.
 */
import bbox from '@turf/bbox';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import type { MultiPolygon, Polygon } from 'geojson';
import type { BookletProfile } from '../config/profile.js';
import { countyKey } from '../domain/county-graph.js';
import {
  MAST_SOURCE_KEY,
  MastSeedSchema,
  surveyEcoregionOf,
  toHuntAcorns,
  toLandMast,
  type HuntAcornsDto,
  type LandEcoregion,
  type LandMastDto,
  type MastEcoregion,
  type MastRelation,
  type MastSeed,
  type StoredMastSurvey,
} from '../domain/mast.js';
import type { EcoregionShapes, MastSeedFiles } from '../domain/seed.js';
import type { PublicLandDetail, StoredHunt, Stores } from '../domain/stores.js';
import type { Logger } from '../lib/logger.js';
import { matchWmaNames, type CountyOutline } from './area-harvest.js';

export interface MastLink {
  readonly route: string;
  readonly landId: number;
  readonly relation: MastRelation;
}

/**
 * The survey's routes → public lands. A WMA route is its WMA's own (matched the way the bear table's
 * WMA names are); a region route (Burnt Mountain, Blue Ridge Lake: areas that hold WMAs without being
 * one) is a nearby route of every WMA in its counties. Returns the WMA routes that matched no land.
 */
export async function matchMastRoutes(
  stores: Stores,
  seed: MastSeed,
  profile: BookletProfile,
): Promise<{ links: MastLink[]; unmatched: string[] }> {
  const wmaRoutes = seed.routes.flatMap((r) => (r.wma === null ? [] : [{ route: r.route, wma: r.wma }]));
  const { lands: byName } = await matchWmaNames(
    stores,
    wmaRoutes.map((r) => r.wma),
    profile,
  );
  const links: MastLink[] = [];
  const unmatched: string[] = [];
  for (const r of wmaRoutes) {
    const landId = byName.get(r.wma);
    if (landId === undefined) unmatched.push(r.route);
    else links.push({ route: r.route, landId, relation: 'own' });
  }

  const regions = seed.routes.filter((r) => r.counties.length > 0);
  if (regions.length > 0) {
    const wmas = (await stores.publicLands.listDetailed()).filter((l) => l.locationType === 'WMA');
    for (const region of regions) {
      const counties = new Set(region.counties.map(countyKey));
      for (const land of wmas) {
        if (land.counties.some((c) => counties.has(countyKey(c)))) {
          links.push({ route: region.route, landId: land.id, relation: 'nearby' });
        }
      }
    }
  }
  return { links, unmatched: unmatched.sort() };
}

/**
 * Loads the committed surveys when the parsed file differs from the stored copy (a new year, a fix),
 * matching routes to public lands. Run after public lands are seeded. Returns whether it loaded.
 */
export async function seedMast(
  stores: Stores,
  files: MastSeedFiles,
  profile: BookletProfile,
  logger: Logger,
): Promise<boolean> {
  const read = await files.read();
  if (!read) return false;
  const seed = MastSeedSchema.parse(read); // the stored copy is the parsed one, keys in schema order
  if ((await stores.areaHarvest.storedSeed(seed.source.key)) === JSON.stringify(seed)) return false;
  const { links, unmatched } = await matchMastRoutes(stores, seed, profile);
  await stores.mast.replace(seed, links);
  logger.info('seeded acorn survey', {
    surveys: seed.surveys.length,
    links: links.length,
    routesUnmatched: unmatched.join(', '),
  });
  return true;
}

/** The latest survey, and the one before it, or nulls. */
async function latestSurveys(
  stores: Stores,
): Promise<{ latest: StoredMastSurvey | null; previous: StoredMastSurvey | null }> {
  const seasons = await stores.mast.seasons();
  const last = seasons.at(-1);
  const before = seasons.at(-2);
  const [latest, previous] = await Promise.all([
    last === undefined ? null : stores.mast.survey(last),
    before === undefined ? null : stores.mast.survey(before),
  ]);
  return { latest, previous };
}

/** Grid steps per side when sampling a county for its main ecoregion. */
const COUNTY_GRID = 8;

/**
 * Places every public land in its EPA ecoregion, replacing the stored ones. Runs at every start, after
 * public lands are seeded, so moved points and new lands are picked up. Returns how many lands got one.
 *
 * A land's map point (the locations point, else its first shape's centre) is used when it lies in one of
 * the land's own counties (or the land lists none, or there are no county outlines): some points in the
 * locations data are geocoded to the wrong place. Otherwise, or without a point, the land takes its
 * counties' ecoregion: each county's commonest Level IV ecoregion on a grid of samples, used only when
 * every listed county falls in the same survey ecoregion (`surveyEcoregionOf`, or all outside it).
 */
export async function seedLandEcoregions(
  stores: Stores,
  shapes: EcoregionShapes | null,
  counties: { readonly features: readonly CountyOutline[] } | null,
  logger: Logger,
): Promise<number> {
  if (!shapes) return 0;
  const ecoAt = (lon: number, lat: number): LandEcoregion | null =>
    shapes.features.find((f) => booleanPointInPolygon([lon, lat], f.geometry))?.properties ?? null;
  const outlines = new Map((counties?.features ?? []).map((f) => [countyKey(f.properties.name), f.geometry]));
  const countyEco = new Map<string, LandEcoregion | null>();
  const ecoOfCounty = (name: string): LandEcoregion | null => {
    const key = countyKey(name);
    const known = countyEco.get(key);
    if (known !== undefined) return known;
    const geometry = outlines.get(key);
    const eco = geometry ? commonestEcoregion(geometry, ecoAt) : null;
    countyEco.set(key, eco);
    return eco;
  };

  const lands = await stores.publicLands.listDetailed();
  const points = await stores.publicLands.points(lands.map((l) => l.id));
  const found = new Map<number, LandEcoregion>();
  let byCounty = 0;
  let byOutline = 0;
  for (const land of lands) {
    // An outline (published or staff's) says best where the land is.
    const outline = await landOutline(stores, land);
    const outlineEco = outline ? commonestEcoregion(outline, ecoAt) : null;
    if (outlineEco) {
      found.set(land.id, outlineEco);
      byOutline++;
      continue;
    }
    const p = points.get(land.id);
    const own = land.counties.flatMap((c) => outlines.get(countyKey(c)) ?? []);
    const trusted = p && (own.length === 0 || own.some((g) => booleanPointInPolygon([p.lon, p.lat], g)));
    if (p && trusted) {
      const eco = ecoAt(p.lon, p.lat);
      if (eco) found.set(land.id, eco);
      continue;
    }
    const ecos = land.counties.map(ecoOfCounty);
    const first = ecos[0];
    if (!first || ecos.some((e) => !e)) continue;
    const region = surveyEcoregionOf(first);
    if (ecos.every((e) => e && surveyEcoregionOf(e) === region)) {
      found.set(land.id, first);
      byCounty++;
    }
  }
  await stores.mast.replaceLandEcoregions(found);
  logger.debug('placed public lands in ecoregions', { lands: found.size, byOutline, byCounty });
  return found.size;
}

/** A land's shown polygons as one MultiPolygon, or null when it has none. */
async function landOutline(stores: Stores, land: PublicLandDetail): Promise<MultiPolygon | null> {
  if (!land.geometries.some((g) => g.kind === 'Polygon' || g.kind === 'MultiPolygon')) return null;
  const coordinates = (await stores.publicLands.geometries(land.id)).flatMap(({ geometry: g }) =>
    g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [],
  );
  return coordinates.length === 0 ? null : { type: 'MultiPolygon', coordinates };
}

/** The Level IV ecoregion under most of a grid of samples inside an outline, or null when none is. */
function commonestEcoregion(
  geometry: Polygon | MultiPolygon,
  ecoAt: (lon: number, lat: number) => LandEcoregion | null,
): LandEcoregion | null {
  const [west, south, east, north] = bbox(geometry);
  const counts = new Map<string, { eco: LandEcoregion; n: number }>();
  for (let i = 0; i < COUNTY_GRID; i++) {
    for (let j = 0; j < COUNTY_GRID; j++) {
      const lon = west + ((i + 0.5) / COUNTY_GRID) * (east - west);
      const lat = south + ((j + 0.5) / COUNTY_GRID) * (north - south);
      if (!booleanPointInPolygon([lon, lat], geometry)) continue;
      const eco = ecoAt(lon, lat);
      if (!eco) continue;
      const entry = counts.get(eco.l4) ?? { eco, n: 0 };
      entry.n++;
      counts.set(eco.l4, entry);
    }
  }
  let best: { eco: LandEcoregion; n: number } | null = null;
  for (const entry of counts.values()) if (!best || entry.n > best.n) best = entry;
  return best?.eco ?? null;
}

/** Each land's survey ecoregion (`surveyEcoregionOf`); lands outside the surveyed region are left out. */
async function landSurveyRegions(stores: Stores, landIds: readonly number[]): Promise<Map<number, MastEcoregion>> {
  const out = new Map<number, MastEcoregion>();
  for (const [id, eco] of await stores.mast.landEcoregions(landIds)) {
    const region = surveyEcoregionOf(eco);
    if (region) out.set(id, region);
  }
  return out;
}

/** A land's acorn survey (the latest), or null when neither a route nor its ecoregion is rated. */
export async function landMast(stores: Stores, landId: number): Promise<LandMastDto | null> {
  const [links, regions] = await Promise.all([stores.mast.routeLinks([landId]), landSurveyRegions(stores, [landId])]);
  const landLinks = links.get(landId) ?? [];
  const region = regions.get(landId) ?? null;
  if (landLinks.length === 0 && region === null) return null;
  const [{ latest, previous }, source] = await Promise.all([
    latestSurveys(stores),
    stores.areaHarvest.source(MAST_SOURCE_KEY),
  ]);
  if (!latest || !source) return null;
  return toLandMast(landLinks, region, latest, previous, source);
}

/**
 * Each Bear hunt's acorn line: its land's routes and ecoregion in the survey of the hunt's own year
 * (null for other animals, hunts without a land, lands outside the surveyed region without a route,
 * and years without a survey).
 */
export async function huntAcorns(
  stores: Stores,
  hunts: readonly StoredHunt[],
): Promise<Map<number, HuntAcornsDto | null>> {
  const out = new Map<number, HuntAcornsDto | null>(hunts.map((h) => [h.id, null]));
  const bear = hunts.flatMap((h) =>
    h.animal.toLowerCase() === 'bear' && h.publicLandId !== null ? [{ hunt: h, landId: h.publicLandId }] : [],
  );
  if (bear.length === 0) return out;
  const landIds = bear.map((b) => b.landId);
  const [links, regions] = await Promise.all([stores.mast.routeLinks(landIds), landSurveyRegions(stores, landIds)]);
  if (links.size === 0 && regions.size === 0) return out;
  const surveys = new Map<number, StoredMastSurvey | null>();
  for (const season of new Set(bear.map((b) => b.hunt.seasonStartYear))) {
    surveys.set(season, await stores.mast.survey(season));
  }
  for (const { hunt, landId } of bear) {
    const survey = surveys.get(hunt.seasonStartYear);
    if (survey) out.set(hunt.id, toHuntAcorns(links.get(landId) ?? [], regions.get(landId) ?? null, survey));
  }
  return out;
}
