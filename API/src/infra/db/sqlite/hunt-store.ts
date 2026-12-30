import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  notInArray,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { z } from 'zod';
import { ConflictError, NotFoundError, ValidationError } from '../../../domain/errors.js';
import type { CalendarMonth, RangeCount } from '../../../domain/calendar-month.js';
import type { DayRange } from '../../../domain/mark-days.js';
import {
  HuntRecordSchema,
  LocationTypeSchema,
  SpecificationTagSchema,
  STATE_SEASON_MARK,
} from '../../../domain/hunt.js';
import type { DatedHunt } from '../../../domain/season-overview.js';
import type { SeasonDates } from '../../../domain/season-phase.js';
import { NOT_SPECIFIED, type SearchScope } from '../../../domain/vocabulary.js';
import type {
  AuditActor,
  CalendarDays,
  CalendarSpans,
  CalendarWindow,
  HuntChange,
  HuntAreaResult,
  HuntClusterResult,
  HuntFilter,
  HuntInput,
  HuntLandLink,
  HuntLandRelink,
  HuntLandRelinkSummary,
  HuntFacts,
  HuntPage,
  HuntSearchResult,
  HuntStore,
  ImportRun,
  ImportSummary,
  CountyList,
  LocationNameCount,
  LocationSummary,
  PendingImport,
  SeasonImport,
  SeasonStats,
  StoredFilterOptions,
  StoredHunt,
  TrophySortData,
} from '../../../domain/stores.js';
import { RULE_ORIGINS } from '../../../domain/stores.js';
import { recordAuditTx } from './audit-store.js';
import { moveInvites } from './hunt-invite-store.js';
import { moveMarks } from './hunt-mark-store.js';
import { moveTripItems } from './trip-store.js';
import type { SqliteDb } from './client.js';
import {
  calendarDayRows,
  calendarMonthRows,
  calendarRangeRows,
  calendarSpanRows,
  countByLocationName,
  countHunts,
  countyLists,
  datedHunts,
  filterOptions,
  getHunt,
  getHunts,
  huntFacts,
  huntIds,
  locationSummary,
  searchAreas,
  searchClusters,
  searchHunts,
  latestSeason,
  latestSeasonDates,
  seasons,
  seasonStats,
} from './hunt-query.js';
import { chunks, IN_CHUNK, idOf, lookupIds, settle, type SqliteTx } from './lookups.js';
import {
  animals,
  counties,
  huntCounties,
  huntInvites,
  huntMarks,
  hunts,
  huntSpecifications,
  imports,
  publicLandAnimals,
  publicLands,
  seedFiles,
  specifications,
  tripItems,
  weaponTypes,
} from './schema.js';

const CANONICAL_TAGS: ReadonlySet<string> = new Set(SpecificationTagSchema.options);
const SPEC_SEPARATOR = '; ';

/** The booklet version kept on an edited row (`hunts.imported_json`). */
const HuntChangeSchema = HuntRecordSchema.and(z.object({ publicLandId: z.number().int().nullable() }));

export class SqliteHuntStore implements HuntStore {
  constructor(private readonly db: SqliteDb) {}

  importSeason(input: SeasonImport): Promise<ImportSummary> {
    return settle(() => this.db.transaction((tx) => importSeasonTx(tx, input)));
  }

  searchHunts(filter: HuntFilter = {}, page: HuntPage = {}): Promise<HuntSearchResult> {
    return settle(() => searchHunts(this.db, filter, page));
  }

  searchClusters(filter: HuntFilter, page: HuntPage): Promise<HuntClusterResult> {
    return settle(() => searchClusters(this.db, filter, page));
  }

  searchAreas(filter: HuntFilter, page: HuntPage): Promise<HuntAreaResult> {
    return settle(() => searchAreas(this.db, filter, page));
  }

  locationSummary(filter: HuntFilter = {}): Promise<LocationSummary> {
    return settle(() => locationSummary(this.db, filter));
  }

  countHunts(filter: HuntFilter = {}): Promise<number> {
    return settle(() => countHunts(this.db, filter));
  }

  huntIds(filter: HuntFilter = {}): Promise<number[]> {
    return settle(() => huntIds(this.db, filter));
  }

  huntFacts(seasonStartYear: number, trophy?: TrophySortData): Promise<HuntFacts[]> {
    return settle(() => huntFacts(this.db, seasonStartYear, trophy));
  }

  getHunts(ids: readonly number[]): Promise<StoredHunt[]> {
    return settle(() => getHunts(this.db, ids));
  }

  countByLocationName(filter: HuntFilter = {}): Promise<LocationNameCount[]> {
    return settle(() => countByLocationName(this.db, filter));
  }

  calendarSpans(filter: HuntFilter, window: CalendarWindow): Promise<CalendarSpans> {
    return settle(() => calendarSpanRows(this.db, filter, window));
  }

  calendarDays(filter: HuntFilter, window: CalendarWindow): Promise<CalendarDays> {
    return settle(() => calendarDayRows(this.db, filter, window));
  }

  calendarMonths(filter: HuntFilter, months: readonly string[]): Promise<CalendarMonth[]> {
    return settle(() => calendarMonthRows(this.db, filter, months));
  }

  calendarRanges(filter: HuntFilter, ranges: readonly DayRange[]): Promise<RangeCount[]> {
    return settle(() => calendarRangeRows(this.db, filter, ranges));
  }

  countyLists(seasonStartYear: number): Promise<CountyList[]> {
    return settle(() => countyLists(this.db, seasonStartYear));
  }

  filterOptions(seasonStartYears?: readonly number[], scope?: SearchScope): Promise<StoredFilterOptions> {
    return settle(() => filterOptions(this.db, seasonStartYears, scope));
  }

  seasons(): Promise<number[]> {
    return settle(() => seasons(this.db));
  }

  latestSeason(): Promise<number | null> {
    return settle(() => latestSeason(this.db));
  }

  latestSeasonDates(): Promise<SeasonDates | null> {
    return settle(() => latestSeasonDates(this.db));
  }

  datedHunts(filter: HuntFilter): Promise<DatedHunt[]> {
    return settle(() => datedHunts(this.db, filter));
  }

  exportSeason(seasonStartYear: number): Promise<SeasonImport> {
    return settle(() => exportSeason(this.db, seasonStartYear));
  }

  landLinks(): Promise<HuntLandLink[]> {
    return settle(() =>
      this.db
        .selectDistinct({
          seasonStartYear: hunts.seasonStartYear,
          locationType: hunts.locationType,
          locationName: hunts.locationName,
          publicLandId: hunts.publicLandId,
          publicLandKey: publicLands.nameKey,
        })
        .from(hunts)
        .leftJoin(publicLands, eq(publicLands.id, hunts.publicLandId))
        .where(eq(hunts.origin, 'import'))
        .orderBy(asc(hunts.seasonStartYear), asc(hunts.locationType), asc(hunts.locationName))
        .all()
        .map((r) => ({ ...r, locationType: LocationTypeSchema.parse(r.locationType) })),
    );
  }

  relinkLands(changes: readonly HuntLandRelink[]): Promise<HuntLandRelinkSummary> {
    return settle(() => this.db.transaction((tx) => relinkLandsTx(tx, changes)));
  }

  landLinkVersion(): Promise<string | null> {
    return settle(
      () =>
        this.db.select({ v: seedFiles.sha256 }).from(seedFiles).where(eq(seedFiles.key, LAND_LINK_KEY)).get()?.v ??
        null,
    );
  }

