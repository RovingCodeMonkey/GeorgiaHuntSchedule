/**
 * DNR's north Georgia acorn survey (see domain/mast.ts): loading the committed surveys with their
 * routes matched to public lands, and what a land or a Bear hunt shows.
 */
import type { BookletProfile } from '../config/profile.js';
import { countyKey } from '../domain/county-graph.js';
import {
  MAST_SOURCE_KEY,
  MastSeedSchema,
  toHuntAcorns,
  toLandMast,
  type HuntAcornsDto,
  type LandMastDto,
  type MastRelation,
  type MastSeed,
  type StoredMastSurvey,
} from '../domain/mast.js';
import type { MastSeedFiles } from '../domain/seed.js';
import type { StoredHunt, Stores } from '../domain/stores.js';
import type { Logger } from '../lib/logger.js';
import { matchWmaNames } from './area-harvest.js';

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

/** A land's acorn survey (the latest), or null when no route covers it. */
export async function landMast(stores: Stores, landId: number): Promise<LandMastDto | null> {
  const links = (await stores.mast.routeLinks([landId])).get(landId);
  if (!links) return null;
  const [{ latest, previous }, source] = await Promise.all([
    latestSurveys(stores),
    stores.areaHarvest.source(MAST_SOURCE_KEY),
  ]);
  if (!latest || !source) return null;
  return toLandMast(links, latest, previous, source);
}

/**
 * Each Bear hunt's acorn line: its land's routes in the survey of the hunt's own year (null for other
 * animals, hunts without a land or a route, and years without a survey).
 */
export async function huntAcorns(
  stores: Stores,
  hunts: readonly StoredHunt[],
): Promise<Map<number, HuntAcornsDto | null>> {
  const bear = hunts.filter((h) => h.animal.toLowerCase() === 'bear' && h.publicLandId !== null);
  const out = new Map<number, HuntAcornsDto | null>(hunts.map((h) => [h.id, null]));
  if (bear.length === 0) return out;
  const links = await stores.mast.routeLinks(bear.flatMap((h) => (h.publicLandId === null ? [] : [h.publicLandId])));
  if (links.size === 0) return out;
  const surveys = new Map<number, StoredMastSurvey | null>();
  for (const season of new Set(bear.map((h) => h.seasonStartYear))) {
    surveys.set(season, await stores.mast.survey(season));
  }
  for (const h of bear) {
    const landLinks = h.publicLandId === null ? undefined : links.get(h.publicLandId);
    const survey = surveys.get(h.seasonStartYear);
    if (landLinks && survey) out.set(h.id, toHuntAcorns(landLinks, survey));
  }
  return out;
}
