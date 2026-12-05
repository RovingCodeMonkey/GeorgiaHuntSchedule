import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import { countyKey } from '../../../domain/county-graph.js';
import {
  areaBearHarvest,
  areaTurkeyHarvest,
  BEAR_REGIONS,
  BEAR_SOURCE_KEY,
  BEAR_ZONE_LAYER,
  BearHarvestSeedSchema,
  countyBearFigure,
  countyHarvestFigure,
  countyTurkeyFigure,
  isPhysioRegion,
  TURKEY_SOURCE_KEY,
  type AreaBearHarvest,
  type AreaTurkeyHarvest,
  type BearHarvestSeed,
  type CountyHarvestAnimal,
  type CountyHarvestFigure,
  type BearRegion,
  type SeasonHarvest,
  type TurkeySpring,
  TurkeySpringSchema,
  turkeyWmaName,
} from '../../../domain/county-harvest.js';
import type { AreaHarvestStore, LandSeasonHarvest, PlaceSeasonHarvest } from '../../../domain/stores.js';
import type { SqliteDb } from './client.js';
import { countyIdsFor, settle, type SqliteTx } from './lookups.js';
import {
  counties,
  countyAreas,
  countyHarvest,
  countyRegions,
  harvestSources,
  landHarvest,
  publicLandCounties,
  regionHarvest,
  turkeyBroods,
  zoneMapCounties,
  zoneMaps,
  zoneMapZones,
} from './schema.js';

const BEAR = 'Bear';
const TURKEY = 'Turkey';
/** `county_regions.kind` of DNR's physiographic regions. */
const PHYSIO = 'physio';