  setLandLinkVersion(version: string): Promise<void> {
    return settle(() => {
      const row = { sha256: version, loadedAt: new Date().toISOString() };
      this.db
        .insert(seedFiles)
        .values({ key: LAND_LINK_KEY, ...row })
        .onConflictDoUpdate({ target: seedFiles.key, set: row })
        .run();
    });
  }

  seasonSeedHash(seasonStartYear: number): Promise<string | null> {
    const key = seasonSeedKey(seasonStartYear);
    return settle(
      () => this.db.select({ v: seedFiles.sha256 }).from(seedFiles).where(eq(seedFiles.key, key)).get()?.v ?? null,
    );
  }

  setSeasonSeedHash(seasonStartYear: number, sha256: string): Promise<void> {
    return settle(() => {
      const row = { sha256, loadedAt: new Date().toISOString() };
      this.db
        .insert(seedFiles)
        .values({ key: seasonSeedKey(seasonStartYear), ...row })
        .onConflictDoUpdate({ target: seedFiles.key, set: row })
        .run();
    });
  }

  getHunt(id: number): Promise<StoredHunt | null> {
    return settle(() => getHunt(this.db, id));
  }

  createHunt(seasonStartYear: number, change: HuntChange, actor: AuditActor): Promise<StoredHunt> {
    return settle(() =>
      this.db.transaction((tx) => {
        const latest = tx
          .select({ id: imports.id })
          .from(imports)
          .where(eq(imports.seasonStartYear, seasonStartYear))
          .orderBy(desc(imports.id))
          .limit(1)
          .get();
        if (!latest) {
          throw new ValidationError(`There is no ${String(seasonStartYear)} season yet; import its booklet first`);
        }
        const ids = resolveIds(tx, change);
        const id = tx
          .insert(hunts)
          .values({
            importId: latest.id,
            seasonStartYear,
            ...huntColumns(change, ids),
            origin: 'manual',
            editedAt: new Date().toISOString(),
            editedBy: actor.label,
          })
          .returning({ id: hunts.id })
          .get().id;
        writeLinks(tx, id, change, ids);
        const created = mustGet(tx, id);
        recordAuditTx(tx, { actor, action: 'hunt.create', entity: 'hunt', entityId: String(id), after: created });
        return created;
      }),
    );
  }

  updateHunt(id: number, change: HuntChange, expectedVersion: number, actor: AuditActor): Promise<StoredHunt> {
    return settle(() =>
      this.db.transaction((tx) => {
        const before = currentVersion(tx, id, expectedVersion);
        const ids = resolveIds(tx, change);
        tx.update(hunts)
          .set({
            ...huntColumns(change, ids),
            origin: 'manual',
            version: before.version + 1,
            editedAt: new Date().toISOString(),
            editedBy: actor.label,
            // The first edit keeps the booklet's version so it can be restored.
            ...(before.origin === 'import' ? { importedJson: JSON.stringify(changeOf(before)) } : {}),
          })
          .where(eq(hunts.id, id))
          .run();
        writeLinks(tx, id, change, ids);
        const after = mustGet(tx, id);
        recordAuditTx(tx, { actor, action: 'hunt.update', entity: 'hunt', entityId: String(id), before, after });
        return after;
      }),
    );
  }

  deleteHunt(id: number, expectedVersion: number, actor: AuditActor): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const before = currentVersion(tx, id, expectedVersion);
        tx.delete(hunts).where(eq(hunts.id, id)).run();
        recordAuditTx(tx, { actor, action: 'hunt.delete', entity: 'hunt', entityId: String(id), before });
      });
    });
  }

  revertHunt(id: number, expectedVersion: number, actor: AuditActor): Promise<StoredHunt> {
    return settle(() =>
      this.db.transaction((tx) => {
        const before = currentVersion(tx, id, expectedVersion);
        const stored = tx.select({ json: hunts.importedJson }).from(hunts).where(eq(hunts.id, id)).get()?.json;
        if (stored == null) {
          throw new ConflictError('This hunt was added by hand, so there is no booklet version to go back to');
        }
        const booklet = HuntChangeSchema.parse(JSON.parse(stored));
        const ids = resolveIds(tx, booklet);
        tx.update(hunts)
          .set({
            ...huntColumns(booklet, ids),
            origin: 'import',
            version: before.version + 1,
            editedAt: null,
            editedBy: null,
            importedJson: null,
            // A booklet row again: nothing waits for staff to decide on.
            ...NO_PENDING,
          })
          .where(eq(hunts.id, id))
          .run();
        writeLinks(tx, id, booklet, ids);
        const after = mustGet(tx, id);
        recordAuditTx(tx, { actor, action: 'hunt.revert', entity: 'hunt', entityId: String(id), before, after });
        return after;
      }),
    );
  }

  pendingImport(id: number): Promise<PendingImport | null> {
    return settle(() => pendingImportOf(this.db, id));
  }

  acceptPendingImport(id: number, expectedVersion: number, actor: AuditActor): Promise<StoredHunt> {
    return settle(() =>
      this.db.transaction((tx) => {
        const before = currentVersion(tx, id, expectedVersion);
        const pending = pendingImportOf(tx, id);
        if (!pending) throw new ConflictError('No newer booklet data is waiting on this hunt');
        const ids = resolveIds(tx, pending.values);
        tx.update(hunts)
          .set({
            ...huntColumns(pending.values, ids),
            importId: pending.importId,
            origin: 'import',
            version: before.version + 1,
            editedAt: null,
            editedBy: null,
            importedJson: null,
            ...NO_PENDING,
          })
          .where(eq(hunts.id, id))
          .run();
        writeLinks(tx, id, pending.values, ids);
        const after = mustGet(tx, id);
        recordAuditTx(tx, {
          actor,
          action: 'hunt.accept-import',
          entity: 'hunt',
          entityId: String(id),
          before,
          after,
        });
        return after;
      }),
    );
  }

  dismissPendingImport(id: number, expectedVersion: number, actor: AuditActor): Promise<StoredHunt> {
    return settle(() =>
      this.db.transaction((tx) => {
        currentVersion(tx, id, expectedVersion);
        const pending = pendingImportOf(tx, id);
        if (!pending) throw new ConflictError('No newer booklet data is waiting on this hunt');
        tx.update(hunts)
          .set({ pendingImportJson: null, pendingImportId: null, pendingDismissedJson: JSON.stringify(pending.values) })
          .where(eq(hunts.id, id))
          .run();
        const after = mustGet(tx, id);
        recordAuditTx(tx, {
          actor,
          action: 'hunt.dismiss-import',
          entity: 'hunt',
          entityId: String(id),
          before: pending,
        });
        return after;
      }),
    );
  }

  listImports(): Promise<ImportRun[]> {
    return settle(() => this.db.select().from(imports).orderBy(desc(imports.id)).all().map(toImportRun));
  }

  getImport(id: number): Promise<ImportRun | null> {
    return settle(() => {
      const row = this.db.select().from(imports).where(eq(imports.id, id)).get();
      return row ? toImportRun(row) : null;
    });
  }

  seasonStats(): Promise<SeasonStats[]> {
    return settle(() => seasonStats(this.db));
  }
}

