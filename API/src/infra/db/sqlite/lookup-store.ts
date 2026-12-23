import { asc, eq, sql } from 'drizzle-orm';
import { ConflictError, NotFoundError, ValidationError } from '../../../domain/errors.js';
import type { AuditActor, LookupEntry, LookupKind, LookupStore } from '../../../domain/stores.js';
import { recordAuditTx } from './audit-store.js';
import type { SqliteDb } from './client.js';
import { settle, type LookupTable, type SqliteTx } from './lookups.js';
import { animals, counties, weaponTypes, zones } from './schema.js';

/**
 * A table that links owners (hunts, public lands, zones of the Statewide county map, rut maps or
 * county notices) to a lookup entry. Zone, rut and notice links aren't in the hunt and public-land
 * usage counts, but merges move them and they block deletes. Rut and notice rows carry data (the
 * county's peak week, the notice's date), so a merge moves the row itself and keeps the target's
 * row when both have one.
 */
interface LinkTable {
  readonly table: string;
  readonly owner: 'hunt_id' | 'public_land_id' | 'zone_id' | 'source_id' | 'kind' | 'record';
  readonly column: string;
}

/** What a link that only blocks deletes is used by, for the refusal message. */
const BLOCKING_USE: Readonly<Partial<Record<LinkTable['owner'], string>>> = {
  zone_id: 'zones of the Statewide map',
  source_id: 'rut maps or harvest sources',
  kind: 'county notices (CWD area)',
  record: 'trophy antler records',
};

interface KindSpec {
  readonly table: LookupTable;
  /** Column on `hunts` that points at the entry directly, if any. */
  readonly huntColumn: string | null;
  /** Column on `harvest_stats` that points at the entry, if any (moved by merges, blocks deletes). */
  readonly harvestColumn: string | null;
  readonly links: readonly LinkTable[];
}

/** Where each list is used. Names here are constants, never request input. */
const KINDS: Readonly<Record<LookupKind, KindSpec>> = {
  animal: {
    table: animals,
    huntColumn: 'animal_id',
    harvestColumn: 'animal_id',
    links: [{ table: 'public_land_animals', owner: 'public_land_id', column: 'animal_id' }],
  },
  weapon: { table: weaponTypes, huntColumn: 'weapon_type_id', harvestColumn: 'weapon_type_id', links: [] },
  county: {
    table: counties,
    huntColumn: null,
    harvestColumn: null,
    links: [
      { table: 'hunt_counties', owner: 'hunt_id', column: 'county_id' },
      { table: 'public_land_counties', owner: 'public_land_id', column: 'county_id' },
      { table: 'zone_map_counties', owner: 'zone_id', column: 'county_id' },
      { table: 'county_rut', owner: 'source_id', column: 'county_id' },
      { table: 'county_notices', owner: 'kind', column: 'county_id' },
      { table: 'county_harvest', owner: 'source_id', column: 'county_id' },
      { table: 'county_antlers', owner: 'record', column: 'county_id' },
      { table: 'deer_registry', owner: 'record', column: 'county_id' },
    ],
  },
  zone: {
    table: zones,
    huntColumn: null,
    harvestColumn: null,
    links: [{ table: 'public_land_zones', owner: 'public_land_id', column: 'zone_id' }],
  },
};

const id = (name: string): ReturnType<typeof sql.identifier> => sql.identifier(name);

export class SqliteLookupStore implements LookupStore {
  constructor(private readonly db: SqliteDb) {}

  list(kind: LookupKind): Promise<LookupEntry[]> {
    return settle(() => {
      const { table } = KINDS[kind];
      const usage = usageCounts(this.db, kind);
      return this.db
        .select({ id: table.id, name: table.name })
        .from(table)
        .orderBy(asc(sql`lower(${table.name})`))
        .all()
        .map((row) => withUsage(row, usage));
    });
  }

  create(kind: LookupKind, name: string, actor: AuditActor): Promise<LookupEntry> {
    return settle(() =>
      this.db.transaction((tx) => {
        const { table } = KINDS[kind];
        const clean = cleanName(name);
        assertNameFree(tx, kind, clean, null);
        const row = tx.insert(table).values({ name: clean }).returning({ id: table.id, name: table.name }).get();
        const entry = { ...row, hunts: 0, publicLands: 0 };
        recordAuditTx(tx, { actor, action: `${kind}.create`, entity: kind, entityId: String(row.id), after: entry });
        return entry;
      }),
    );
  }

  rename(kind: LookupKind, entryId: number, name: string, actor: AuditActor): Promise<LookupEntry> {
    return settle(() =>
      this.db.transaction((tx) => {
        const { table } = KINDS[kind];
        const before = mustGet(tx, kind, entryId);
        const clean = cleanName(name);
        assertNameFree(tx, kind, clean, entryId);
        tx.update(table).set({ name: clean }).where(eq(table.id, entryId)).run();
        const after = mustGet(tx, kind, entryId);
        recordAuditTx(tx, { actor, action: `${kind}.rename`, entity: kind, entityId: String(entryId), before, after });
        return after;
      }),
    );
  }

