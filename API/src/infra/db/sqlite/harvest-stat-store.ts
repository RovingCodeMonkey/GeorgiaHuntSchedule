import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type {
  HarvestCandidateHunt,
  HarvestStat,
  HarvestStatFilter,
  HarvestStatForHistory,
  HarvestStatForMatch,
  HarvestStatInput,
  HarvestStatLink,
  HistoryCandidateHunt,
  HuntHarvestHistory,
} from '../../../domain/harvest.js';
import type { SpecificationTag } from '../../../domain/hunt.js';
import type { AuditActor, HarvestStatStore } from '../../../domain/stores.js';
import { STATEWIDE_LOCATION_TYPES } from '../../../domain/vocabulary.js';
import { recordAuditTx } from './audit-store.js';
import type { SqliteDb } from './client.js';
import { chunks, IN_CHUNK, idOf, lookupIds, settle, toLocationType, type SqliteTx } from './lookups.js';
import { animals, harvestStatHunts, harvestStats, huntHarvestHistory, publicLands, weaponTypes } from './schema.js';

export class SqliteHarvestStatStore implements HarvestStatStore {
  constructor(private readonly db: SqliteDb) {}

  candidateHunts(seasonStartYear: number): Promise<HarvestCandidateHunt[]> {
    return settle(() =>
      candidateHuntsOf(this.db, seasonStartYear).map(({ seasonStartYear: _season, ...hunt }) => hunt),
    );
  }

  historyCandidates(): Promise<HistoryCandidateHunt[]> {
    return settle(() => candidateHuntsOf(this.db, null));
  }

  replaceSeason(
    seasonStartYear: number,
    stats: readonly HarvestStatInput[],
    fetchedAt: string,
    actor: AuditActor,
    auditSummary: unknown,
  ): Promise<HarvestStatForMatch[]> {
    return settle(() =>
      this.db.transaction((tx) => {
        const removed = tx.delete(harvestStats).where(eq(harvestStats.seasonStartYear, seasonStartYear)).run().changes;
        const animalIds = lookupIds(
          tx,
          animals,
          stats.map((s) => s.animal),
        );
        const weaponIds = lookupIds(
          tx,
          weaponTypes,
          stats.map((s) => s.weaponType),
        );
        for (const part of chunks(stats, IN_CHUNK / 20)) {
          if (part.length === 0) continue;
          tx.insert(harvestStats)
            .values(
              part.map((s) => ({
                seasonStartYear,
                publicLandId: s.publicLandId,
                locationName: s.locationName,
                animalId: idOf(animalIds, s.animal),
                weaponTypeId: idOf(weaponIds, s.weaponType),
                startDate: s.startDate,
                endDate: s.endDate,
                hunterNumber: s.hunterNumber,
                harvestedMale: s.harvestedMale,
                harvestedFemale: s.harvestedFemale,
                harvestedTotal: s.harvestedTotal,
                sourceObjectId: s.sourceObjectId,
                sourceWma: s.sourceWma,
                sourceHunt: s.sourceHunt,
                tagsJson: JSON.stringify(s.tags),
                fetchedAt,
              })),
            )
            .run();
        }
        recordAuditTx(tx, {
          actor,
          action: 'harvest.import',
          entity: 'harvest',
          entityId: String(seasonStartYear),
          before: { stats: removed },
          after: auditSummary,
        });
        return statsForMatchTx(tx, seasonStartYear);
      }),
    );
  }

  statsForMatch(seasonStartYear: number): Promise<HarvestStatForMatch[]> {
    return settle(() => statsForMatchTx(this.db, seasonStartYear));
  }

