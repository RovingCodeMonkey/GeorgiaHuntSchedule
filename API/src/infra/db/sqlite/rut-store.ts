import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { countyKey } from '../../../domain/county-graph.js';
import { RUT_FORMAT, RutSeedSchema, RutSourceSchema, type RutCounty, type RutSeed } from '../../../domain/rut.js';
import type { RutStore } from '../../../domain/stores.js';
import type { SqliteDb } from './client.js';
import { countyIdsFor, settle, type SqliteTx } from './lookups.js';
import { counties, countyRut, publicLandCounties, rutSources } from './schema.js';

export class SqliteRutStore implements RutStore {
  constructor(private readonly db: SqliteDb) {}

  replace(seed: RutSeed): Promise<void> {
    return settle(() => {
      const valid = RutSeedSchema.parse(seed);
      this.db.transaction((tx) => {
        tx.delete(rutSources).where(eq(rutSources.key, valid.source.key)).run(); // its counties cascade
        const source = tx
          .insert(rutSources)
          .values({
            key: valid.source.key,
            name: valid.source.name,
            url: valid.source.url,
            sourceJson: JSON.stringify(valid.source),
            importedAt: new Date().toISOString(),
          })
          .returning({ id: rutSources.id })
          .get();
        const ids = countyIdsFor(
          tx,
          valid.counties.map((c) => c.county),
        );
        const rows = valid.counties.flatMap((c) => {
          const countyId = ids.get(countyKey(c.county));
          return countyId === undefined
            ? []
            : [{ sourceId: source.id, countyId, peakStart: c.peak_start, lowSample: c.low_sample }];
        });
        if (rows.length > 0) tx.insert(countyRut).values(rows).run();
      });
    });
  }

  active(): Promise<RutSeed | null> {
    return settle(() => {
      const source = this.db
        .select()
        .from(rutSources)
        .orderBy(desc(rutSources.importedAt), desc(rutSources.id))
        .limit(1)
        .get();
      if (!source) return null;
      const rows = this.db
        .select({ county: counties.name, peakStart: countyRut.peakStart, lowSample: countyRut.lowSample })
        .from(countyRut)
        .innerJoin(counties, eq(counties.id, countyRut.countyId))
        .where(eq(countyRut.sourceId, source.id))
        .orderBy(asc(counties.name))
        .all();
      return {
        format: RUT_FORMAT,
        source: RutSourceSchema.parse(JSON.parse(source.sourceJson)),
        counties: rows.map((r) => ({ county: r.county, peak_start: r.peakStart, low_sample: r.lowSample })),
      };
    });
  }

  forLands(landIds: readonly number[]): Promise<Map<number, RutCounty[]>> {
    return settle(() => {
      const out = new Map<number, RutCounty[]>();
      const sourceId = activeRutSourceId(this.db);
      if (sourceId === null || landIds.length === 0) return out;
      const rows = this.db
        .select({
          landId: publicLandCounties.publicLandId,
          county: counties.name,
          peakStart: countyRut.peakStart,
          lowSample: countyRut.lowSample,
        })
        .from(publicLandCounties)
        .innerJoin(countyRut, and(eq(countyRut.countyId, publicLandCounties.countyId), eq(countyRut.sourceId, sourceId)))
        .innerJoin(counties, eq(counties.id, publicLandCounties.countyId))
        .where(inArray(publicLandCounties.publicLandId, [...new Set(landIds)]))
        .all();
      for (const r of rows) {
        const list = out.get(r.landId) ?? [];
        list.push({ county: r.county, peak_start: r.peakStart, low_sample: r.lowSample });
        out.set(r.landId, list);
      }
      return out;
    });
  }

  keys(): Promise<string[]> {
    return settle(() =>
      this.db
        .select({ key: rutSources.key })
        .from(rutSources)
        .orderBy(asc(rutSources.key))
        .all()
        .map((r) => r.key),
    );
  }
}

/** The map in use: the latest imported source (null when none). */
export function activeRutSourceId(db: SqliteDb | SqliteTx): number | null {
  return (
    db
      .select({ id: rutSources.id })
      .from(rutSources)
      .orderBy(desc(rutSources.importedAt), desc(rutSources.id))
      .limit(1)
      .get()?.id ?? null
  );
}