  merge(kind: LookupKind, entryId: number, intoId: number, actor: AuditActor): Promise<LookupEntry> {
    return settle(() =>
      this.db.transaction((tx) => {
        if (entryId === intoId) throw new ValidationError('Choose a different entry to merge into');
        const spec = KINDS[kind];
        const from = mustGet(tx, kind, entryId);
        const into = mustGet(tx, kind, intoId);

        if (spec.huntColumn) {
          const column = id(spec.huntColumn);
          // Hunts change, so anyone editing one must reload it first.
          tx.run(sql`UPDATE hunts SET ${column} = ${intoId}, version = version + 1 WHERE ${column} = ${entryId}`);
        }
        if (spec.harvestColumn) {
          const column = id(spec.harvestColumn);
          tx.run(sql`UPDATE harvest_stats SET ${column} = ${intoId} WHERE ${column} = ${entryId}`);
        }
        for (const link of spec.links) {
          const [table, owner, column] = [id(link.table), id(link.owner), id(link.column)];
          if (link.owner === 'hunt_id') {
            tx.run(
              sql`UPDATE hunts SET version = version + 1 WHERE id IN (SELECT hunt_id FROM ${table} WHERE ${column} = ${entryId})`,
            );
          }
          if (link.owner === 'source_id' || link.owner === 'kind' || link.owner === 'record') {
            tx.run(sql`UPDATE OR IGNORE ${table} SET ${column} = ${intoId} WHERE ${column} = ${entryId}`);
          } else {
            tx.run(
              sql`INSERT OR IGNORE INTO ${table} (${owner}, ${column}) SELECT ${owner}, ${intoId} FROM ${table} WHERE ${column} = ${entryId}`,
            );
          }
          tx.run(sql`DELETE FROM ${table} WHERE ${column} = ${entryId}`);
        }
        tx.delete(spec.table).where(eq(spec.table.id, entryId)).run();

        const after = mustGet(tx, kind, intoId);
        recordAuditTx(tx, {
          actor,
          action: `${kind}.merge`,
          entity: kind,
          entityId: String(entryId),
          before: { merged: from, into },
          after,
        });
        return after;
      }),
    );
  }

  remove(kind: LookupKind, entryId: number, actor: AuditActor): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const { table, harvestColumn, links } = KINDS[kind];
        const before = mustGet(tx, kind, entryId);
        if (before.hunts > 0 || before.publicLands > 0) {
          throw new ConflictError(
            `"${before.name}" is used by ${String(before.hunts)} hunts and ${String(before.publicLands)} public lands; merge it into another entry instead`,
          );
        }
        if (harvestColumn) {
          const stats = tx.get<{ n: number } | undefined>(
            sql`SELECT count(*) AS n FROM harvest_stats WHERE ${id(harvestColumn)} = ${entryId}`,
          );
          const used = stats?.n ?? 0;
          if (used > 0) {
            throw new ConflictError(
              `"${before.name}" is used by ${String(used)} harvest statistics; merge it into another entry instead`,
            );
          }
        }
        for (const link of links) {
          const use = BLOCKING_USE[link.owner];
          if (!use) continue;
          const found = tx.get<{ n: number } | undefined>(
            sql`SELECT count(*) AS n FROM ${id(link.table)} WHERE ${id(link.column)} = ${entryId}`,
          );
          const n = found?.n ?? 0;
          if (n > 0) {
            throw new ConflictError(
              `"${before.name}" is used by ${String(n)} ${use}; merge it into another entry instead`,
            );
          }
        }
        tx.delete(table).where(eq(table.id, entryId)).run();
        recordAuditTx(tx, { actor, action: `${kind}.delete`, entity: kind, entityId: String(entryId), before });
      });
    });
  }
}

type Usage = ReadonlyMap<number, { hunts: number; publicLands: number }>;

/** Entry id → how many hunts and public lands use it. */
function usageCounts(db: SqliteDb | SqliteTx, kind: LookupKind, only?: number): Usage {
  const spec = KINDS[kind];
  const out = new Map<number, { hunts: number; publicLands: number }>();
  const add = (rows: { id: number; n: number }[], field: 'hunts' | 'publicLands'): void => {
    for (const { id: entry, n } of rows) {
      const current = out.get(entry) ?? { hunts: 0, publicLands: 0 };
      current[field] += n;
      out.set(entry, current);
    }
  };
  const count = (table: string, column: string): { id: number; n: number }[] => {
    const where = only === undefined ? sql`` : sql`WHERE ${id(column)} = ${only}`;
    return db.all<{ id: number; n: number }>(
      sql`SELECT ${id(column)} AS id, count(*) AS n FROM ${id(table)} ${where} GROUP BY ${id(column)}`,
    );
  };
  if (spec.huntColumn) add(count('hunts', spec.huntColumn), 'hunts');
  for (const link of spec.links) {
    if (BLOCKING_USE[link.owner]) continue;
    add(count(link.table, link.column), link.owner === 'hunt_id' ? 'hunts' : 'publicLands');
  }
  return out;
}

function withUsage(row: { id: number; name: string }, usage: Usage): LookupEntry {
  const counts = usage.get(row.id);
  return { id: row.id, name: row.name, hunts: counts?.hunts ?? 0, publicLands: counts?.publicLands ?? 0 };
}

function mustGet(tx: SqliteTx, kind: LookupKind, entryId: number): LookupEntry {
  const { table } = KINDS[kind];
  const row = tx.select({ id: table.id, name: table.name }).from(table).where(eq(table.id, entryId)).get();
  if (!row) throw new NotFoundError(`No ${kind} ${String(entryId)}`);
  return withUsage(row, usageCounts(tx, kind, entryId));
}

function cleanName(name: string): string {
  const clean = name.trim().replace(/\s+/g, ' ');
  if (clean === '') throw new ValidationError('Enter a name');
  return clean;
}

/** Names are unique ignoring case, so "Feral hog" can't sit beside "Feral Hog". */
function assertNameFree(tx: SqliteTx, kind: LookupKind, name: string, exceptId: number | null): void {
  const { table } = KINDS[kind];
  const clash = tx
    .select({ id: table.id, name: table.name })
    .from(table)
    .where(sql`lower(${table.name}) = ${name.toLowerCase()}`)
    .all()
    .find((r) => r.id !== exceptId);
  if (clash) throw new ConflictError(`"${clash.name}" already exists; merge into it instead`);
}
