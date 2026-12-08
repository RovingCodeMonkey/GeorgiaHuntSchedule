/**
 * Feral hog rows (`domain/feral-hogs.ts`): rebuilds the generated `hog-rule` rows from a season's
 * hunts and the lands' hog status, and answers what staff and the area page show about a land.
 *
 * Rebuilds run after a booklet import or seed load, after a staff hunt write or land merge (that
 * land), after staff change a land's hog marks, and at start-up when `HOG_RULE_VERSION` changed or
 * marks were seeded.
 */
import {
  HOG_RULE_VERSION,
  hogEvidence,
  hogRows,
  hogStatus,
  type FeralHogRule,
  type HogEvidence,
  type HogRuleDto,
  type LandFeralHogsDto,
  type HogMarkStatus,
  type HogStatusSource,
} from '../domain/feral-hogs.js';
import type { FeralHogSeedFiles } from '../domain/seed.js';
import type { HogReplaceSummary, StoredHogMark, StoredHunt, Stores } from '../domain/stores.js';
import type { Logger } from '../lib/logger.js';

type HogStores = Pick<Stores, 'hunts' | 'feralHogs'>;

/** The lands with booklet evidence of hogs (any season), and the lines that say so. */
async function evidenceOf(stores: HogStores, rule: FeralHogRule, landIds?: readonly number[]): Promise<HogEvidence[]> {
  return hogEvidence(await stores.feralHogs.evidenceHunts(rule.animal, landIds), rule);
}

/** Rebuilds one season's hog rows at these lands (every land when absent). */
export async function rebuildHogHunts(
  stores: HogStores,
  rule: FeralHogRule,
  seasonStartYear: number,
  landIds?: readonly number[],
): Promise<HogReplaceSummary> {
  const evidenceLands = new Set((await evidenceOf(stores, rule, landIds)).map((e) => e.publicLandId));
  const marks = await stores.feralHogs.marks(landIds);
  const sources = await stores.feralHogs.sourceHunts(seasonStartYear, landIds);
  const rows = hogRows(sources, (land, name) => hogStatus(land, name, marks, evidenceLands).status === 'yes', rule);
  return stores.feralHogs.replaceHogHunts(seasonStartYear, landIds ?? null, rows);
}

/** Rebuilds every held season's hog rows at these lands (every land when absent). */
export async function rebuildAllHogHunts(
  stores: HogStores,
  rule: FeralHogRule,
  landIds?: readonly number[],
): Promise<HogReplaceSummary> {
  let inserted = 0;
  let updated = 0;
  let deleted = 0;
  for (const season of await stores.hunts.seasons()) {
    const done = await rebuildHogHunts(stores, rule, season, landIds);
    inserted += done.inserted;
    updated += done.updated;
    deleted += done.deleted;
  }
  return { inserted, updated, deleted };
}

/**
 * Start-up: seeds staff's marks from the committed file when the database has none, then rebuilds
 * every season's hog rows when the rule changed, marks were seeded or hunt years were loaded.
 */
export async function syncFeralHogs(
  stores: HogStores,
  rule: FeralHogRule,
  seeds: FeralHogSeedFiles,
  logger: Logger,
  seededSeasons: readonly number[],
): Promise<void> {
  let seeded = false;
  if (!(await stores.feralHogs.hasMarks())) {
    const marks = await seeds.read();
    if (marks !== null && marks.length > 0) {
      const { applied, unknownKeys } = await stores.feralHogs.seedMarks(marks);
      if (unknownKeys.length > 0) logger.warn('feral hog marks for unknown lands', { lands: unknownKeys });
      logger.info('seeded feral hog marks', { marks: applied });
      seeded = applied > 0;
    }
  }
  const stale = (await stores.feralHogs.ruleVersion()) !== HOG_RULE_VERSION;
  if (!stale && !seeded && seededSeasons.length === 0) return;
  const done =
    stale || seeded ? await rebuildAllHogHunts(stores, rule) : await rebuildSeasons(stores, rule, seededSeasons);
  await stores.feralHogs.setRuleVersion(HOG_RULE_VERSION);
  logger.info('rebuilt feral hog hunts', { ...done });
}

async function rebuildSeasons(
  stores: HogStores,
  rule: FeralHogRule,
  seasons: readonly number[],
): Promise<HogReplaceSummary> {
  let inserted = 0;
  let updated = 0;
  let deleted = 0;
  for (const season of seasons) {
    const done = await rebuildHogHunts(stores, rule, season);
    inserted += done.inserted;
    updated += done.updated;
    deleted += done.deleted;
  }
  return { inserted, updated, deleted };
}

/** Writes staff's marks to the seed file. Returns the path. */
export async function exportFeralHogSeed(stores: HogStores, seeds: FeralHogSeedFiles): Promise<string> {
  return seeds.write(await stores.feralHogs.exportMarks());
}