function toImportRun(r: typeof imports.$inferSelect): ImportRun {
  return {
    id: r.id,
    seasonStartYear: r.seasonStartYear,
    sourceFile: r.sourceFile,
    fileSha256: r.fileSha256,
    importedAt: r.importedAt,
    rowsInserted: r.rowsInserted,
    rowsReplaced: r.rowsReplaced,
    rowsUpdated: r.rowsUpdated,
    llmCalls: r.llmCalls,
    warnings: JSON.parse(r.warningsJson) as string[],
  };
}

// ---------------------------------------------------------------------------
// Staff edits
// ---------------------------------------------------------------------------

export interface HuntIds {
  readonly animalId: number;
  readonly weaponTypeId: number;
  readonly countyIds: ReadonlyMap<string, number>;
  readonly specIds: ReadonlyMap<string, number>;
}

/**
 * The row at the version the editor read; NotFoundError or ConflictError otherwise. Generated feral
 * hog rows are never edited by hand: they follow their seasons and the land's hog mark.
 */
function currentVersion(tx: SqliteTx, id: number, expectedVersion: number): StoredHunt {
  const hunt = getHunt(tx, id);
  if (!hunt) throw new NotFoundError(`No hunt ${String(id)}`);
  if (hunt.origin === 'hog-rule') {
    throw new ConflictError(
      "This feral hog hunt is made from the land's other seasons; change those seasons or the land's hog mark instead",
    );
  }
  if (hunt.origin === 'corps-rule') {
    throw new ConflictError(
      "This hunt is made from the Corps project's rules and Georgia's seasons; change the project's rules or those seasons instead",
    );
  }
  if (hunt.version !== expectedVersion) {
    throw new ConflictError('Someone else changed this hunt since you opened it; reload it and try again');
  }
  return hunt;
}

function mustGet(tx: SqliteTx, id: number): StoredHunt {
  const hunt = getHunt(tx, id);
  if (!hunt) throw new NotFoundError(`No hunt ${String(id)}`);
  return hunt;
}

/** Lookup ids for a change (new names are added to the lists); the public land must exist. */
export function resolveIds(tx: SqliteTx, change: HuntChange): HuntIds {
  return resolveAllIds(tx, [change])(change);
}

/** `resolveIds` for each of these changes, looked up in one go. */
export function resolveAllIds(tx: SqliteTx, changes: readonly HuntChange[]): (change: HuntChange) => HuntIds {
  const landIds = [...new Set(changes.flatMap((c) => c.publicLandId ?? []))];
  for (const part of chunks(landIds, IN_CHUNK)) {
    const lands = tx.select({ id: publicLands.id }).from(publicLands).where(inArray(publicLands.id, part)).all();
    const known = new Set(lands.map((l) => l.id));
    const missing = part.find((id) => !known.has(id));
    if (missing !== undefined) throw new ValidationError(`No public land ${String(missing)}`);
  }
  const animalIds = lookupIds(
    tx,
    animals,
    changes.map((c) => c.animal),
  );
  const weaponIds = lookupIds(
    tx,
    weaponTypes,
    changes.map((c) => c.weapon_type),
  );
  const countyIds = lookupIds(
    tx,
    counties,
    changes.flatMap((c) => c.counties),
  );
  const specIds = lookupIds(
    tx,
    specifications,
    changes.flatMap((c) => c.specifications.filter((s) => CANONICAL_TAGS.has(s))),
  );
  return (change) => ({
    animalId: idOf(animalIds, change.animal),
    weaponTypeId: idOf(weaponIds, change.weapon_type),
    countyIds,
    specIds,
  });
}

type HuntColumns = Pick<
  typeof hunts.$inferInsert,
  | 'locationType'
  | 'locationName'
  | 'publicLandId'
  | 'animalId'
  | 'weaponTypeId'
  | 'startDate'
  | 'endDate'
  | 'specificationsText'
  | 'bagLimitNotes'
  | 'sourcePage'
  | 'sourceText'
>;

export function huntColumns(change: HuntChange, ids: HuntIds): HuntColumns {
  return {
    locationType: change.location_type,
    locationName: change.location_name.trim(),
    publicLandId: change.publicLandId,
    animalId: ids.animalId,
    weaponTypeId: ids.weaponTypeId,
    startDate: change.start_date,
    endDate: change.end_date,
    specificationsText: change.specifications.join(SPEC_SEPARATOR),
    bagLimitNotes: change.bag_limit_notes,
    sourcePage: change.source_page,
    sourceText: change.source_text,
  };
}

export interface HuntLinks {
  readonly huntId: number;
  readonly change: HuntChange;
  readonly ids: HuntIds;
}

/** Replaces a hunt's county and tag links; records the animal as available at its land. */
function writeLinks(tx: SqliteTx, huntId: number, change: HuntChange, ids: HuntIds): void {
  writeAllLinks(tx, [{ huntId, change, ids }]);
}

/** `writeLinks` for many hunts, in as few statements as it takes: an import has thousands. */
export function writeAllLinks(tx: SqliteTx, links: readonly HuntLinks[]): void {
  for (const part of chunks(links, IN_CHUNK)) {
    const written = part.map((l) => l.huntId);
    tx.delete(huntCounties).where(inArray(huntCounties.huntId, written)).run();
    tx.delete(huntSpecifications).where(inArray(huntSpecifications.huntId, written)).run();
  }
  const countyLinks = links.flatMap(({ huntId, change, ids }) =>
    [...new Set(change.counties.map((c) => c.trim()).filter(Boolean))].map((c) => ({
      huntId,
      countyId: idOf(ids.countyIds, c),
    })),
  );
  for (const part of chunks(countyLinks, IN_CHUNK)) tx.insert(huntCounties).values(part).onConflictDoNothing().run();

  const specLinks = links.flatMap(({ huntId, change, ids }) =>
    change.specifications
      .filter((s) => CANONICAL_TAGS.has(s))
      .map((s) => ({ huntId, specificationId: idOf(ids.specIds, s) })),
  );
  for (const part of chunks(specLinks, IN_CHUNK))
    tx.insert(huntSpecifications).values(part).onConflictDoNothing().run();

  const landAnimals = new Map(
    links.flatMap(({ change: { publicLandId }, ids: { animalId } }) =>
      publicLandId === null ? [] : [[`${String(publicLandId)}|${String(animalId)}`, { publicLandId, animalId }]],
    ),
  );
  for (const part of chunks([...landAnimals.values()], IN_CHUNK)) {
    tx.insert(publicLandAnimals).values(part).onConflictDoNothing().run();
  }
}

const NO_PENDING = { pendingImportJson: null, pendingImportId: null, pendingDismissedJson: null } as const;

/** The booklet version waiting on a staff row, with the import it came from; null when none. */
function pendingImportOf(db: SqliteDb | SqliteTx, id: number): PendingImport | null {
  const row = db
    .select({
      json: hunts.pendingImportJson,
      importId: imports.id,
      importedAt: imports.importedAt,
      sourceFile: imports.sourceFile,
    })
    .from(hunts)
    .innerJoin(imports, eq(imports.id, hunts.pendingImportId))
    .where(eq(hunts.id, id))
    .get();
  if (row?.json == null) return null;
  return {
    importId: row.importId,
    importedAt: row.importedAt,
    sourceFile: row.sourceFile,
    values: HuntChangeSchema.parse(JSON.parse(row.json)),
  };
}