type Queryable = SqliteDb | SqliteTx;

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

  fillCountyAreas(areas: ReadonlyMap<string, number>): Promise<number> {
    return settle(() =>
      this.db.transaction((tx) => {
        const missing = tx
          .select({ id: counties.id, name: counties.name })
          .from(counties)
          .leftJoin(countyAreas, eq(countyAreas.countyId, counties.id))
          .where(isNull(countyAreas.countyId))
          .all()
          .flatMap((c) => {
            const area = areas.get(countyKey(c.name));
            return area === undefined ? [] : [{ countyId: c.id, areaSqMi: area }];
          });
        for (const chunk of chunks(missing)) tx.insert(countyAreas).values(chunk).run();
        return missing.length;
      }),
    );
  }

  countyAreas(): Promise<Map<string, number>> {
    return settle(
      () =>
        new Map(
          this.db
            .select({ name: counties.name, area: countyAreas.areaSqMi })
            .from(countyAreas)
            .innerJoin(counties, eq(counties.id, countyAreas.countyId))
            .all()
            .map((r) => [r.name, r.area]),
        ),
    );
  }

  countyFigures(animal: CountyHarvestAnimal): Promise<CountyHarvestFigure[]> {
    return settle(() => {
      const source = this.db
        .select({ id: harvestSources.id })
        .from(harvestSources)
        .where(eq(harvestSources.key, animal === 'Bear' ? BEAR_SOURCE_KEY : TURKEY_SOURCE_KEY))
        .get();
      if (!source) return [];
      const rows = countyRowsIn(this.db, source.id, animal === 'Bear' ? BEAR : TURKEY);
      const areas = countyAreasById(this.db);
      const names = new Map(
        this.db
          .select({ id: counties.id, name: counties.name })
          .from(counties)
          .all()
          .map((c) => [c.id, c.name]),
      );
      return [...rows].flatMap(([countyId, seasons]) => {
        const name = names.get(countyId);
        const figure = name ? countyHarvestFigure(animal, name, seasons, areas.get(countyId)) : null;
        return figure ? [figure] : [];
      });
    });
  }

  bearAreas(landIds: readonly number[]): Promise<Map<number, AreaBearHarvest>> {
    return settle(() => bearAreasIn(this.db, landIds));
  }

  turkeyAreas(landIds: readonly number[]): Promise<Map<number, AreaTurkeyHarvest>> {
    return settle(() => turkeyAreasIn(this.db, landIds));
  }

  replaceTurkeySpring(spring: TurkeySpring, lands: ReadonlyMap<string, number>): Promise<void> {
    return settle(() => {
      const valid = TurkeySpringSchema.parse(spring);
      this.db.transaction((tx) => {
        // One source row for every spring: its rows are replaced spring by spring.
        const now = new Date().toISOString();
        const existing = tx
          .select({ id: harvestSources.id })
          .from(harvestSources)
          .where(eq(harvestSources.key, valid.source.key))
          .get();
        const sourceId =
          existing?.id ??
          tx
            .insert(harvestSources)
            .values({
              key: valid.source.key,
              name: valid.source.name,
              url: valid.source.url,
              sourceJson: '{}',
              importedAt: now,
            })
            .returning({ id: harvestSources.id })
            .get().id;
        if (existing) {
          tx.update(harvestSources)
            .set({ name: valid.source.name, url: valid.source.url, importedAt: now })
            .where(eq(harvestSources.id, sourceId))
            .run();
        }
        const season = valid.season;
        tx.delete(countyHarvest)
          .where(
            and(
              eq(countyHarvest.sourceId, sourceId),
              eq(countyHarvest.seasonStartYear, season),
              eq(countyHarvest.animal, TURKEY),
            ),
          )
          .run();
        tx.delete(landHarvest)
          .where(
            and(
              eq(landHarvest.sourceId, sourceId),
              eq(landHarvest.seasonStartYear, season),
              eq(landHarvest.animal, TURKEY),
            ),
          )
          .run();
        tx.delete(turkeyBroods)
          .where(and(eq(turkeyBroods.sourceId, sourceId), eq(turkeyBroods.surveyYear, valid.spring)))
          .run();

        const ids = countyIdsFor(
          tx,
          valid.counties.map((c) => c.county),
        );
        const countyRows = valid.counties.flatMap((c) => {
          const countyId = ids.get(countyKey(c.county));
          return countyId === undefined
            ? []
            : [
                {
                  sourceId,
                  countyId,
                  seasonStartYear: season,
                  animal: TURKEY,
                  harvested: c.gobblers,
                  male: c.gobblers,
                },
              ];
        });
        for (const chunk of chunks(countyRows)) tx.insert(countyHarvest).values(chunk).run();

        const regions = valid.counties.flatMap((c) => {
          const countyId = ids.get(countyKey(c.county));
          return countyId === undefined || c.physio_region === null
            ? []
            : [{ countyId, kind: PHYSIO, region: c.physio_region }];
        });
        if (regions.length > 0) {
          tx.delete(countyRegions).where(eq(countyRegions.kind, PHYSIO)).run();
          for (const chunk of chunks(regions)) tx.insert(countyRegions).values(chunk).run();
        }

        const byLand = new Map<number, { harvested: number; area: number | null; names: string[] }>();
        for (const w of valid.wmas) {
          const name = turkeyWmaName(w);
          const landId = lands.get(name);
          if (landId === undefined) continue;
          const row = byLand.get(landId) ?? { harvested: 0, area: null, names: [] };
          row.harvested += w.gobblers;
          if (w.area_sq_mi !== null) row.area = (row.area ?? 0) + w.area_sq_mi;
          row.names.push(name);
          byLand.set(landId, row);
        }
        const landRows = [...byLand].map(([publicLandId, r]) => ({
          sourceId,
          publicLandId,
          seasonStartYear: season,
          animal: TURKEY,
          harvested: r.harvested,
          areaSqMi: r.area,
          sourceName: [...r.names].sort().join('; '),
        }));
        for (const chunk of chunks(landRows)) tx.insert(landHarvest).values(chunk).run();

        const broods = valid.brood.map((b) => ({
          sourceId,
          region: b.region,
          surveyYear: valid.spring,
          hens: b.hens,
          poults: b.poults,
        }));
        if (broods.length > 0) tx.insert(turkeyBroods).values(broods).run();
      });
    });
  }

  turkeySeasons(): Promise<number[]> {
    return settle(() =>
      this.db
        .selectDistinct({ season: countyHarvest.seasonStartYear })
        .from(countyHarvest)
        .where(eq(countyHarvest.animal, TURKEY))
        .orderBy(asc(countyHarvest.seasonStartYear))
        .all()
        .map((r) => r.season),
    );
  }

  landTurkeySeasons(landIds?: readonly number[]): Promise<(LandSeasonHarvest & { areaSqMi: number | null })[]> {
    return settle(() => {
      if (landIds?.length === 0) return [];
      return this.db
        .select({
          publicLandId: landHarvest.publicLandId,
          season: landHarvest.seasonStartYear,
          harvested: landHarvest.harvested,
          sourceName: landHarvest.sourceName,
          areaSqMi: landHarvest.areaSqMi,
        })
        .from(landHarvest)
        .where(
          and(
            eq(landHarvest.animal, TURKEY),
            landIds ? inArray(landHarvest.publicLandId, [...new Set(landIds)]) : undefined,
          ),
        )
        .orderBy(asc(landHarvest.publicLandId), asc(landHarvest.seasonStartYear))
        .all()
        .map(({ sourceName, ...r }) => ({ ...r, sourceNames: sourceName.split('; ') }));
    });
  }

  broodSurveys(): Promise<{ region: string; surveyYear: number; hens: number; poults: number }[]> {
    return settle(() =>
      this.db
        .select({
          region: turkeyBroods.region,
          surveyYear: turkeyBroods.surveyYear,
          hens: turkeyBroods.hens,
          poults: turkeyBroods.poults,
        })
        .from(turkeyBroods)
        .orderBy(asc(turkeyBroods.surveyYear), asc(turkeyBroods.region))
        .all(),
    );
  }

  countyRegions(kind: string): Promise<Map<string, string>> {
    return settle(
      () =>
        new Map(
          this.db
            .select({ name: counties.name, region: countyRegions.region })
            .from(countyRegions)
            .innerJoin(counties, eq(counties.id, countyRegions.countyId))
            .where(eq(countyRegions.kind, kind))
            .all()
            .map((r) => [r.name, r.region]),
        ),
    );
  }

  source(key: string): Promise<{ name: string; url: string } | null> {
    return settle(
      () =>
        this.db
          .select({ name: harvestSources.name, url: harvestSources.url })
          .from(harvestSources)
          .where(eq(harvestSources.key, key))
          .get() ?? null,
    );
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

/**
 * Bear harvest around lands (every land with something to show when `landIds` is absent: the
 * search's sort). Reads the bear source's county seasons, county areas, the lands' counties and
 * WMA rows, and, when a land has a county without figures, the latest bear zone map and zone totals.
 */
export function bearAreasIn(db: Queryable, landIds?: readonly number[]): Map<number, AreaBearHarvest> {
  const out = new Map<number, AreaBearHarvest>();
  if (landIds?.length === 0) return out;
  const source = db
    .select({ id: harvestSources.id })
    .from(harvestSources)
    .where(eq(harvestSources.key, BEAR_SOURCE_KEY))
    .get();
  if (!source) return out;
  const ids = landIds ? [...new Set(landIds)] : undefined;

  // County id → its seasons (none: outside DNR's county table).
  const rows = countyRowsIn(db, source.id, BEAR);

  const areas = countyAreasById(db);
  const landCounties = landCountiesIn(db, ids);
  const landRows = landRowsIn(db, source.id, BEAR, ids);

  // Zones are read only when some land has a county DNR doesn't report by county.
  let zoneOf: Map<number, BearRegion> | null = null;
  let regionRows: Map<BearRegion, SeasonHarvest[]> | null = null;
  const zones = (): { zoneOf: Map<number, BearRegion>; regionRows: Map<BearRegion, SeasonHarvest[]> } => {
    if (!zoneOf || !regionRows) {
      zoneOf = bearZoneCounties(db);
      regionRows = new Map();
      for (const r of db
        .select({
          region: regionHarvest.region,
          season: regionHarvest.seasonStartYear,
          harvested: regionHarvest.harvested,
        })
        .from(regionHarvest)
        .where(and(eq(regionHarvest.sourceId, source.id), eq(regionHarvest.animal, BEAR)))
        .all()) {
        const region = BEAR_REGIONS.find((b) => b === r.region);
        if (region)
          regionRows.set(region, [...(regionRows.get(region) ?? []), { season: r.season, harvested: r.harvested }]);
      }
    }
    return { zoneOf, regionRows };
  };

  for (const landId of ids ?? [...new Set([...landCounties.keys(), ...landRows.keys()])]) {
    const countyList = landCounties.get(landId) ?? [];
    const areaCounties = countyList.map((c) => {
      const seasons = rows.get(c.countyId);
      return { county: c.name, figure: seasons ? countyBearFigure(c.name, seasons, areas.get(c.countyId)) : null };
    });
    const unreported = countyList.find((c) => !rows.has(c.countyId));
    let zone: { region: BearRegion; rows: SeasonHarvest[] } | null = null;
    if (unreported) {
      const z = zones();
      const region = z.zoneOf.get(unreported.countyId);
      if (region) zone = { region, rows: z.regionRows.get(region) ?? [] };
    }
    const own = landRows.get(landId);
    const area = areaBearHarvest({
      counties: areaCounties,
      landRows: own?.rows ?? [],
      sourceNames: [...(own?.names ?? [])].sort(),
      zone,
    });
    if (area) out.set(landId, area);
  }
  return out;
}

/**
 * Turkey harvest around lands (every land with something to show when `landIds` is absent: the
 * search's sort): its counties' Game Check figures, its own WMA rows, and the brood surveys of its
 * counties' physiographic regions.
 */
export function turkeyAreasIn(db: Queryable, landIds?: readonly number[]): Map<number, AreaTurkeyHarvest> {
  const out = new Map<number, AreaTurkeyHarvest>();
  if (landIds?.length === 0) return out;
  const source = db
    .select({ id: harvestSources.id })
    .from(harvestSources)
    .where(eq(harvestSources.key, TURKEY_SOURCE_KEY))
    .get();
  if (!source) return out;
  const ids = landIds ? [...new Set(landIds)] : undefined;

  const rows = countyRowsIn(db, source.id, TURKEY);
  const areas = countyAreasById(db);
  const regions = new Map(
    db
      .select({ countyId: countyRegions.countyId, region: countyRegions.region })
      .from(countyRegions)
      .where(eq(countyRegions.kind, PHYSIO))
      .all()
      .flatMap((r) => (isPhysioRegion(r.region) ? [[r.countyId, r.region] as const] : [])),
  );
  const surveys = db
    .select({
      region: turkeyBroods.region,
      surveyYear: turkeyBroods.surveyYear,
      hens: turkeyBroods.hens,
      poults: turkeyBroods.poults,
    })
    .from(turkeyBroods)
    .where(eq(turkeyBroods.sourceId, source.id))
    .all();
  const landCounties = landCountiesIn(db, ids);
  const landRows = landRowsIn(db, source.id, TURKEY, ids);

  for (const landId of ids ?? [...new Set([...landCounties.keys(), ...landRows.keys()])]) {
    const own = landRows.get(landId);
    const area = areaTurkeyHarvest({
      counties: (landCounties.get(landId) ?? []).map((c) => {
        const seasons = rows.get(c.countyId);
        return {
          county: c.name,
          region: regions.get(c.countyId) ?? null,
          figure: seasons ? countyTurkeyFigure(c.name, seasons, areas.get(c.countyId)) : null,
        };
      }),
      landRows: own?.rows ?? [],
      sourceNames: [...(own?.names ?? [])].sort(),
      surveys,
    });
    if (area) out.set(landId, area);
  }
  return out;
}

/** County id → one source's seasons for an animal. */
function countyRowsIn(db: Queryable, sourceId: number, animal: string): Map<number, SeasonHarvest[]> {
  const rows = new Map<number, SeasonHarvest[]>();
  for (const r of db
    .select({
      countyId: countyHarvest.countyId,
      season: countyHarvest.seasonStartYear,
      harvested: countyHarvest.harvested,
    })
    .from(countyHarvest)
    .where(and(eq(countyHarvest.sourceId, sourceId), eq(countyHarvest.animal, animal)))
    .all()) {
    rows.set(r.countyId, [...(rows.get(r.countyId) ?? []), { season: r.season, harvested: r.harvested }]);
  }
  return rows;
}

/** County id → its area in square miles. */
function countyAreasById(db: Queryable): Map<number, number> {
  return new Map(
    db
      .select({ countyId: countyAreas.countyId, area: countyAreas.areaSqMi })
      .from(countyAreas)
      .all()
      .map((r) => [r.countyId, r.area]),
  );
}

/** Land id → its counties (every land when `ids` is absent). */
function landCountiesIn(
  db: Queryable,
  ids: readonly number[] | undefined,
): Map<number, { countyId: number; name: string }[]> {
  const out = new Map<number, { countyId: number; name: string }[]>();
  for (const part of ids ? chunks(ids, 500) : [undefined]) {
    for (const r of db
      .select({ landId: publicLandCounties.publicLandId, countyId: counties.id, name: counties.name })
      .from(publicLandCounties)
      .innerJoin(counties, eq(counties.id, publicLandCounties.countyId))
      .where(part ? inArray(publicLandCounties.publicLandId, part) : undefined)
      .all()) {
      out.set(r.landId, [...(out.get(r.landId) ?? []), { countyId: r.countyId, name: r.name }]);
    }
  }
  return out;
}

/** Land id → one source's rows for an animal (with DNR's area, when it gives one) and DNR's names. */
function landRowsIn(
  db: Queryable,
  sourceId: number,
  animal: string,
  ids: readonly number[] | undefined,
): Map<number, { rows: (SeasonHarvest & { areaSqMi: number | null })[]; names: Set<string> }> {
  const out = new Map<number, { rows: (SeasonHarvest & { areaSqMi: number | null })[]; names: Set<string> }>();
  for (const part of ids ? chunks(ids, 500) : [undefined]) {
    for (const r of db
      .select({
        landId: landHarvest.publicLandId,
        season: landHarvest.seasonStartYear,
        harvested: landHarvest.harvested,
        areaSqMi: landHarvest.areaSqMi,
        sourceName: landHarvest.sourceName,
      })
      .from(landHarvest)
      .where(
        and(
          eq(landHarvest.sourceId, sourceId),
          eq(landHarvest.animal, animal),
          part ? inArray(landHarvest.publicLandId, part) : undefined,
        ),
      )
      .all()) {
      const entry = out.get(r.landId) ?? { rows: [], names: new Set<string>() };
      entry.rows.push({ season: r.season, harvested: r.harvested, areaSqMi: r.areaSqMi });
      for (const name of r.sourceName.split('; ')) entry.names.add(name);
      out.set(r.landId, entry);
    }
  }
  return out;
}

/** County id → its bear zone in the latest stored bear zone map ("Northern" → north). */
function bearZoneCounties(db: Queryable): Map<number, BearRegion> {
  const latest = db
    .select({ id: zoneMaps.id })
    .from(zoneMaps)
    .where(eq(zoneMaps.layer, BEAR_ZONE_LAYER))
    .orderBy(desc(zoneMaps.seasonStartYear))
    .limit(1)
    .get();
  const out = new Map<number, BearRegion>();
  if (!latest) return out;
  for (const r of db
    .select({ countyId: zoneMapCounties.countyId, zone: zoneMapZones.name })
    .from(zoneMapCounties)
    .innerJoin(zoneMapZones, eq(zoneMapZones.id, zoneMapCounties.zoneId))
    .where(eq(zoneMapZones.zoneMapId, latest.id))
    .all()) {
    const region = BEAR_REGIONS.find((b) => r.zone.toLowerCase().startsWith(b));
    if (region) out.set(r.countyId, region);
  }
  return out;
}

/** SQLite allows a limited number of bound values per statement. */
function chunks<T>(rows: readonly T[], size = 100): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}
