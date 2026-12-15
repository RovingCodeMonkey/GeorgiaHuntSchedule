/**
 * New and expanded land (`domain/land-changes.ts`): `public_land_changes`, plus what the rule reads
 * (every hunt year's places and the booklet listings' info lines).
 */
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import type { ListingExcerpt } from '../../../domain/booklet.js';
import { ConflictError, NotFoundError } from '../../../domain/errors.js';
import {
  freshness,
  landChangeFor,
  LAND_CHANGE_KINDS,
  type DetectedLandChange,
  type LandChangeKind,
  type LandChangeOrigin,
} from '../../../domain/land-changes.js';
import type {
  AuditActor,
  LandChangeRuleInputs,
  LandChangeStaffState,
  LandChangeStore,
  LandChangeWrite,
  StoredLandChange,
} from '../../../domain/stores.js';
import { recordAuditTx } from './audit-store.js';
import type { SqliteDb } from './client.js';
import { settle, type SqliteTx } from './lookups.js';
import { bookletExcerpts, hunts, publicLandChanges, publicLands } from './schema.js';

type Queryable = SqliteDb | SqliteTx;

/** Hunt origins the rule reads: the booklet's and staff's, never rows a rule made from them. */
const PLACE_ORIGINS = ['import', 'manual'];

const isKind = (value: string): value is LandChangeKind => (LAND_CHANGE_KINDS as readonly string[]).includes(value);

const columns = {
  id: publicLandChanges.id,
  publicLandId: publicLandChanges.publicLandId,
  landName: publicLands.name,
  season: publicLandChanges.seasonStartYear,
  kind: publicLandChanges.kind,
  acresBefore: publicLandChanges.acresBefore,
  acresAfter: publicLandChanges.acresAfter,
  note: publicLandChanges.note,
  sourceUrl: publicLandChanges.sourceUrl,
  origin: publicLandChanges.origin,
  dismissedAt: publicLandChanges.dismissedAt,
  dismissedBy: publicLandChanges.dismissedBy,
  reviewedAt: publicLandChanges.reviewedAt,
  createdAt: publicLandChanges.createdAt,
  version: publicLandChanges.version,
};

type Row = { [K in keyof typeof columns]: (typeof columns)[K]['_']['data'] | null };

function toStored(row: Row): StoredLandChange | null {
  if (row.id === null || row.publicLandId === null || row.season === null || row.kind === null) return null;
  if (!isKind(row.kind)) return null;
  return {
    id: row.id,
    publicLandId: row.publicLandId,
    landName: row.landName ?? '',
    season: row.season,
    kind: row.kind,
    acresBefore: row.acresBefore,
    acresAfter: row.acresAfter,
    note: row.note,
    sourceUrl: row.sourceUrl,
    origin: row.origin === 'staff' ? 'staff' : 'import',
    dismissedAt: row.dismissedAt,
    dismissedBy: row.dismissedBy,
    reviewedAt: row.reviewedAt,
    createdAt: row.createdAt ?? '',
    version: row.version ?? 1,
  };
}

function listWhere(db: Queryable, where?: SQL): StoredLandChange[] {
  return db
    .select(columns)
    .from(publicLandChanges)
    .innerJoin(publicLands, eq(publicLands.id, publicLandChanges.publicLandId))
    .where(where)
    .orderBy(desc(publicLandChanges.seasonStartYear), asc(publicLands.name), asc(publicLandChanges.kind))
    .all()
    .map(toStored)
    .filter((c): c is StoredLandChange => c !== null);
}

function changeById(db: Queryable, id: number): StoredLandChange {
  const change = listWhere(db, eq(publicLandChanges.id, id))[0];
  if (!change) throw new NotFoundError('No such flag');
  return change;
}

function current(tx: SqliteTx, id: number, expectedVersion: number): StoredLandChange {
  const change = changeById(tx, id);
  if (change.version !== expectedVersion) {
    throw new ConflictError('Someone else changed this flag since you opened it; reload it and try again');
  }
  return change;
}

/**
 * Hunt year and land → the Recommended factor of the flag it carries (`freshness`), for every land
 * and hunt year with a flag in reach (others are 1). Keys are `<landId>:<season>`.
 */