/** The editable fields of a stored hunt. */
function changeOf(h: StoredHunt): HuntChange {
  return {
    location_type: h.location_type,
    location_name: h.location_name,
    counties: h.counties,
    animal: h.animal,
    weapon_type: h.weapon_type,
    start_date: h.start_date,
    end_date: h.end_date,
    specifications: h.specifications,
    bag_limit_notes: h.bag_limit_notes,
    source_page: h.source_page,
    source_text: h.source_text,
    publicLandId: h.publicLandId,
  };
}

// ---------------------------------------------------------------------------
// Export and import
// ---------------------------------------------------------------------------

/** A season's rows as an import (without generated hog rows), in id order, described by its latest import. */
function exportSeason(db: SqliteDb, seasonStartYear: number): SeasonImport {
  const latest = db
    .select()
    .from(imports)
    .where(eq(imports.seasonStartYear, seasonStartYear))
    .orderBy(desc(imports.id))
    .limit(1)
    .get();
  if (!latest) throw new Error(`No imports for season ${String(seasonStartYear)}`);

  const rows = db
    .select({
      id: hunts.id,
      locationType: hunts.locationType,
      locationName: hunts.locationName,
      landKey: publicLands.nameKey,
      animal: animals.name,
      weaponType: weaponTypes.name,
      startDate: hunts.startDate,
      endDate: hunts.endDate,
      specificationsText: hunts.specificationsText,
      bagLimitNotes: hunts.bagLimitNotes,
      sourcePage: hunts.sourcePage,
      sourceText: hunts.sourceText,
      origin: hunts.origin,
    })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .leftJoin(publicLands, eq(publicLands.id, hunts.publicLandId))
    // Feral hog rows are rebuilt from the seasons and marks, so seed files keep only the booklet's.
    .where(and(eq(hunts.seasonStartYear, seasonStartYear), notInArray(hunts.origin, [...RULE_ORIGINS])))
    .orderBy(asc(hunts.id))
    .all();

  const countiesByHunt = new Map<number, string[]>();
  for (const part of chunks(
    rows.map((r) => r.id),
    IN_CHUNK,
  )) {
    for (const { huntId, name } of db
      .select({ huntId: huntCounties.huntId, name: counties.name })
      .from(huntCounties)
      .innerJoin(counties, eq(counties.id, huntCounties.countyId))
      .where(inArray(huntCounties.huntId, part))
      .orderBy(asc(counties.name))
      .all()) {
      countiesByHunt.set(huntId, [...(countiesByHunt.get(huntId) ?? []), name]);
    }
  }

  return {
    seasonStartYear,
    sourceFile: latest.sourceFile,
    fileSha256: latest.fileSha256,
    llmCalls: latest.llmCalls,
    warnings: JSON.parse(latest.warningsJson) as string[],
    records: rows.map((r): HuntInput => ({
      location_type: LocationTypeSchema.parse(r.locationType),
      location_name: r.locationName,
      counties: countiesByHunt.get(r.id) ?? [],
      animal: r.animal,
      weapon_type: r.weaponType,
      start_date: r.startDate,
      end_date: r.endDate,
      specifications: r.specificationsText === '' ? [] : r.specificationsText.split(SPEC_SEPARATOR),
      bag_limit_notes: r.bagLimitNotes,
      source_page: r.sourcePage,
      source_text: r.sourceText,
      publicLandKey: r.landKey,
      // Staff rows stay protected when the seed file is replayed.
      ...(r.origin === 'manual' ? { origin: 'manual' as const } : {}),
    })),
  };
}

/** The fields the re-import rule compares. */
interface HuntIdentity {
  readonly location_type: string;
  readonly location_name: string;
  readonly animal: string;
  readonly weapon_type: string;
  readonly start_date: string | null;
  readonly end_date: string | null;
  readonly source_text: string;
}

/**
 * A staff row of the season being imported: its current values, the booklet values it was edited
 * from, and the booklet version waiting on it (any of them identifies it).
 */
interface ManualRow {
  readonly id: number;
  readonly current: HuntIdentity;
  readonly booklet: HuntIdentity | null;
  pending: HuntIdentity | null;
}

/**
 * The re-import rule, in one transaction. Hunt ids stay stable: a matched row is updated, never
 * deleted and inserted again.
 *  1. record the import;
 *  2. per new row, find booklet rows from *earlier* imports with the same location type, location
 *     name, animal and weapon type whose dates overlap it (or, for undated rows, that are undated
 *     in the same season); a row with weapon "Not Specified" also matches a record that names one,
 *     and an archery-only area's state-season span matches every "State Season" row (`weaponMatches`); a row an
 *     older parser named after a weapon label ("X (Archery & Primitive)") matches records of area X (`earlierNames`);
 *     and a "State season" row matches whatever its dates when it came from the record's own printed line
 *     (`samePrintedLine`), and whatever its weapon when that line says archery only (`archeryOnlyLine`); from that
 *     line, a record of one part ("X (East of I-75)") matches the whole area's row it took over (`wholeAreaName`);
 *  3. if a staff row of the season covers the new row (by its current values, the booklet values it
 *     was edited from, or the version already waiting on it), skip the new row: its values wait on
 *     the staff row as pending import data (unless they equal the row's values or the version staff
 *     dismissed), and the matched booklet rows are absorbed into the staff row;
 *  4. otherwise update the closest match in place (`assignMatches`: every record takes its own
 *     row before any is merged away) and absorb its other matches that no record took;
 *  5. otherwise insert the row;
 *  6. last, delete the season's rows whose own printed state-season line no longer gives them (`dropLineRows`). Any
 *     other row without a match stays: the file may lack hunts only Gemini could read.
 * Rows of the same import never match each other (an updated row carries this import's id), so a
 * range the booklet now prints as two keeps its id on the first and adds the second.
 */