  replaceLinks(seasonStartYear: number, links: readonly HarvestStatLink[]): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        tx.run(sql`DELETE FROM harvest_stat_hunts WHERE harvest_stat_id IN
          (SELECT id FROM harvest_stats WHERE season_start_year = ${seasonStartYear})`);
        for (const part of chunks(links, IN_CHUNK)) {
          if (part.length === 0) continue;
          tx.insert(harvestStatHunts)
            .values([...part])
            .onConflictDoNothing()
            .run();
        }
      });
    });
  }

  list(filter: HarvestStatFilter = {}): Promise<HarvestStat[]> {
    return settle(() => {
      const conditions: SQL[] = [];
      if (filter.seasonStartYears?.length)
        conditions.push(inArray(harvestStats.seasonStartYear, [...filter.seasonStartYears]));
      if (filter.publicLandIds?.length) conditions.push(inArray(harvestStats.publicLandId, [...filter.publicLandIds]));
      if (filter.animals?.length) conditions.push(inArray(animals.name, [...filter.animals]));
      if (filter.huntIds?.length) {
        conditions.push(
          inArray(
            harvestStats.id,
            this.db
              .select({ id: harvestStatHunts.harvestStatId })
              .from(harvestStatHunts)
              .where(inArray(harvestStatHunts.huntId, [...filter.huntIds])),
          ),
        );
      }
      const rows = this.db
        .select({
          id: harvestStats.id,
          seasonStartYear: harvestStats.seasonStartYear,
          publicLandId: harvestStats.publicLandId,
          publicLandName: publicLands.name,
          locationType: publicLands.locationType,
          locationName: harvestStats.locationName,
          animal: animals.name,
          weaponType: weaponTypes.name,
          startDate: harvestStats.startDate,
          endDate: harvestStats.endDate,
          hunterNumber: harvestStats.hunterNumber,
          harvestedMale: harvestStats.harvestedMale,
          harvestedFemale: harvestStats.harvestedFemale,
          harvestedTotal: harvestStats.harvestedTotal,
          sourceObjectId: harvestStats.sourceObjectId,
          sourceWma: harvestStats.sourceWma,
          sourceHunt: harvestStats.sourceHunt,
          tagsJson: harvestStats.tagsJson,
          fetchedAt: harvestStats.fetchedAt,
        })
        .from(harvestStats)
        .innerJoin(animals, eq(animals.id, harvestStats.animalId))
        .innerJoin(weaponTypes, eq(weaponTypes.id, harvestStats.weaponTypeId))
        .leftJoin(publicLands, eq(publicLands.id, harvestStats.publicLandId))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(
          asc(harvestStats.seasonStartYear),
          sql`coalesce(${publicLands.name}, ${harvestStats.locationName})`,
          asc(animals.name),
          asc(weaponTypes.name),
          sql`${harvestStats.startDate} IS NULL`,
          asc(harvestStats.startDate),
          asc(harvestStats.id),
        )
        .all();

      const huntIds = new Map<number, number[]>();
      for (const part of chunks(
        rows.map((r) => r.id),
        IN_CHUNK,
      )) {
        for (const link of this.db
          .select()
          .from(harvestStatHunts)
          .where(inArray(harvestStatHunts.harvestStatId, part))
          .orderBy(asc(harvestStatHunts.huntId))
          .all()) {
          const list = huntIds.get(link.harvestStatId) ?? [];
          list.push(link.huntId);
          huntIds.set(link.harvestStatId, list);
        }
      }
      return rows.map(({ tagsJson, ...r }) => ({
        ...r,
        locationType: toLocationType(r.locationType),
        tags: parseTags(tagsJson),
        huntIds: huntIds.get(r.id) ?? [],
      }));
    });
  }

  seasons(): Promise<number[]> {
    return settle(() =>
      this.db
        .selectDistinct({ year: harvestStats.seasonStartYear })
        .from(harvestStats)
        .orderBy(asc(harvestStats.seasonStartYear))
        .all()
        .map((r) => r.year),
    );
  }

  allStatsForMatch(): Promise<HarvestStatForHistory[]> {
    return settle(() => statsForMatchTx(this.db, null));
  }

  replaceHistory(rows: readonly HuntHarvestHistory[], computedAt: string): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        tx.delete(huntHarvestHistory).run();
        for (const part of chunks(rows, IN_CHUNK / 10)) {
          if (part.length === 0) continue;
          tx.insert(huntHarvestHistory)
            .values(
              part.map(({ buck, ...r }) => ({
                ...r,
                buckLastSeason: buck?.lastSeason ?? null,
                buckLastHunters: buck?.lastHunters ?? null,
                buckLastHarvest: buck?.lastHarvest ?? null,
                buckAvgSuccess: buck?.avgSuccess ?? null,
                buckAvgSeasons: buck?.avgSeasons ?? null,
                buckTypicalSuccess: buck?.typicalSuccess ?? null,
                computedAt,
              })),
            )
            .run();
        }
      });
    });
  }
}