export function landFreshnessIn(db: Queryable): Record<string, number> {
  const byLand = new Map<number, StoredLandChange[]>();
  for (const change of listWhere(db, isNull(publicLandChanges.dismissedAt))) {
    const list = byLand.get(change.publicLandId) ?? [];
    list.push(change);
    byLand.set(change.publicLandId, list);
  }
  const out: Record<string, number> = {};
  for (const [landId, changes] of byLand) {
    for (const season of new Set(changes.flatMap((c) => [c.season, c.season + 1]))) {
      const factor = freshness(landChangeFor(changes, season));
      if (factor !== 1) out[`${String(landId)}:${String(season)}`] = factor;
    }
  }
  return out;
}

export class SqliteLandChangeStore implements LandChangeStore {
  constructor(private readonly db: SqliteDb) {}

  ruleInputs(): Promise<LandChangeRuleInputs> {
    return settle(() => {
      const places = this.db
        .selectDistinct({
          season: hunts.seasonStartYear,
          locationType: hunts.locationType,
          locationName: hunts.locationName,
          landId: hunts.publicLandId,
          landKey: publicLands.nameKey,
        })
        .from(hunts)
        .leftJoin(publicLands, eq(publicLands.id, hunts.publicLandId))
        .where(inArray(hunts.origin, PLACE_ORIGINS))
        .all();
      const listings = this.db
        .select({ season: bookletExcerpts.seasonStartYear, body: bookletExcerpts.bodyJson })
        .from(bookletExcerpts)
        .where(isNotNull(bookletExcerpts.locationType))
        .all()
        .flatMap((row) => {
          const body = JSON.parse(row.body) as ListingExcerpt | { kind: 'table' };
          if (body.kind !== 'listing') return [];
          const info = body.lines.find((line) => line.kind === 'info' && line.copied !== true);
          return [{ season: row.season, name: body.name, info: info?.text ?? null }];
        });
      return { places, listings };
    });
  }

  replaceFound(found: readonly DetectedLandChange[]): Promise<{ added: number; removed: number }> {
    return settle(() =>
      this.db.transaction((tx) => {
        const existing = tx.select().from(publicLandChanges).all();
        const byKey = new Map(
          existing.map((row) => [`${String(row.publicLandId)}|${String(row.seasonStartYear)}|${row.kind}`, row]),
        );
        const kept = new Set<number>();
        let added = 0;
        const now = new Date().toISOString();
        for (const change of found) {
          const row = byKey.get(`${String(change.landId)}|${String(change.season)}|${change.kind}`);
          if (row) {
            kept.add(row.id);
            if (row.origin !== 'import') continue;
            if (row.acresBefore !== change.acresBefore || row.acresAfter !== change.acresAfter) {
              tx.update(publicLandChanges)
                .set({ acresBefore: change.acresBefore, acresAfter: change.acresAfter, version: row.version + 1 })
                .where(eq(publicLandChanges.id, row.id))
                .run();
            }
            continue;
          }
          tx.insert(publicLandChanges)
            .values({
              publicLandId: change.landId,
              seasonStartYear: change.season,
              kind: change.kind,
              acresBefore: change.acresBefore,
              acresAfter: change.acresAfter,
              origin: 'import',
              createdAt: now,
            })
            .run();
          added++;
        }
        const gone = existing
          .filter((row) => row.origin === 'import' && row.dismissedAt === null && !kept.has(row.id))
          .map((row) => row.id);
        if (gone.length) tx.delete(publicLandChanges).where(inArray(publicLandChanges.id, gone)).run();
        return { added, removed: gone.length };
      }),
    );
  }

  list(): Promise<StoredLandChange[]> {
    return settle(() => listWhere(this.db));
  }

  get(id: number): Promise<StoredLandChange | null> {
    return settle(() => listWhere(this.db, eq(publicLandChanges.id, id))[0] ?? null);
  }

  forLands(landIds: readonly number[]): Promise<Map<number, StoredLandChange[]>> {
    return settle(() => {
      const out = new Map<number, StoredLandChange[]>();
      if (!landIds.length) return out;
      for (const change of listWhere(this.db, inArray(publicLandChanges.publicLandId, [...new Set(landIds)]))) {
        const list = out.get(change.publicLandId) ?? [];
        list.push(change);
        out.set(change.publicLandId, list);
      }
      return out;
    });
  }