function importSeasonTx(tx: SqliteTx, input: SeasonImport): ImportSummary {
  const { records, seasonStartYear } = input;
  const created = tx
    .insert(imports)
    .values({
      seasonStartYear,
      sourceFile: input.sourceFile,
      fileSha256: input.fileSha256,
      importedAt: new Date().toISOString(),
      llmCalls: input.llmCalls,
      warningsJson: JSON.stringify(input.warnings),
    })
    .returning({ id: imports.id })
    .get();
  const importId = created.id;

  const animalIds = lookupIds(
    tx,
    animals,
    records.map((r) => r.animal),
  );
  const weaponIds = lookupIds(
    tx,
    weaponTypes,
    records.map((r) => r.weapon_type),
  );
  const countyIds = lookupIds(
    tx,
    counties,
    records.flatMap((r) => r.counties),
  );
  const specIds = lookupIds(
    tx,
    specifications,
    records.flatMap((r) => r.specifications.filter((s) => CANONICAL_TAGS.has(s))),
  );
  const landIds = publicLandIds(
    tx,
    records.map((r) => r.publicLandKey).filter((k): k is string => k !== null),
  );
  const manualRows = manualRowsOf(tx, seasonStartYear);
  const weaponIdOf = (name: string): number | undefined =>
    tx.select({ id: weaponTypes.id }).from(weaponTypes).where(eq(weaponTypes.name, name)).get()?.id;
  const defaults: DefaultWeapons = {
    none: weaponIdOf(NOT_SPECIFIED),
    smallGame: weaponIdOf(SMALL_GAME_WEAPONS),
    firearms: weaponIdOf(FIREARMS),
    archery: weaponIdOf(ARCHERY),
  };

  // First pass, before any write: each record's matches and the staff rows covering it.
  const given = new Set(records.map((r) => placeOf(r.location_type, r.location_name, r.animal)));
  const rowsAt = earlierRows(tx, input, importId);
  const plans = records.map((record): RecordPlan => {
    const whole = wholeAreaName(record, given);
    const animalId = idOf(animalIds, record.animal);
    const weaponTypeId = idOf(weaponIds, record.weapon_type);
    const publicLandId = record.publicLandKey === null ? null : (landIds.get(record.publicLandKey) ?? null);
    const covering =
      record.origin === 'manual'
        ? []
        : manualRows.filter(
            (m) =>
              sameHunt(record, m.current, whole) ||
              (m.booklet !== null && sameHunt(record, m.booklet, whole)) ||
              (m.pending !== null && sameHunt(record, m.pending, whole)),
          );
    // A later record of this import may match the version now waiting on the staff row.
    for (const row of covering) row.pending = record;
    return {
      record,
      change: { ...recordFields(record), publicLandId },
      ids: { animalId, weaponTypeId, countyIds, specIds },
      covering,
      matches: rowsAt(
        record.location_type,
        [...earlierNames(record.location_name), ...(whole === null ? [] : [whole])],
        animalId,
      )
        .filter(
          (m) => sameDates(record, m, seasonStartYear) || samePrintedLine(record, weaponTypeId, m, seasonStartYear),
        )
        .filter((m) => m.locationName !== whole || fromSameLine(record, m.sourceText))
        .filter((m) => weaponMatches(record, weaponTypeId, m, defaults)),
    };
  });
  const assigned = assignMatches(plans);
  const claimed = new Set(assigned.values());
  const gone = new Set<number>();
  /** A plan's matches no record updates and no earlier record absorbed. */
  const leftovers = (plan: RecordPlan): number[] => {
    const out = plan.matches.map((m) => m.id).filter((id) => !claimed.has(id) && !gone.has(id));
    for (const id of out) gone.add(id);
    return out;
  };

  let rowsReplaced = 0;
  let rowsUpdated = 0;
  let rowsInserted = 0;
  let rowsKept = 0;
  const warnings: string[] = [];
  // Each update's row as it is now: a record writes only its own, so all can be read at once.
  const earlier = new Map(getHunts(tx, [...claimed]).map((h) => [h.id, h]));
  const write = importWriter(tx);
  const links: HuntLinks[] = [];
  for (const [index, plan] of plans.entries()) {
    const { record, change, ids, covering } = plan;
    const [keeper] = covering;
    if (keeper) {
      for (const row of covering) {
        if (offerPending(tx, row.id, change, importId)) {
          warnings.push(
            `Newer booklet data is waiting on staff-edited hunt #${String(row.id)} (${record.location_name}, ` +
              `${record.animal}, ${record.weapon_type}); use it or keep the hunt's values on its edit page`,
          );
        }
      }
      rowsReplaced += absorbHunts(tx, keeper.id, leftovers(plan));
      rowsKept++;
      continue;
    }

    const row = { importId, seasonStartYear, ...huntColumns(change, ids), origin: record.origin ?? 'import' };
    const before = earlier.get(assigned.get(index) ?? 0);
    let huntId: number;
    if (before) {
      huntId = before.id;
      // An open staff edit form must see the change (409), so the version moves only with the values.
      const version = sameValues(changeOf(before), change) ? before.version : before.version + 1;
      write.update(huntId, { ...row, version });
      rowsUpdated++;
    } else {
      huntId = write.insert({ ...row, version: 1 });
      rowsInserted++;
    }
    links.push({ huntId, change, ids });
    rowsReplaced += absorbHunts(tx, huntId, leftovers(plan));
  }
  writeAllLinks(tx, links);
  const left = dropLineRows(tx, importId, input);
  rowsReplaced += left.dropped;
  warnings.push(...left.warnings);

  tx.update(imports)
    .set({
      rowsInserted,
      rowsReplaced,
      rowsUpdated,
      warningsJson: JSON.stringify([...input.warnings, ...warnings]),
    })
    .where(eq(imports.id, importId))
    .run();
  return { importId, seasonStartYear, rowsInserted, rowsReplaced, rowsUpdated, rowsKept };
}

type ImportedRow = HuntColumns & Pick<typeof hunts.$inferSelect, 'importId' | 'seasonStartYear' | 'origin' | 'version'>;

/** The statements an import repeats for each of its thousands of rows, built and compiled once. */
function importWriter(tx: SqliteTx): {
  readonly insert: (row: ImportedRow) => number;
  readonly update: (id: number, row: ImportedRow) => void;
} {
  const given = (name: string): SQL => sql`${sql.placeholder(name)}`;
  const row = {
    importId: given('importId'),
    seasonStartYear: given('seasonStartYear'),
    locationType: given('locationType'),
    locationName: given('locationName'),
    publicLandId: given('publicLandId'),
    animalId: given('animalId'),
    weaponTypeId: given('weaponTypeId'),
    startDate: given('startDate'),
    endDate: given('endDate'),
    specificationsText: given('specificationsText'),
    bagLimitNotes: given('bagLimitNotes'),
    sourcePage: given('sourcePage'),
    sourceText: given('sourceText'),
    origin: given('origin'),
    version: given('version'),
  } satisfies Record<keyof ImportedRow, SQL>;
  const insert = tx.insert(hunts).values(row).returning({ id: hunts.id }).prepare();
  const update = tx
    .update(hunts)
    .set(row)
    .where(eq(hunts.id, given('id')))
    .prepare();
  return {
    insert: (values) => insert.get({ ...values }).id,
    update: (id, values) => {
      update.run({ ...values, id });
    },
  };
}

/**
 * Rows of animals the booklet's line doesn't open after all: "SMALL GAME: State seasons." once gave foxes at an area whose
 * notes say "No fox or bobcat hunting.". The import reads that same line for the other animals, so the line is known to be
 * read whole, and no hunt is left to merge the row into. It goes, unless a user has it (a mark, an invite or a trip plan):
 * then it stays, and the import warns staff, who can correct or delete it.
 */
function dropLineRows(
  tx: SqliteTx,
  importId: number,
  { records, seasonStartYear }: SeasonImport,
): { dropped: number; warnings: string[] } {
  const place = (type: string, name: string): string => `${type}|${name}`;
  const linesAt = new Map<string, Set<string>>();
  for (const record of records) {
    const line = stateSeasonLine(record);
    if (line === null) continue;
    const at = place(record.location_type, record.location_name);
    linesAt.set(at, (linesAt.get(at) ?? new Set()).add(line));
  }
  const unread = tx
    .select({
      id: hunts.id,
      locationType: hunts.locationType,
      locationName: hunts.locationName,
      animal: animals.name,
      sourceText: hunts.sourceText,
    })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .where(and(eq(hunts.seasonStartYear, seasonStartYear), eq(hunts.origin, 'import'), ne(hunts.importId, importId)))
    .all()
    .filter((row) =>
      [...(linesAt.get(place(row.locationType, row.locationName)) ?? [])].some((l) => row.sourceText.startsWith(l)),
    );
  const used = usedHunts(
    tx,
    unread.map((row) => row.id),
  );
  const dropIds = unread.filter((row) => !used.has(row.id)).map((row) => row.id);
  for (const part of chunks(dropIds, IN_CHUNK)) tx.delete(hunts).where(inArray(hunts.id, part)).run();
  return {
    dropped: dropIds.length,
    warnings: unread
      .filter((row) => used.has(row.id))
      .map(
        (row) =>
          `The booklet doesn't open hunt #${String(row.id)} (${row.locationName}, ${row.animal}). It stays because users ` +
          'marked or planned it; correct or delete it on its edit page',
      ),
  };
}

