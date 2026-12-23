import { asc, eq, sql } from 'drizzle-orm';
import {
  ANTLER_METHODS,
  StaffAntlersInputSchema,
  type AntlerMethod,
  type CalculatedLandAntlers,
  type CountyAntlerRecord,
  type LandAntlerDetail,
  type ListedAntlers,
  type ListedLandAntlers,
  type RegistryBuck,
  type StaffAntlerKind,
  type StaffAntlerResolution,
  type StaffAntlersInput,
  type StoredStaffAntlers,
} from '../../../domain/antlers.js';
import { countyKey } from '../../../domain/county-graph.js';
import { NotFoundError } from '../../../domain/errors.js';
import type { AntlerStore, AuditActor } from '../../../domain/stores.js';
import { recordAuditTx } from './audit-store.js';
import type { SqliteDb } from './client.js';
import { chunks, settle, type SqliteTx } from './lookups.js';
import { currentLand } from './public-land-store.js';
import { counties, countyAntlers, deerRegistry, landAntlers, publicLandAntlers, publicLands } from './schema.js';

type LandRow = typeof landAntlers.$inferSelect;
type StaffRow = typeof publicLandAntlers.$inferSelect;

const methodOf = (value: string | null): AntlerMethod | null =>
  value !== null && (ANTLER_METHODS as readonly string[]).includes(value) ? (value as AntlerMethod) : null;

const staffKindOf = (value: string | null): StaffAntlerKind => (value === 'estimate' ? 'estimate' : 'scored');

function toListed(r: LandRow): ListedLandAntlers {
  return {
    landId: r.publicLandId,
    kind: staffKindOf(r.kind),
    score_eighths: r.scoreEighths,
    non_typical: r.nonTypical,
    method: methodOf(r.method),
    sourceName: r.sourceName ?? '',
  };
}

function toCalculated(r: LandRow): CalculatedLandAntlers {
  return {
    landId: r.publicLandId,
    kind: r.kind === 'parent' ? 'parent' : 'estimate',
    score_eighths: r.scoreEighths,
    non_typical: r.nonTypical,
    method: methodOf(r.method),
    sourceName: r.sourceName,
  };
}

function toStaff(r: StaffRow): StoredStaffAntlers {
  const base: ListedAntlers | null =
    r.baseScoreEighths === null
      ? null
      : {
          kind: staffKindOf(r.baseKind),
          score_eighths: r.baseScoreEighths,
          non_typical: r.baseNonTypical ?? false,
          method: methodOf(r.baseMethod),
        };
  return {
    kind: staffKindOf(r.kind),
    score_eighths: r.scoreEighths,
    non_typical: r.nonTypical,
    method: methodOf(r.method),
    reason: r.reason,
    base,
    updatedAt: r.updatedAt,
    updatedBy: r.updatedBy,
  };
}

const baseColumns = (
  base: ListedAntlers | null,
): Pick<typeof publicLandAntlers.$inferInsert, 'baseKind' | 'baseScoreEighths' | 'baseNonTypical' | 'baseMethod'> => ({
  baseKind: base?.kind ?? null,
  baseScoreEighths: base?.score_eighths ?? null,
  baseNonTypical: base?.non_typical ?? null,
  baseMethod: base?.method ?? null,
});

/** Stored counties by `countyKey` (never adds one: a name we don't hold is left out). */
function countyIds(tx: SqliteDb | SqliteTx): Map<string, number> {
  const ids = new Map<string, number>();
  for (const row of tx.select({ id: counties.id, name: counties.name }).from(counties).all()) {
    if (!ids.has(countyKey(row.name))) ids.set(countyKey(row.name), row.id);
  }
  return ids;
}

export class SqliteAntlerStore implements AntlerStore {
  constructor(private readonly db: SqliteDb) {}