  kindsInSeason(season: number): Promise<LandChangeKind[]> {
    return settle(() => {
      const kinds = this.db
        .selectDistinct({ kind: publicLandChanges.kind })
        .from(publicLandChanges)
        .where(
          and(
            isNull(publicLandChanges.dismissedAt),
            sql`${season} - ${publicLandChanges.seasonStartYear} BETWEEN 0 AND 1`,
            sql`EXISTS (SELECT 1 FROM ${hunts} WHERE ${hunts.publicLandId} = ${publicLandChanges.publicLandId}
              AND ${hunts.seasonStartYear} = ${season})`,
          ),
        )
        .all()
        .map((r) => r.kind);
      return LAND_CHANGE_KINDS.filter((kind) => kinds.includes(kind));
    });
  }

  unreviewed(season: number): Promise<number> {
    return settle(
      () =>
        this.db
          .select({ n: sql<number>`count(*)` })
          .from(publicLandChanges)
          .where(
            and(
              eq(publicLandChanges.seasonStartYear, season),
              eq(publicLandChanges.origin, 'import'),
              isNull(publicLandChanges.reviewedAt),
            ),
          )
          .get()?.n ?? 0,
    );
  }

  add(input: LandChangeWrite, actor: AuditActor): Promise<StoredLandChange> {
    return settle(() =>
      this.db.transaction((tx) => {
        if (!tx.select({ id: publicLands.id }).from(publicLands).where(eq(publicLands.id, input.publicLandId)).get()) {
          throw new NotFoundError('No such public land');
        }
        const clash = tx
          .select({ id: publicLandChanges.id })
          .from(publicLandChanges)
          .where(
            and(
              eq(publicLandChanges.publicLandId, input.publicLandId),
              eq(publicLandChanges.seasonStartYear, input.season),
              eq(publicLandChanges.kind, input.kind),
            ),
          )
          .get();
        if (clash) throw new ConflictError('This land already has that flag for that hunt year');
        const now = new Date().toISOString();
        const row = tx
          .insert(publicLandChanges)
          .values({
            publicLandId: input.publicLandId,
            seasonStartYear: input.season,
            kind: input.kind,
            acresBefore: input.acresBefore,
            acresAfter: input.acresAfter,
            note: input.note,
            sourceUrl: input.sourceUrl,
            origin: 'staff',
            reviewedAt: now,
            createdAt: now,
          })
          .returning({ id: publicLandChanges.id })
          .get();
        recordAuditTx(tx, {
          actor,
          action: 'land-change.add',
          entity: 'public_land',
          entityId: String(input.publicLandId),
          after: input,
        });
        return changeById(tx, row.id);
      }),
    );
  }

  dismiss(id: number, expectedVersion: number, actor: AuditActor): Promise<StoredLandChange> {
    return this.write(id, expectedVersion, actor, 'land-change.dismiss', (before, now) => {
      if (before.dismissedAt !== null) throw new ConflictError('This flag is already removed');
      return { dismissedAt: now, dismissedBy: actor.label, reviewedAt: now };
    });
  }

  restore(id: number, expectedVersion: number, actor: AuditActor): Promise<StoredLandChange> {
    return this.write(id, expectedVersion, actor, 'land-change.restore', (before, now) => {
      if (before.dismissedAt === null) throw new ConflictError('This flag is not removed');
      return { dismissedAt: null, dismissedBy: null, reviewedAt: now };
    });
  }

  review(id: number, expectedVersion: number, actor: AuditActor): Promise<StoredLandChange> {
    return this.write(id, expectedVersion, actor, 'land-change.review', (_before, now) => ({ reviewedAt: now }));
  }

  private write(
    id: number,
    expectedVersion: number,
    actor: AuditActor,
    action: string,
    change: (before: StoredLandChange, now: string) => Partial<typeof publicLandChanges.$inferInsert>,
  ): Promise<StoredLandChange> {
    return settle(() =>
      this.db.transaction((tx) => {
        const before = current(tx, id, expectedVersion);
        const set = change(before, new Date().toISOString());
        tx.update(publicLandChanges)
          .set({ ...set, version: before.version + 1 })
          .where(eq(publicLandChanges.id, id))
          .run();
        recordAuditTx(tx, {
          actor,
          action,
          entity: 'public_land',
          entityId: String(before.publicLandId),
          before: { flag: id, kind: before.kind, season: before.season, dismissed: before.dismissedAt !== null },
        });
        return changeById(tx, id);
      }),
    );
  }