/** Which of these hunts a user has: a mark, an invite or a trip plan (what `absorbHunts` moves). */
function usedHunts(tx: SqliteTx, ids: readonly number[]): Set<number> {
  const used = new Set<number>();
  for (const part of chunks(ids, IN_CHUNK)) {
    const rows = [
      ...tx.select({ id: huntMarks.huntId }).from(huntMarks).where(inArray(huntMarks.huntId, part)).all(),
      ...tx.select({ id: huntInvites.huntId }).from(huntInvites).where(inArray(huntInvites.huntId, part)).all(),
      ...tx.select({ id: tripItems.huntId }).from(tripItems).where(inArray(tripItems.huntId, part)).all(),
    ];
    for (const { id } of rows) if (id !== null) used.add(id);
  }
  return used;
}

/**
 * Hands the hunts being dropped over to the one kept, then deletes them; returns how many went.
 * Every table keyed by hunt id that holds user data (not rebuilt from the booklet or the harvest
 * reports) must be moved here, or a re-import that merges hunts loses it. Today: hunt marks
 * (`moveMarks`), hunt invites (`moveInvites`) and trip plans (`moveTripItems`).
 */
export function absorbHunts(tx: SqliteTx, keepId: number, dropIds: readonly number[]): number {
  const dropping = dropIds.filter((id) => id !== keepId);
  moveMarks(tx, keepId, dropping);
  moveInvites(tx, keepId, dropping);
  moveTripItems(tx, keepId, dropping);
  let dropped = 0;
  for (const part of chunks(dropping, IN_CHUNK)) {
    dropped += tx.delete(hunts).where(inArray(hunts.id, part)).returning({ id: hunts.id }).all().length;
  }
  return dropped;
}

/** An earlier booklet row a record matches, with what tells close matches apart. */
interface Match {
  readonly id: number;
  readonly locationName: string;
  readonly weaponTypeId: number;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly specificationsText: string;
  readonly bagLimitNotes: string;
  readonly sourceText: string;
  readonly seasonStartYear: number;
}

/**
 * The booklet rows of earlier imports that an import's records may match, by where and for which animal: of its season, or
 * with dates among the records' own. Read in one go, since a query for each of its thousands of records takes seconds.
 */
function earlierRows(
  tx: SqliteTx,
  { records, seasonStartYear }: SeasonImport,
  importId: number,
): (locationType: string, names: readonly string[], animalId: number) => Match[] {
  const key = (type: string, name: string, animalId: number): string => [type, name, animalId].join('|');
  const starts = records.flatMap((r) => r.start_date ?? []).sort();
  const ends = records.flatMap((r) => r.end_date ?? []).sort();
  const rows = tx
    .select({
      id: hunts.id,
      locationType: hunts.locationType,
      locationName: hunts.locationName,
      animalId: hunts.animalId,
      weaponTypeId: hunts.weaponTypeId,
      startDate: hunts.startDate,
      endDate: hunts.endDate,
      specificationsText: hunts.specificationsText,
      bagLimitNotes: hunts.bagLimitNotes,
      sourceText: hunts.sourceText,
      seasonStartYear: hunts.seasonStartYear,
    })
    .from(hunts)
    .where(
      and(
        ne(hunts.importId, importId),
        eq(hunts.origin, 'import'),
        or(
          eq(hunts.seasonStartYear, seasonStartYear),
          and(lte(hunts.startDate, ends.at(-1) ?? ''), gte(hunts.endDate, starts[0] ?? '')),
        ),
      ),
    )
    .orderBy(asc(hunts.id))
    .all();
  const byPlace = new Map<string, Match[]>();
  for (const { locationType, animalId, ...row } of rows) {
    const at = key(locationType, row.locationName, animalId);
    const there = byPlace.get(at);
    if (there) there.push(row);
    else byPlace.set(at, [row]);
  }
  return (locationType, names, animalId) =>
    names.flatMap((name) => byPlace.get(key(locationType, name, animalId)) ?? []);
}

/** One record of an import: what it would store, the rows it matches and the staff rows covering it. */
interface RecordPlan {
  readonly record: HuntInput;
  readonly change: HuntChange;
  readonly ids: HuntIds;
  readonly covering: readonly ManualRow[];
  readonly matches: readonly Match[];
}

/**
 * Which earlier row each record updates (record index → hunt id). A booklet can print several
 * overlapping hunts with the same identity (a quota hunt inside a longer season, say), so each
 * record takes its closest row before any row is merged away: same dates and details first, then
 * same dates, then same details, then the most overlapping days, then the lowest id. A row goes
 * to one record only; records a staff row covers take none.
 */
function assignMatches(plans: readonly RecordPlan[]): Map<number, number> {
  const pairs = plans.flatMap((plan, index) =>
    plan.covering.length > 0
      ? []
      : plan.matches.map((m) => ({ index, id: m.id, score: matchScore(plan.record, m, plan.ids.weaponTypeId) })),
  );
  pairs.sort((a, b) => {
    for (let i = 0; i < a.score.length; i++) {
      const diff = (b.score[i] ?? 0) - (a.score[i] ?? 0);
      if (diff !== 0) return diff;
    }
    return a.id - b.id || a.index - b.index;
  });
  const assigned = new Map<number, number>();
  const taken = new Set<number>();
  for (const { index, id } of pairs) {
    if (assigned.has(index) || taken.has(id)) continue;
    assigned.set(index, id);
    taken.add(id);
  }
  return assigned;
}

const SMALL_GAME_WEAPONS = 'Small Game Weapons';
const FIREARMS = 'Firearms';
const ARCHERY = 'Archery';

/**
 * What an older parser added to an area's name when its booklet printed one label for two weapons: it read the label
 * as a part of the area, and gave every row below it the weapon Firearms.
 */
const LABEL_IN_NAME = [' (Archery & Primitive)', ' (Archery & Primitive Weapons)'] as const;

/** The names a record's earlier rows may have: its own, and the ones made from a weapon label. */
function earlierNames(name: string): string[] {
  return [name, ...LABEL_IN_NAME.map((label) => `${name}${label}`)];
}

function namedAfterLabel(name: string): boolean {
  return LABEL_IN_NAME.some((label) => name.endsWith(label));
}

/**
 * Whether a Firearms row named after a weapon label may really be this record: the state's archery and primitive
 * weapons seasons were stored that way. The state's firearms season the area doesn't have then has no record of its
 * own, so it merges into the one it overlaps (the area's printed firearms hunt).
 */
function labelSeason(record: HuntInput, earlierName: string): boolean {
  return namedAfterLabel(earlierName) && record.specifications.includes('State Season');
}

/** A "State season" record's printed line, up to the statewide dates it was given; null for any other record. */
function stateSeasonLine(record: HuntInput): string | null {
  const mark = record.source_text.indexOf(STATE_SEASON_MARK);
  if (mark === -1 || !record.specifications.includes('State Season')) return null;
  return record.source_text.slice(0, mark + STATE_SEASON_MARK.length);
}