/** Deer and bear hunts outside statewide and zone rules, of one season or (null) all. */
function candidateHuntsOf(db: SqliteDb, seasonStartYear: number | null): HistoryCandidateHunt[] {
  const statewide = sql.join(
    STATEWIDE_LOCATION_TYPES.map((t) => sql`${t}`),
    sql`, `,
  );
  const season = seasonStartYear === null ? sql`` : sql`AND h.season_start_year = ${seasonStartYear}`;
  const rows = db.all<{
    id: number;
    seasonStartYear: number;
    publicLandId: number | null;
    animal: string;
    weaponType: string;
    startDate: string | null;
    endDate: string | null;
    locationName: string;
    tags: string | null;
  }>(sql`
    SELECT h.id, h.season_start_year AS seasonStartYear, h.public_land_id AS publicLandId,
           a.name AS animal, w.name AS weaponType,
           h.start_date AS startDate, h.end_date AS endDate, h.location_name AS locationName,
           (SELECT group_concat(s.name, char(31)) FROM hunt_specifications hs
              JOIN specifications s ON s.id = hs.specification_id WHERE hs.hunt_id = h.id) AS tags
    FROM hunts h
    JOIN animals a ON a.id = h.animal_id
    JOIN weapon_types w ON w.id = h.weapon_type_id
    WHERE a.name IN ('Deer', 'Bear')
      AND h.location_type NOT IN (${statewide})
      ${season}
    ORDER BY h.id`);
  return rows.map((r) => ({ ...r, tags: r.tags === null ? [] : r.tags.split('\u001f') }));
}

/** Statistics of one season or (null) all, with what matching needs. */
function statsForMatchTx(tx: SqliteDb | SqliteTx, seasonStartYear: number | null): HarvestStatForHistory[] {
  return tx
    .select({
      id: harvestStats.id,
      seasonStartYear: harvestStats.seasonStartYear,
      publicLandId: harvestStats.publicLandId,
      locationName: harvestStats.locationName,
      animal: animals.name,
      weaponType: weaponTypes.name,
      startDate: harvestStats.startDate,
      endDate: harvestStats.endDate,
      hunterNumber: harvestStats.hunterNumber,
      harvestedMale: harvestStats.harvestedMale,
      harvestedFemale: harvestStats.harvestedFemale,
      harvestedTotal: harvestStats.harvestedTotal,
      sourceObjectId: harvestStats.sourceObjectId,
      sourceWma: harvestStats.sourceWma,
      tagsJson: harvestStats.tagsJson,
    })
    .from(harvestStats)
    .innerJoin(animals, eq(animals.id, harvestStats.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, harvestStats.weaponTypeId))
    .where(seasonStartYear === null ? undefined : eq(harvestStats.seasonStartYear, seasonStartYear))
    .orderBy(asc(harvestStats.id))
    .all()
    .map(({ tagsJson, ...r }) => ({ ...r, tags: parseTags(tagsJson) }));
}

function parseTags(json: string): SpecificationTag[] {
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? value.filter((t): t is SpecificationTag => typeof t === 'string') : [];
  } catch {
    return [];
  }
}
