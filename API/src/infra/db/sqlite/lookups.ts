import { inArray } from 'drizzle-orm';
import { LocationTypeSchema, type LocationType } from '../../../domain/hunt.js';
import type { SqliteDb } from './client.js';
import type { animals, counties, specifications, weaponTypes, zones } from './schema.js';

/** A transaction handle (same query API as the database). */
export type SqliteTx = Parameters<Parameters<SqliteDb['transaction']>[0]>[0];

/** Lookup tables: an id plus a unique name. */
export type LookupTable = typeof animals | typeof weaponTypes | typeof counties | typeof specifications | typeof zones;

/** Maximum bound parameters per IN (...) list; well under SQLite's limit. */
const IN_CHUNK = 500;

/** Ensures every name exists in a lookup table and returns name → id. */
export function lookupIds(tx: SqliteTx, table: LookupTable, names: Iterable<string>): Map<string, number> {
  const unique = [...new Set([...names].map((n) => n.trim()).filter(Boolean))];
  const ids = new Map<string, number>();
  for (const part of chunks(unique, IN_CHUNK)) {
    tx.insert(table)
      .values(part.map((name) => ({ name })))
      .onConflictDoNothing()
      .run();
    for (const row of tx
      .select({ id: table.id, name: table.name })
      .from(table)
      .where(inArray(table.name, part))
      .all()) {
      ids.set(row.name, row.id);
    }
  }
  return ids;
}

/** Map lookup that fails loudly: ids come from `lookupIds` for the same names. */
export function idOf(ids: ReadonlyMap<string, number>, name: string): number {
  const id = ids.get(name.trim());
  if (id === undefined) throw new Error(`Lookup id missing for "${name}"`);
  return id;
}

export function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Runs synchronous driver work and surfaces it through the async store contract. */
export function settle<T>(work: () => T): Promise<T> {
  try {
    return Promise.resolve(work());
  } catch (err) {
    return Promise.reject(err instanceof Error ? err : new Error(String(err)));
  }
}

/** A stored `location_type` (free text in SQLite) as the domain's type; anything unknown reads as null. */
export function toLocationType(value: string | null): LocationType | null {
  const parsed = LocationTypeSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export { IN_CHUNK };