/** Whether an earlier row came from the same printed state-season line as this record. */
function fromSameLine(record: HuntInput, earlierSource: string): boolean {
  const line = stateSeasonLine(record);
  return line !== null && earlierSource.startsWith(line);
}

const placeOf = (type: string, name: string, animal: string): string => [type, name, animal.trim()].join('|');

/**
 * The whole area's name, for a state-season record of one part ("X (East of I-75)") that an older parser gave to all of
 * X: quail in the national forest, whose west part has dates of its own. Null for any other record, and where the
 * import gives the animal at the whole area too (`given`), whose row that is.
 */
function wholeAreaName(record: HuntInput, given: ReadonlySet<string>): string | null {
  const name = record.location_name;
  const part = name.endsWith(')') ? name.lastIndexOf(' (') : -1;
  if (part === -1 || stateSeasonLine(record) === null) return null;
  const whole = name.slice(0, part);
  return given.has(placeOf(record.location_type, whole, record.animal)) ? null : whole;
}

/**
 * Whether an earlier row came from the same printed line as this Archery record, and the line says archery only
 * ("DEER: State seasons; archery only."). An older parser missed those words and gave the line the state's primitive
 * weapons and firearms seasons too.
 */
function archeryOnlyLine(record: HuntInput, earlierSource: string): boolean {
  if (record.weapon_type !== 'Archery') return false;
  const line = stateSeasonLine(record);
  return line !== null && /\barchery only\b/i.test(line) && earlierSource.startsWith(line);
}

/**
 * Whether an earlier Archery row came from the same printed line as this record of another weapon, and the line limits
 * only some of its animals to archery ("Sept. 14-Jan. 12. Archery only for deer." under "DEER & SMALL GAME"). An older
 * parser gave Archery to all of them.
 */
function archeryForOthers(record: HuntInput, earlierSource: string): boolean {
  return (
    record.weapon_type !== ARCHERY &&
    /\barchery only for\b/i.test(record.source_text) &&
    earlierSource === record.source_text
  );
}

/** The ids of the weapons a row gets when the booklet prints none, Firearms (`labelSeason`) and Archery. */
interface DefaultWeapons {
  /** "Not Specified". */
  readonly none: number | undefined;
  /** "Small Game Weapons", small game's default. */
  readonly smallGame: number | undefined;
  readonly firearms: number | undefined;
  readonly archery: number | undefined;
}

/**
 * Whether an earlier row's weapon lets a record match it: the same weapon; or the row had none
 * ("Not Specified") and the booklet now names one (an archery-only area's deer hunts); or the record is an
 * archery-only area's Archery hunt and the row had small game's default weapon (an area whose notes make every
 * animal archery only); or the record is an archery-only area's state-season span, which once came out as one row
 * per zone weapon ("State Season" rows with Archery, Primitive Weapons and Firearms); or the row was named after a
 * weapon label (`labelSeason`); or both came from one line that says archery only (`archeryOnlyLine`), or only for
 * other animals (`archeryForOthers`).
 */
function weaponMatches(
  record: HuntInput,
  weaponTypeId: number,
  m: Pick<Match, 'locationName' | 'weaponTypeId' | 'specificationsText' | 'sourceText'>,
  defaults: DefaultWeapons,
): boolean {
  if (m.weaponTypeId === weaponTypeId || m.weaponTypeId === defaults.none) return true;
  if (m.weaponTypeId === defaults.firearms && labelSeason(record, m.locationName)) return true;
  if (archeryOnlyLine(record, m.sourceText)) return true;
  if (m.weaponTypeId === defaults.archery && archeryForOthers(record, m.sourceText)) return true;
  const archeryOnly = record.weapon_type === 'Archery' && record.specifications.includes('Archery Only Area');
  if (archeryOnly && m.weaponTypeId === defaults.smallGame) return true;
  const tags = (text: string): readonly string[] => text.split(SPEC_SEPARATOR);
  return (
    archeryOnly && record.specifications.includes('State Season') && tags(m.specificationsText).includes('State Season')
  );
}

function matchScore(record: HuntInput, m: Match, weaponTypeId: number): readonly number[] {
  const sameWeapon = m.weaponTypeId === weaponTypeId;
  const sameDates = m.startDate === record.start_date && m.endDate === record.end_date;
  const sameDetails =
    m.specificationsText === record.specifications.join(SPEC_SEPARATOR) &&
    m.bagLimitNotes === record.bag_limit_notes &&
    m.sourceText === record.source_text;
  return [
    sameWeapon ? 1 : 0,
    sameDates && sameDetails ? 1 : 0,
    sameDates ? 1 : 0,
    sameDetails ? 1 : 0,
    overlapDays(record, m),
  ];
}

const DAY_MS = 86_400_000;

function overlapDays(record: HuntInput, m: Match): number {
  if (record.start_date === null || record.end_date === null || m.startDate === null || m.endDate === null) return 0;
  const start = Math.max(Date.parse(record.start_date), Date.parse(m.startDate));
  const end = Math.min(Date.parse(record.end_date), Date.parse(m.endDate));
  return Math.max(0, Math.round((end - start) / DAY_MS) + 1);
}

/**
 * Leaves a booklet version on a staff row for staff to decide on, replacing an older one. Nothing
 * waits when it equals the row's values or the booklet version the row was edited from (the
 * booklet says nothing new) or the version staff dismissed (not offered again).
 * Returns true when a version now waits. The row's version doesn't move: its values don't change.
 */
function offerPending(tx: SqliteTx, huntId: number, booklet: HuntChange, importId: number): boolean {
  const row = tx
    .select({ editedFrom: hunts.importedJson, dismissed: hunts.pendingDismissedJson })
    .from(hunts)
    .where(eq(hunts.id, huntId))
    .get();
  const same = (json: string | null | undefined): boolean =>
    json != null && sameValues(HuntChangeSchema.parse(JSON.parse(json)), booklet);
  // The newest booklet version is the one that counts, so an older waiting version goes too.
  if (sameValues(changeOf(mustGet(tx, huntId)), booklet) || same(row?.editedFrom) || same(row?.dismissed)) {
    tx.update(hunts).set({ pendingImportJson: null, pendingImportId: null }).where(eq(hunts.id, huntId)).run();
    return false;
  }
  tx.update(hunts)
    .set({ pendingImportJson: JSON.stringify(booklet), pendingImportId: importId })
    .where(eq(hunts.id, huntId))
    .run();
  return true;
}

/** True when two versions of a hunt store the same values (county order and padding ignored). */
function sameValues(a: HuntChange, b: HuntChange): boolean {
  return JSON.stringify(comparable(a)) === JSON.stringify(comparable(b));
}

function comparable(c: HuntChange): unknown[] {
  return [
    c.location_type,
    c.location_name.trim(),
    [...new Set(c.counties.map((n) => n.trim()).filter(Boolean))].sort(),
    c.animal.trim(),
    c.weapon_type.trim(),
    c.start_date,
    c.end_date,
    c.specifications.join(SPEC_SEPARATOR),
    c.bag_limit_notes,
    c.source_page,
    c.source_text,
    c.publicLandId,
  ];
}

