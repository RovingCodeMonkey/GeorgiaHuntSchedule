/**
 * Corps of Engineers lakes (`domain/corps.ts`): rebuilds the hunts made from the projects' rules
 * (`corps-rule` rows) and answers what hunts and the area page show about a project.
 *
 * Rebuilds run after the project list is applied (every season), after a booklet import or seed load
 * (that season), after a staff write to a statewide-side hunt (its season), after a land delete
 * (every season), and at start-up when `CORPS_RULE_VERSION` changed (every season) or hunt years were
 * seeded (those).
 */
import {
  CORPS_RULE_VERSION,
  corpsRows,
  toCorpsProjectDto,
  type CorpsLand,
  type HuntCorpsDto,
  type LandCorpsDto,
} from '../domain/corps.js';
import type { CorpsSeasonRule } from '../config/profile.js';
import type { HogRow } from '../domain/feral-hogs.js';
import type { HogReplaceSummary, StoredHunt, Stores } from '../domain/stores.js';
import type { Logger } from '../lib/logger.js';

export type CorpsStores = Pick<Stores, 'hunts' | 'corps' | 'notices' | 'publicLands'>;

const NOTHING: HogReplaceSummary = { inserted: 0, updated: 0, deleted: 0 };

function add(a: HogReplaceSummary, b: HogReplaceSummary): HogReplaceSummary {
  return { inserted: a.inserted + b.inserted, updated: a.updated + b.updated, deleted: a.deleted + b.deleted };
}

/** The stored projects on their lands (projects without a land are left out). */
async function corpsLands(stores: CorpsStores): Promise<CorpsLand[]> {
  const out: CorpsLand[] = [];
  for (const { publicLandId, project } of await stores.corps.projects()) {
    if (publicLandId === null) continue;
    const land = await stores.publicLands.get(publicLandId);
    if (!land) continue;
    out.push({ publicLandId, name: land.name, counties: land.counties, project });
  }
  return out;
}

/**
 * Reads a season's data once and gives the Corps rows for any of these lands (`corpsRows`): the
 * statewide-side seasons, the zones' counties and the animals the booklet lists at the lands.
 */
export async function corpsRowsIn(
  stores: Pick<Stores, 'corps' | 'notices'>,
  rule: CorpsSeasonRule,
  seasonStartYear: number,
  lands: readonly CorpsLand[],
): Promise<(some: readonly CorpsLand[]) => HogRow[]> {
  if (lands.length === 0) return () => [];
  const sources = await stores.corps.sourceHunts(seasonStartYear);
  const zoneNames = [...new Set(sources.filter((h) => h.locationType === 'County Zone').map((h) => h.locationName))];
  const zoneCounties =
    zoneNames.length === 0
      ? new Map<string, string[]>()
      : await stores.notices.zoneCounties(seasonStartYear, zoneNames);
  const listed = await stores.corps.listedAnimals(
    seasonStartYear,
    lands.map((l) => l.publicLandId),
  );
  return (some) => corpsRows(seasonStartYear, some, sources, zoneCounties, rule, listed);
}

/** Rebuilds one season's Corps hunts at every land (rows at lands no longer a project's are deleted). */
export async function rebuildCorpsHunts(
  stores: CorpsStores,
  rule: CorpsSeasonRule,
  seasonStartYear: number,
): Promise<HogReplaceSummary> {
  const lands = await corpsLands(stores);
  const rows = (await corpsRowsIn(stores, rule, seasonStartYear, lands))(lands);
  return stores.corps.replaceCorpsHunts(seasonStartYear, null, rows);
}

/** Rebuilds the Corps hunts of these seasons (every held season when absent). */
export async function rebuildAllCorpsHunts(
  stores: CorpsStores,
  rule: CorpsSeasonRule,
  seasons?: readonly number[],
): Promise<HogReplaceSummary> {
  let done = NOTHING;
  for (const season of seasons ?? (await stores.hunts.seasons())) {
    done = add(done, await rebuildCorpsHunts(stores, rule, season));
  }
  return done;
}

/** After staff change a land (its name or counties): rebuilds every season's Corps hunts when it is a project's land. */
export async function afterCorpsLandChange(stores: CorpsStores, rule: CorpsSeasonRule, landId: number): Promise<void> {
  if ((await stores.corps.projects()).some((p) => p.publicLandId === landId)) {
    await rebuildAllCorpsHunts(stores, rule);
  }
}

/**
 * Start-up, after the data sources' seed files (which store the project list and rebuild on apply):
 * rebuilds every season when the rule changed, else the hunt years just seeded.
 */
export async function syncCorps(
  stores: CorpsStores,
  rule: CorpsSeasonRule,
  logger: Logger,
  seededSeasons: readonly number[],
): Promise<void> {
  const stale = (await stores.corps.ruleVersion()) !== CORPS_RULE_VERSION;
  if (!stale && seededSeasons.length === 0) return;
  const done = await rebuildAllCorpsHunts(stores, rule, stale ? undefined : seededSeasons);
  await stores.corps.setRuleVersion(CORPS_RULE_VERSION);
  logger.info('rebuilt Corps hunts', { ...done });
}

/** `HuntDto.corps` for the hunts at a Corps project's land, by hunt id. */
export async function huntCorps(
  stores: Pick<Stores, 'corps'>,
  hunts: readonly Pick<StoredHunt, 'id' | 'origin' | 'publicLandId'>[],
): Promise<Map<number, HuntCorpsDto>> {
  if (!hunts.some((h) => h.publicLandId !== null)) return new Map();
  const byLand = new Map(
    (await stores.corps.projects()).flatMap((p) => (p.publicLandId === null ? [] : [[p.publicLandId, p.project]])),
  );
  const out = new Map<number, HuntCorpsDto>();
  for (const hunt of hunts) {
    const project = hunt.publicLandId === null ? undefined : byLand.get(hunt.publicLandId);
    if (project) out.set(hunt.id, { ...toCorpsProjectDto(project), rule_made: hunt.origin === 'corps-rule' });
  }
  return out;
}

/** `PublicLandDto.corps`: the project on this land and the hunts its rules allow, or null. */
export async function landCorps(stores: Pick<Stores, 'corps'>, landId: number): Promise<LandCorpsDto | null> {
  const stored = (await stores.corps.projects()).find((p) => p.publicLandId === landId);
  if (!stored) return null;
  return {
    ...toCorpsProjectDto(stored.project),
    hunts: stored.project.hunts.map((h) => ({ animal: h.animal, weapon: h.weapon, during: h.during, note: h.note })),
  };
}
