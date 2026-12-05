import { and, asc, eq, inArray } from 'drizzle-orm';
import { countyKey } from '../../../domain/county-graph.js';
import { BearHarvestSeedSchema, type BearHarvestSeed } from '../../../domain/county-harvest.js';
import type { AreaHarvestStore, LandSeasonHarvest, PlaceSeasonHarvest } from '../../../domain/stores.js';
import type { SqliteDb } from './client.js';
import { countyIdsFor, settle } from './lookups.js';
import { counties, countyHarvest, harvestSources, landHarvest, regionHarvest } from './schema.js';

const BEAR = 'Bear';

export class SqliteAreaHarvestStore implements AreaHarvestStore {
  constructor(private readonly db: SqliteDb) {}

  replaceBear(seed: BearHarvestSeed, lands: ReadonlyMap<string, number>): Promise<void> {
    return settle(() => {
      const valid = BearHarvestSeedSchema.parse(seed);
      this.db.transaction((tx) => {
        tx.delete(harvestSources).where(eq(harvestSources.key, valid.source.key)).run(); // its rows cascade
        const source = tx
          .insert(harvestSources)
          .values({
            key: valid.source.key,
            name: valid.source.name,
            url: valid.source.url,
            sourceJson: JSON.stringify(valid),
            importedAt: new Date().toISOString(),
          })
          .returning({ id: harvestSources.id })
          .get();

        const full = valid.seasons.filter((s) => s.county_table === 'all');
        const ids = countyIdsFor(
          tx,
          full.flatMap((s) => s.counties.map((c) => c.county)),
        );
        const countyRows = full.flatMap((s) =>
          s.counties.flatMap((c) => {
            const countyId = ids.get(countyKey(c.county));
            return countyId === undefined
              ? []
              : [
                  {
                    sourceId: source.id,
                    countyId,
                    seasonStartYear: s.season,
                    animal: BEAR,
                    harvested: c.female + c.male,
                    female: c.female,
                    male: c.male,
                  },
                ];
          }),
        );
        for (const chunk of chunks(countyRows)) tx.insert(countyHarvest).values(chunk).run();

        // Several DNR names on one land in one season (a WMA and its tract) are added up.
        const byLand = new Map<string, { landId: number; season: number; harvested: number; names: string[] }>();
        for (const s of valid.seasons) {
          for (const w of s.wmas) {
            const landId = lands.get(w.wma);
            if (landId === undefined) continue;
            const key = `${String(landId)}|${String(s.season)}`;
            const row = byLand.get(key) ?? { landId, season: s.season, harvested: 0, names: [] };
            row.harvested += w.female + w.male;
            row.names.push(w.wma);
            byLand.set(key, row);
          }
        }
        const landRows = [...byLand.values()].map((r) => ({
          sourceId: source.id,
          publicLandId: r.landId,
          seasonStartYear: r.season,
          animal: BEAR,
          harvested: r.harvested,
          sourceName: [...r.names].sort().join('; '),
        }));
        for (const chunk of chunks(landRows)) tx.insert(landHarvest).values(chunk).run();

        const regionRows = valid.zones.flatMap((z) =>
          (['north', 'central', 'south'] as const).map((region) => ({
            sourceId: source.id,
            region,
            seasonStartYear: z.season,
            animal: BEAR,
            harvested: z[region],
          })),
        );
        if (regionRows.length > 0) tx.insert(regionHarvest).values(regionRows).run();
      });
    });
  }

  storedSeed(key: string): Promise<string | null> {
    return settle(
      () =>
        this.db
          .select({ json: harvestSources.sourceJson })
          .from(harvestSources)
          .where(eq(harvestSources.key, key))
          .get()?.json ?? null,
    );
  }

  countySeasons(animal: string): Promise<PlaceSeasonHarvest[]> {
    return settle(() =>
      this.db
        .select({ place: counties.name, season: countyHarvest.seasonStartYear, harvested: countyHarvest.harvested })
        .from(countyHarvest)
        .innerJoin(counties, eq(counties.id, countyHarvest.countyId))
        .where(eq(countyHarvest.animal, animal))
        .orderBy(asc(counties.name), asc(countyHarvest.seasonStartYear))
        .all(),
    );
  }

  landSeasons(animal: string, landIds?: readonly number[]): Promise<LandSeasonHarvest[]> {
    return settle(() => {
      if (landIds?.length === 0) return [];
      return this.db
        .select({
          publicLandId: landHarvest.publicLandId,
          season: landHarvest.seasonStartYear,
          harvested: landHarvest.harvested,
          sourceName: landHarvest.sourceName,
        })
        .from(landHarvest)
        .where(
          and(
            eq(landHarvest.animal, animal),
            landIds ? inArray(landHarvest.publicLandId, [...new Set(landIds)]) : undefined,
          ),
        )
        .orderBy(asc(landHarvest.publicLandId), asc(landHarvest.seasonStartYear))
        .all()
        .map(({ sourceName, ...r }) => ({ ...r, sourceNames: sourceName.split('; ') }));
    });
  }

  regionSeasons(animal: string): Promise<PlaceSeasonHarvest[]> {
    return settle(() =>
      this.db
        .select({
          place: regionHarvest.region,
          season: regionHarvest.seasonStartYear,
          harvested: regionHarvest.harvested,
        })
        .from(regionHarvest)
        .where(eq(regionHarvest.animal, animal))
        .orderBy(asc(regionHarvest.region), asc(regionHarvest.seasonStartYear))
        .all(),
    );
  }
}

/** SQLite allows a limited number of bound values per statement. */
function chunks<T>(rows: readonly T[], size = 100): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}