/** The season's staff rows, with the booklet values each was edited from and any waiting version. */
function manualRowsOf(tx: SqliteTx, seasonStartYear: number): ManualRow[] {
  const identity = (json: string | null): HuntIdentity | null =>
    json === null ? null : HuntChangeSchema.parse(JSON.parse(json));
  return tx
    .select({
      id: hunts.id,
      location_type: hunts.locationType,
      location_name: hunts.locationName,
      animal: animals.name,
      weapon_type: weaponTypes.name,
      start_date: hunts.startDate,
      end_date: hunts.endDate,
      source_text: hunts.sourceText,
      importedJson: hunts.importedJson,
      pendingImportJson: hunts.pendingImportJson,
    })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .where(and(eq(hunts.seasonStartYear, seasonStartYear), eq(hunts.origin, 'manual')))
    .all()
    .map(({ id, importedJson, pendingImportJson, ...current }) => ({
      id,
      current,
      booklet: identity(importedJson),
      pending: identity(pendingImportJson),
    }));
}

/** The same identity as the SQL rule: same names (`whole`: see `wholeAreaName`), and overlapping dates or both undated. */
function sameHunt(a: HuntInput, b: HuntIdentity, whole: string | null): boolean {
  if (
    a.location_type !== b.location_type ||
    !(
      earlierNames(a.location_name).includes(b.location_name) ||
      (b.location_name === whole && fromSameLine(a, b.source_text))
    ) ||
    a.animal.trim() !== b.animal.trim() ||
    (a.weapon_type.trim() !== b.weapon_type.trim() &&
      !(b.weapon_type.trim() === FIREARMS && labelSeason(a, b.location_name)) &&
      !archeryOnlyLine(a, b.source_text) &&
      !(b.weapon_type.trim() === ARCHERY && archeryForOthers(a, b.source_text)))
  ) {
    return false;
  }
  if (a.start_date !== null && a.end_date !== null && b.start_date !== null && b.end_date !== null) {
    return a.start_date <= b.end_date && a.end_date >= b.start_date;
  }
  return a.start_date === null && b.start_date === null;
}

function recordFields(record: HuntInput): Omit<HuntChange, 'publicLandId'> {
  return {
    location_type: record.location_type,
    location_name: record.location_name,
    counties: record.counties,
    animal: record.animal,
    weapon_type: record.weapon_type,
    start_date: record.start_date,
    end_date: record.end_date,
    specifications: record.specifications,
    bag_limit_notes: record.bag_limit_notes,
    source_page: record.source_page,
    source_text: record.source_text,
  };
}

/** Overlapping dated rows (inclusive), or undated rows of the same season. */
function sameDates(record: HuntInput, m: Match, seasonStartYear: number): boolean {
  if (record.start_date !== null && record.end_date !== null) {
    return (
      m.startDate !== null && m.endDate !== null && m.startDate <= record.end_date && m.endDate >= record.start_date
    );
  }
  return m.startDate === null && m.seasonStartYear === seasonStartYear;
}

/**
 * For a "State season" record: the season's rows of the same weapon made from the same printed line, and those of any
 * weapon when the line says archery only. An older parser gave a label's line ("PRIMITIVE  State season.") every state
 * season under that one weapon. The ones the area doesn't have share no day with the row that stays, so only the line
 * tells they were the same hunt.
 *
 * It also took the date that limits a season for the hunt's own ("Sundays, Wednesdays during State Season after
 * Nov. 11", or only the wrapped "Nov. 15."), so a row whose whole text ends the printed line matches too.
 */
function samePrintedLine(record: HuntInput, weaponTypeId: number, m: Match, seasonStartYear: number): boolean {
  const line = stateSeasonLine(record);
  if (line === null || m.seasonStartYear !== seasonStartYear) return false;
  if (m.weaponTypeId !== weaponTypeId && !archeryOnlyLine(record, line)) return false;
  const printed = line.slice(0, -STATE_SEASON_MARK.length);
  return m.sourceText.startsWith(line) || (m.sourceText !== '' && printed.endsWith(m.sourceText));
}

/** `seed_files` key holding the link rule version booklet rows were relinked with. */
const LAND_LINK_KEY = 'land-links';

/** `seed_files` key holding a hunt year's seed file hash when it was last loaded. */
const seasonSeedKey = (seasonStartYear: number): string => `hunts-${String(seasonStartYear)}`;

function relinkLandsTx(tx: SqliteTx, changes: readonly HuntLandRelink[]): HuntLandRelinkSummary {
  const landIds = publicLandIds(
    tx,
    changes.flatMap((c) => (c.publicLandKey === null ? [] : [c.publicLandKey])),
  );
  const touched = new Set<number>();
  const seasonsChanged = new Set<number>();
  let rows = 0;
  for (const change of changes) {
    const target = change.publicLandKey === null ? null : (landIds.get(change.publicLandKey) ?? null);
    const where = and(
      eq(hunts.origin, 'import'),
      eq(hunts.seasonStartYear, change.seasonStartYear),
      eq(hunts.locationType, change.locationType),
      eq(hunts.locationName, change.locationName),
      target === null ? isNotNull(hunts.publicLandId) : or(isNull(hunts.publicLandId), ne(hunts.publicLandId, target)),
    );
    const before = tx.selectDistinct({ id: hunts.publicLandId }).from(hunts).where(where).all();
    const moved = tx.update(hunts).set({ publicLandId: target }).where(where).returning({ id: hunts.id }).all();
    if (moved.length === 0) continue;
    rows += moved.length;
    // The hunts take over the land's counties, as an import gives them.
    const countyIds = [...lookupIds(tx, counties, change.counties).values()];
    for (const part of chunks(moved, IN_CHUNK)) {
      const ids = part.map((h) => h.id);
      tx.delete(huntCounties).where(inArray(huntCounties.huntId, ids)).run();
      for (const countyId of countyIds) {
        tx.insert(huntCounties)
          .values(ids.map((huntId) => ({ huntId, countyId })))
          .run();
      }
    }
    seasonsChanged.add(change.seasonStartYear);
    for (const b of before) if (b.id !== null) touched.add(b.id);
    if (target !== null) touched.add(target);
  }
  const lands = [...touched].sort((a, b) => a - b);
  refreshLandAnimals(tx, lands);
  return { rows, landIds: lands, seasons: [...seasonsChanged].sort((a, b) => a - b) };
}

/** Works out these lands' animal lists again from the hunts linked to them. */
function refreshLandAnimals(tx: SqliteTx, landIds: readonly number[]): void {
  for (const part of chunks(landIds, IN_CHUNK)) {
    tx.delete(publicLandAnimals).where(inArray(publicLandAnimals.publicLandId, part)).run();
    const pairs = tx
      .selectDistinct({ publicLandId: hunts.publicLandId, animalId: hunts.animalId })
      .from(hunts)
      .where(inArray(hunts.publicLandId, part))
      .all()
      .flatMap((p) => (p.publicLandId === null ? [] : [{ publicLandId: p.publicLandId, animalId: p.animalId }]));
    if (pairs.length > 0) tx.insert(publicLandAnimals).values(pairs).onConflictDoNothing().run();
  }
}

function publicLandIds(tx: SqliteTx, keys: readonly string[]): Map<string, number> {
  const ids = new Map<string, number>();
  for (const part of chunks([...new Set(keys)], IN_CHUNK)) {
    const rows = tx
      .select({ id: publicLands.id, key: publicLands.nameKey })
      .from(publicLands)
      .where(inArray(publicLands.nameKey, part))
      .all();
    for (const row of rows) ids.set(row.key, row.id);
  }
  return ids;
}