  staffState(): Promise<LandChangeStaffState> {
    return settle(() => {
      const rows = this.db
        .select({ ...columns, landKey: publicLands.nameKey })
        .from(publicLandChanges)
        .innerJoin(publicLands, eq(publicLands.id, publicLandChanges.publicLandId))
        .orderBy(asc(publicLandChanges.seasonStartYear), asc(publicLands.nameKey), asc(publicLandChanges.kind))
        .all();
      const added: LandChangeStaffState['added'][number][] = [];
      const dismissed: LandChangeStaffState['dismissed'][number][] = [];
      for (const row of rows) {
        if (!isKind(row.kind)) continue;
        if (row.origin === 'staff') {
          added.push({
            landKey: row.landKey,
            landName: row.landName,
            season: row.season,
            kind: row.kind,
            acresBefore: row.acresBefore,
            acresAfter: row.acresAfter,
            note: row.note,
            sourceUrl: row.sourceUrl,
            dismissed: row.dismissedAt !== null,
          });
        } else if (row.dismissedAt !== null) {
          dismissed.push({ landKey: row.landKey, landName: row.landName, season: row.season, kind: row.kind });
        }
      }
      return { added, dismissed };
    });
  }

  applyStaffState(state: LandChangeStaffState): Promise<{ unknownLands: string[] }> {
    return settle(() =>
      this.db.transaction((tx) => {
        const lands = new Map(
          tx
            .select({ id: publicLands.id, key: publicLands.nameKey })
            .from(publicLands)
            .all()
            .map((l) => [l.key, l.id]),
        );
        const unknown = new Set<string>();
        const now = new Date().toISOString();
        const origin: LandChangeOrigin = 'staff';
        for (const flag of state.added) {
          const landId = lands.get(flag.landKey);
          if (landId === undefined) {
            unknown.add(flag.landKey);
            continue;
          }
          tx.insert(publicLandChanges)
            .values({
              publicLandId: landId,
              seasonStartYear: flag.season,
              kind: flag.kind,
              acresBefore: flag.acresBefore,
              acresAfter: flag.acresAfter,
              note: flag.note,
              sourceUrl: flag.sourceUrl,
              origin,
              dismissedAt: flag.dismissed ? now : null,
              dismissedBy: flag.dismissed ? 'seed' : null,
              reviewedAt: now,
              createdAt: now,
            })
            .onConflictDoUpdate({
              target: [publicLandChanges.publicLandId, publicLandChanges.seasonStartYear, publicLandChanges.kind],
              set: {
                origin,
                note: flag.note,
                sourceUrl: flag.sourceUrl,
                acresBefore: flag.acresBefore,
                acresAfter: flag.acresAfter,
                dismissedAt: flag.dismissed ? now : null,
                dismissedBy: flag.dismissed ? 'seed' : null,
                reviewedAt: now,
              },
            })
            .run();
        }
        for (const flag of state.dismissed) {
          const landId = lands.get(flag.landKey);
          if (landId === undefined) {
            unknown.add(flag.landKey);
            continue;
          }
          // The import may not have run yet: the dismissed row waits for it, and the run keeps it.
          tx.insert(publicLandChanges)
            .values({
              publicLandId: landId,
              seasonStartYear: flag.season,
              kind: flag.kind,
              origin: 'import',
              dismissedAt: now,
              dismissedBy: 'seed',
              reviewedAt: now,
              createdAt: now,
            })
            .onConflictDoUpdate({
              target: [publicLandChanges.publicLandId, publicLandChanges.seasonStartYear, publicLandChanges.kind],
              set: { dismissedAt: now, dismissedBy: 'seed', reviewedAt: now },
            })
            .run();
        }
        return { unknownLands: [...unknown] };
      }),
    );
  }

  hasStaffState(): Promise<boolean> {
    return settle(
      () =>
        this.db
          .select({ id: publicLandChanges.id })
          .from(publicLandChanges)
          .where(sql`${publicLandChanges.origin} = 'staff' OR ${publicLandChanges.dismissedAt} IS NOT NULL`)
          .limit(1)
          .get() !== undefined,
    );
  }
}
