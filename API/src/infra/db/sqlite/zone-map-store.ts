import { and, asc, eq, inArray } from 'drizzle-orm';
import { countyKey } from '../../../domain/county-graph.js';
import { ValidationError } from '../../../domain/errors.js';
import type { StoredZoneMap, ZoneMapStore } from '../../../domain/stores.js';
import { ZONE_MAP_FORMAT, ZoneMapSeedSchema, type ZoneMapSeed } from '../../../domain/zone-map.js';
import type { SqliteDb } from './client.js';
import { settle, type SqliteTx } from './lookups.js';
import { counties, zoneMapCounties, zoneMaps, zoneMapZones } from './schema.js';

export class SqliteZoneMapStore implements ZoneMapStore {
  constructor(private readonly db: SqliteDb) {}

  replace(layer: string, seed: ZoneMapSeed): Promise<void> {
    return settle(() => {
      const valid = ZoneMapSeedSchema.parse(seed);
      assertCountiesOnce(layer, valid);
      this.db.transaction((tx) => {
        tx.delete(zoneMaps)
          .where(and(eq(zoneMaps.seasonStartYear, valid.seasonStartYear), eq(zoneMaps.layer, layer)))
          .run();
        const map = tx
          .insert(zoneMaps)
          .values({
            seasonStartYear: valid.seasonStartYear,
            layer,
            sourceFile: valid.source.file,
            sourcePage: valid.source.page,
            importedAt: new Date().toISOString(),
          })
          .returning({ id: zoneMaps.id })
          .get();
        const countyIds = countyIdsFor(
          tx,
          valid.zones.flatMap((z) => z.counties),
        );
        valid.zones.forEach((zone, position) => {
          const row = tx
            .insert(zoneMapZones)
            .values({
              zoneMapId: map.id,
              position,
              name: zone.name,
              color: zone.color,
              locationName: zone.locationName,
            })
            .returning({ id: zoneMapZones.id })
            .get();
          const ids = [...new Set(zone.counties.map((c) => countyIds.get(countyKey(c))))];
          const rows = ids.flatMap((countyId) => (countyId === undefined ? [] : [{ zoneId: row.id, countyId }]));
          if (rows.length > 0) tx.insert(zoneMapCounties).values(rows).run();
        });
      });
    });
  }

  forSeason(seasonStartYear: number): Promise<StoredZoneMap[]> {
    return settle(() => {
      const maps = this.db
        .select()
        .from(zoneMaps)
        .where(eq(zoneMaps.seasonStartYear, seasonStartYear))
        .orderBy(asc(zoneMaps.layer))
        .all();
      if (maps.length === 0) return [];
      const zoneRows = this.db
        .select()
        .from(zoneMapZones)
        .where(
          inArray(
            zoneMapZones.zoneMapId,
            maps.map((m) => m.id),
          ),
        )
        .orderBy(asc(zoneMapZones.position))
        .all();
      const countyRows = zoneRows.length
        ? this.db
            .select({ zoneId: zoneMapCounties.zoneId, name: counties.name })
            .from(zoneMapCounties)
            .innerJoin(counties, eq(counties.id, zoneMapCounties.countyId))
            .where(
              inArray(
                zoneMapCounties.zoneId,
                zoneRows.map((z) => z.id),
              ),
            )
            .all()
        : [];
      const countiesOf = new Map<number, string[]>();
      for (const { zoneId, name } of countyRows) countiesOf.set(zoneId, [...(countiesOf.get(zoneId) ?? []), name]);

      return maps.map((map) => ({
        layer: map.layer,
        seed: {
          format: ZONE_MAP_FORMAT,
          seasonStartYear: map.seasonStartYear,
          source: { file: map.sourceFile, page: map.sourcePage },
          zones: zoneRows
            .filter((z) => z.zoneMapId === map.id)
            .map((z) => ({
              name: z.name,
              color: z.color,
              locationName: z.locationName,
              counties: (countiesOf.get(z.id) ?? []).sort((a, b) => a.localeCompare(b)),
            })),
        },
      }));
    });
  }

  list(): Promise<{ seasonStartYear: number; layer: string }[]> {
    return settle(() =>
      this.db
        .select({ seasonStartYear: zoneMaps.seasonStartYear, layer: zoneMaps.layer })
        .from(zoneMaps)
        .orderBy(asc(zoneMaps.seasonStartYear), asc(zoneMaps.layer))
        .all(),
    );
  }
}

/** A county belongs to at most one zone of a map. */
function assertCountiesOnce(layer: string, seed: ZoneMapSeed): void {
  const zoneOf = new Map<string, string>();
  for (const zone of seed.zones) {
    for (const county of zone.counties) {
      const other = zoneOf.get(countyKey(county));
      if (other !== undefined && other !== zone.name) {
        throw new ValidationError(
          `${layer} ${String(seed.seasonStartYear)}: ${county} is in both ${other} and ${zone.name}`,
        );
      }
      zoneOf.set(countyKey(county), zone.name);
    }
  }
}

/**
 * County lookup ids by `countyKey`. Existing entries are matched case-insensitively ("Dekalb" in
 * the lookup is "DeKalb" in the zone map), so a different spelling doesn't add a duplicate county.
 */
function countyIdsFor(tx: SqliteTx, names: readonly string[]): Map<string, number> {
  const ids = new Map<string, number>();
  for (const row of tx.select({ id: counties.id, name: counties.name }).from(counties).all()) {
    if (!ids.has(countyKey(row.name))) ids.set(countyKey(row.name), row.id);
  }
  for (const name of names) {
    const key = countyKey(name);
    if (ids.has(key)) continue;
    const row = tx.insert(counties).values({ name: name.trim() }).returning({ id: counties.id }).get();
    ids.set(key, row.id);
  }
  return ids;
}