/** What the public area page says about a land's hogs (`PublicLandDto.feral_hogs`). */
export async function landHogs(stores: HogStores, rule: FeralHogRule, landId: number): Promise<LandFeralHogsDto> {
  const marks = await stores.feralHogs.marks([landId]);
  const evidence = new Set((await evidenceOf(stores, rule, [landId])).map((e) => e.publicLandId));
  const land = hogStatus(landId, null, marks, evidence);
  const sectionYes = marks.some((m) => m.locationName !== '' && m.status === 'yes');
  const status = land.status === 'yes' || sectionYes ? 'yes' : 'unknown';
  return {
    status,
    animal: rule.animal,
    sections_without:
      status === 'yes'
        ? marks.filter((m) => m.locationName !== '' && m.status === 'no').map((m) => m.locationName)
        : [],
  };
}

/** A land's hog status for the staff lands list. */
export type LandHogListStatus = 'yes' | 'no' | 'evidence' | 'unknown';

/** Every land's status for the staff list: staff's whole-land mark, else the evidence, else unknown. */
export async function landHogStatuses(stores: HogStores, rule: FeralHogRule): Promise<Map<number, LandHogListStatus>> {
  const marks = await stores.feralHogs.marks();
  const evidence = new Set((await evidenceOf(stores, rule)).map((e) => e.publicLandId));
  const out = new Map<number, LandHogListStatus>();
  for (const id of evidence) out.set(id, 'evidence');
  for (const m of marks) {
    if (m.locationName === '') out.set(m.publicLandId, m.status);
    else if (m.status === 'yes' && !out.has(m.publicLandId)) out.set(m.publicLandId, 'yes');
  }
  return out;
}

/** One section of a land on the staff page. */
export interface HogSection {
  /** '' = the whole land. */
  readonly locationName: string;
  readonly mark: StoredHogMark | null;
  readonly status: HogMarkStatus | 'unknown';
  readonly source: HogStatusSource;
  /** Hog rows there now (every season), the user marks on them, and the rows it would have with hogs. */
  readonly hogHunts: number;
  readonly userMarks: number;
  readonly hogHuntsIfYes: number;
}

export interface LandHogDetail {
  readonly sections: readonly HogSection[];
  readonly evidence: readonly HogEvidence[];
}

/**
 * The staff page: the land itself plus each section (its location names in the latest season when
 * there are several, and any marked one), with staff's mark, the status it resolves to, and what the
 * rule makes there.
 */
export async function landHogDetail(stores: HogStores, rule: FeralHogRule, landId: number): Promise<LandHogDetail> {
  const marks = await stores.feralHogs.marks([landId]);
  const evidence = await evidenceOf(stores, rule, [landId]);
  const evidenceLands = new Set(evidence.map((e) => e.publicLandId));
  const seasons = await stores.hunts.seasons();
  const latest = seasons.at(-1);
  const sources = latest === undefined ? [] : await stores.feralHogs.sourceHunts(latest, [landId]);
  const allNames = [...new Set([...sources.map((s) => s.locationName), ...marks.map((m) => m.locationName)])]
    .filter((n) => n !== '')
    .sort((a, b) => a.localeCompare(b));
  // A land under one name is only "the whole land"; its name is listed alone only when staff marked it.
  const names = allNames.length > 1 ? allNames : allNames.filter((n) => marks.some((m) => m.locationName === n));
  const counts = new Map((await stores.feralHogs.sectionCounts(landId)).map((c) => [c.locationName, c]));
  const ifYes = new Map<string, number>();
  if (latest !== undefined) {
    for (const row of hogRows(sources, () => true, rule)) {
      ifYes.set(row.locationName, (ifYes.get(row.locationName) ?? 0) + 1);
    }
  }
  const section = (name: string): HogSection => {
    const resolved = hogStatus(landId, name === '' ? null : name, marks, evidenceLands);
    const mark = marks.find((m) => m.locationName === name) ?? null;
    const count =
      name === ''
        ? [...counts.values()].reduce(
            (sum, c) => ({ hogHunts: sum.hogHunts + c.hogHunts, marks: sum.marks + c.marks }),
            { hogHunts: 0, marks: 0 },
          )
        : (counts.get(name) ?? { hogHunts: 0, marks: 0 });
    return {
      locationName: name,
      mark,
      status: resolved.status,
      source: resolved.source,
      hogHunts: count.hogHunts,
      userMarks: count.marks,
      hogHuntsIfYes: name === '' ? [...ifYes.values()].reduce((a, b) => a + b, 0) : (ifYes.get(name) ?? 0),
    };
  };
  return { sections: ['', ...names].map(section), evidence };
}

/** `HuntDto.hog_rule` for the generated hog rows among these hunts, by hunt id. */
export async function huntHogRules(
  stores: HogStores,
  hunts: readonly Pick<StoredHunt, 'id' | 'origin'>[],
): Promise<Map<number, HogRuleDto>> {
  const ids = hunts.filter((h) => h.origin === 'hog-rule').map((h) => h.id);
  if (ids.length === 0) return new Map();
  const seasons = await stores.feralHogs.hogSeasons(ids);
  return new Map(
    ids.map((id) => [
      id,
      {
        seasons: (seasons.get(id) ?? []).map((s) => ({
          animal: s.animal,
          weapon_type: s.weaponType,
          start_date: s.startDate,
          end_date: s.endDate,
        })),
      },
    ]),
  );
}