  replaceList(
    lands: readonly ListedLandAntlers[],
    countyRecords: readonly CountyAntlerRecord[],
    resolutions: readonly StaffAntlerResolution[],
    actor: AuditActor,
  ): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        tx.delete(landAntlers).where(eq(landAntlers.origin, 'list')).run();
        for (const part of chunks(lands, 200)) {
          if (part.length === 0) continue;
          tx.insert(landAntlers)
            .values(
              part.map((l) => ({
                publicLandId: l.landId,
                origin: 'list',
                kind: l.kind,
                scoreEighths: l.score_eighths,
                nonTypical: l.non_typical,
                method: l.method,
                sourceName: l.sourceName,
              })),
            )
            .run();
        }
        tx.delete(countyAntlers).run();
        const ids = countyIds(tx);
        const rows = countyRecords.flatMap((c) => {
          const countyId = ids.get(countyKey(c.county));
          return countyId === undefined
            ? []
            : [{ countyId, scoreEighths: c.score_eighths, nonTypical: c.non_typical, method: c.method }];
        });
        for (const part of chunks(rows, 200)) {
          if (part.length > 0) tx.insert(countyAntlers).values(part).onConflictDoNothing().run();
        }
        for (const r of resolutions) resolveTx(tx, r, actor);
      });
    });
  }

  hasList(): Promise<boolean> {
    return settle(
      () =>
        this.db
          .select({ id: landAntlers.publicLandId })
          .from(landAntlers)
          .where(eq(landAntlers.origin, 'list'))
          .get() !== undefined ||
        this.db.select({ id: countyAntlers.countyId }).from(countyAntlers).get() !== undefined,
    );
  }

  listed(): Promise<Map<number, ListedLandAntlers>> {
    return settle(
      () =>
        new Map(
          this.db
            .select()
            .from(landAntlers)
            .where(eq(landAntlers.origin, 'list'))
            .all()
            .map((r) => [r.publicLandId, toListed(r)]),
        ),
    );
  }

  calculated(): Promise<Map<number, CalculatedLandAntlers>> {
    return settle(
      () =>
        new Map(
          this.db
            .select()
            .from(landAntlers)
            .where(eq(landAntlers.origin, 'calculated'))
            .all()
            .map((r) => [r.publicLandId, toCalculated(r)]),
        ),
    );
  }

  replaceCalculated(rows: readonly CalculatedLandAntlers[]): Promise<boolean> {
    return settle(() =>
      this.db.transaction((tx) => {
        const key = (r: CalculatedLandAntlers): string =>
          [r.landId, r.kind, r.score_eighths, r.non_typical, r.method, r.sourceName].join('|');
        const before = tx
          .select()
          .from(landAntlers)
          .where(eq(landAntlers.origin, 'calculated'))
          .all()
          .map((r) => key(toCalculated(r)))
          .sort();
        const after = rows.map(key).sort();
        if (before.length === after.length && before.every((k, i) => k === after[i])) return false;
        tx.delete(landAntlers).where(eq(landAntlers.origin, 'calculated')).run();
        for (const part of chunks(rows, 200)) {
          if (part.length === 0) continue;
          tx.insert(landAntlers)
            .values(
              part.map((r) => ({
                publicLandId: r.landId,
                origin: 'calculated',
                kind: r.kind,
                scoreEighths: r.score_eighths,
                nonTypical: r.non_typical,
                method: r.method,
                sourceName: r.sourceName,
              })),
            )
            .run();
        }
        return true;
      }),
    );
  }

  countyRecords(): Promise<CountyAntlerRecord[]> {
    return settle(() =>
      this.db
        .select({
          county: counties.name,
          scoreEighths: countyAntlers.scoreEighths,
          nonTypical: countyAntlers.nonTypical,
          method: countyAntlers.method,
        })
        .from(countyAntlers)
        .innerJoin(counties, eq(counties.id, countyAntlers.countyId))
        .orderBy(asc(counties.name))
        .all()
        .map((r) => ({
          county: r.county,
          score_eighths: r.scoreEighths,
          non_typical: r.nonTypical,
          method: methodOf(r.method),
        })),
    );
  }

  replaceRegistry(rows: readonly RegistryBuck[]): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        tx.delete(deerRegistry).run();
        const ids = countyIds(tx);
        const values = rows.flatMap((r) => {
          const countyId = ids.get(countyKey(r.county));
          return countyId === undefined
            ? []
            : [{ countyId, scoreEighths: r.score_eighths, nonTypical: r.non_typical, method: r.method, year: r.year }];
        });
        for (const part of chunks(values, 200)) {
          if (part.length > 0) tx.insert(deerRegistry).values(part).run();
        }
      });
    });
  }

  registrySize(): Promise<number> {
    return settle(
      () =>
        this.db
          .select({ n: sql<number>`count(*)` })
          .from(deerRegistry)
          .get()?.n ?? 0,
    );
  }

  registryByCounty(): Promise<Map<string, { readonly count: number; readonly best: CountyAntlerRecord }>> {
    return settle(() => {
      const out = new Map<string, { count: number; best: CountyAntlerRecord }>();
      const rows = this.db
        .select({
          county: counties.name,
          scoreEighths: deerRegistry.scoreEighths,
          nonTypical: deerRegistry.nonTypical,
          method: deerRegistry.method,
        })
        .from(deerRegistry)
        .innerJoin(counties, eq(counties.id, deerRegistry.countyId))
        .all();
      for (const r of rows) {
        const seen = out.get(r.county);
        const record: CountyAntlerRecord = {
          county: r.county,
          score_eighths: r.scoreEighths,
          non_typical: r.nonTypical ?? false,
          method: methodOf(r.method),
        };
        if (!seen) out.set(r.county, { count: 1, best: record });
        else {
          seen.count += 1;
          if (record.score_eighths > seen.best.score_eighths) seen.best = record;
        }
      }
      return out;
    });
  }

  staff(): Promise<Map<number, StoredStaffAntlers>> {
    return settle(
      () =>
        new Map(
          this.db
            .select()
            .from(publicLandAntlers)
            .all()
            .map((r) => [r.publicLandId, toStaff(r)]),
        ),
    );
  }

  detail(landId: number): Promise<LandAntlerDetail> {
    return settle(() => this.db.transaction((tx) => detailTx(tx, landId)));
  }

  setStaff(
    landId: number,
    values: StaffAntlersInput | null,
    expectedVersion: number,
    actor: AuditActor,
  ): Promise<LandAntlerDetail> {
    return settle(() =>
      this.db.transaction((tx) => {
        const land = currentLand(tx, landId, expectedVersion);
        const before = detailTx(tx, landId);
        if (values === null) {
          tx.delete(publicLandAntlers).where(eq(publicLandAntlers.publicLandId, landId)).run();
        } else {
          const valid = StaffAntlersInputSchema.parse(values);
          const row = {
            kind: valid.kind,
            scoreEighths: valid.score_eighths,
            nonTypical: valid.non_typical,
            method: valid.method,
            reason: valid.reason,
            ...baseColumns(before.listed),
            updatedAt: new Date().toISOString(),
            updatedBy: actor.label,
          };
          tx.insert(publicLandAntlers)
            .values({ publicLandId: landId, ...row })
            .onConflictDoUpdate({ target: publicLandAntlers.publicLandId, set: row })
            .run();
        }
        tx.update(publicLands)
          .set({ version: land.version + 1 })
          .where(eq(publicLands.id, landId))
          .run();
        const after = detailTx(tx, landId);
        recordAuditTx(tx, {
          actor,
          action: values === null ? 'antlers.clear' : 'antlers.set',
          entity: 'publicLand',
          entityId: String(landId),
          before: before.staff,
          after: after.staff,
        });
        return after;
      }),
    );
  }
}

