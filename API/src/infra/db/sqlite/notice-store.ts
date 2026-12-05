import { and, asc, eq, inArray } from 'drizzle-orm';
import { countyKey } from '../../../domain/county-graph.js';
import {
  CountyNoticeSetSchema,
  NOTICE_KINDS,
  type CountyNotice,
  type CountyNoticeSet,
  type NoticeKind,
} from '../../../domain/notices.js';
import type { CountyNoticeStore } from '../../../domain/stores.js';
import type { SqliteDb } from './client.js';
import { countyIdsFor, settle } from './lookups.js';
import { counties, countyNotices, publicLandCounties, zoneMapCounties, zoneMaps, zoneMapZones } from './schema.js';

const isKind = (k: string): k is NoticeKind => (NOTICE_KINDS as readonly string[]).includes(k);

export class SqliteCountyNoticeStore implements CountyNoticeStore {
  constructor(private readonly db: SqliteDb) {}

  replace(set: CountyNoticeSet): Promise<void> {
    return settle(() => {
      const valid = CountyNoticeSetSchema.parse(set);
      this.db.transaction((tx) => {
        tx.delete(countyNotices).where(eq(countyNotices.kind, valid.kind)).run();
        const ids = countyIdsFor(
          tx,
          valid.counties.map((c) => c.county),
        );
        const rows = valid.counties.flatMap((c) => {
          const countyId = ids.get(countyKey(c.county));
          return countyId === undefined
            ? []
            : [{ kind: valid.kind, countyId, since: c.since, sourceUrl: valid.source_url }];
        });
        if (rows.length > 0) tx.insert(countyNotices).values(rows).run();
      });
    });
  }

  list(): Promise<CountyNotice[]> {
    return settle(() =>
      this.db
        .select({
          kind: countyNotices.kind,
          county: counties.name,
          since: countyNotices.since,
          sourceUrl: countyNotices.sourceUrl,
        })
        .from(countyNotices)
        .innerJoin(counties, eq(counties.id, countyNotices.countyId))
        .orderBy(asc(countyNotices.kind), asc(counties.name))
        .all()
        .flatMap((r) => (isKind(r.kind) ? [{ ...r, kind: r.kind }] : [])),
    );
  }

  landCounties(landIds: readonly number[]): Promise<Map<number, string[]>> {
    return settle(() => {
      const out = new Map<number, string[]>();
      if (landIds.length === 0) return out;
      const rows = this.db
        .select({ landId: publicLandCounties.publicLandId, county: counties.name })
        .from(publicLandCounties)
        .innerJoin(counties, eq(counties.id, publicLandCounties.countyId))
        .where(inArray(publicLandCounties.publicLandId, [...new Set(landIds)]))
        .all();
      for (const r of rows) out.set(r.landId, [...(out.get(r.landId) ?? []), r.county]);
      return out;
    });
  }

  zoneCounties(seasonStartYear: number, locationNames: readonly string[]): Promise<Map<string, string[]>> {
    return settle(() => {
      const out = new Map<string, string[]>();
      if (locationNames.length === 0) return out;
      const rows = this.db
        .select({ name: zoneMapZones.locationName, county: counties.name })
        .from(zoneMapZones)
        .innerJoin(zoneMaps, eq(zoneMaps.id, zoneMapZones.zoneMapId))
        .innerJoin(zoneMapCounties, eq(zoneMapCounties.zoneId, zoneMapZones.id))
        .innerJoin(counties, eq(counties.id, zoneMapCounties.countyId))
        .where(
          and(
            eq(zoneMaps.seasonStartYear, seasonStartYear),
            inArray(zoneMapZones.locationName, [...new Set(locationNames)]),
          ),
        )
        .all();
      for (const r of rows) out.set(r.name, [...(out.get(r.name) ?? []), r.county]);
      return out;
    });
  }
}