function detailTx(tx: SqliteTx, landId: number): LandAntlerDetail {
  const land = tx.select({ version: publicLands.version }).from(publicLands).where(eq(publicLands.id, landId)).get();
  if (!land) throw new NotFoundError(`No public land ${String(landId)}`);
  const rows = tx.select().from(landAntlers).where(eq(landAntlers.publicLandId, landId)).all();
  const listed = rows.find((r) => r.origin === 'list');
  const calculated = rows.find((r) => r.origin === 'calculated');
  const staff = tx.select().from(publicLandAntlers).where(eq(publicLandAntlers.publicLandId, landId)).get();
  return {
    version: land.version,
    listed: listed ? toListed(listed) : null,
    calculated: calculated ? toCalculated(calculated) : null,
    staff: staff ? toStaff(staff) : null,
  };
}

/** One staff score a list changes: removed (audited) or kept with the new list's row as its base. */
function resolveTx(tx: SqliteTx, r: StaffAntlerResolution, actor: AuditActor): void {
  const row = tx.select().from(publicLandAntlers).where(eq(publicLandAntlers.publicLandId, r.landId)).get();
  if (!row) return;
  const before = toStaff(row);
  if (r.action === 'remove') {
    tx.delete(publicLandAntlers).where(eq(publicLandAntlers.publicLandId, r.landId)).run();
  } else {
    tx.update(publicLandAntlers).set(baseColumns(r.base)).where(eq(publicLandAntlers.publicLandId, r.landId)).run();
  }
  const land = tx.select({ version: publicLands.version }).from(publicLands).where(eq(publicLands.id, r.landId)).get();
  if (land) {
    tx.update(publicLands)
      .set({ version: land.version + 1 })
      .where(eq(publicLands.id, r.landId))
      .run();
  }
  const after = r.action === 'remove' ? null : { ...before, base: r.base };
  recordAuditTx(tx, {
    actor,
    action: r.action === 'remove' ? 'antlers.clear' : 'antlers.rebase',
    entity: 'publicLand',
    entityId: String(r.landId),
    before,
    after:
      r.action === 'remove'
        ? { removed: true, why: r.why === 'agrees' ? 'the list agrees' : 'staff chose the list' }
        : after,
  });
}
