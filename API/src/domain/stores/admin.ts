/**
 * Storage ports for staff bookkeeping, lookup lists, data sources, aliases, limits, and database health.
 */
import type { ClashChoices } from '../antlers.js';
import type { SourceCheck } from '../data-checks.js';
import type {
  DataLoadSummary,
  LoadPreview,
  NewDataLoad,
  PlaceAlias,
  SourceKey,
  StoredDataLoad,
} from '../data-sources.js';

// ---------------------------------------------------------------------------
// Lookup lists
// ---------------------------------------------------------------------------

/**
 * Lookup lists staff can edit. Specification tags are not among them: they are a fixed
 * vocabulary in code (`SpecificationTagSchema`) that the parser and search depend on.
 */
export const LOOKUP_KINDS = ['animal', 'weapon', 'county', 'zone'] as const;
export type LookupKind = (typeof LOOKUP_KINDS)[number];

export interface LookupEntry {
  readonly id: number;
  readonly name: string;
  /** Hunts using it. */
  readonly hunts: number;
  /** Public lands using it (counties, zones, generally available animals). */
  readonly publicLands: number;
}

export interface LookupStore {
  /** Every entry, by name. */
  list(kind: LookupKind): Promise<LookupEntry[]>;
  /** ConflictError when the name exists (case-insensitive). */
  create(kind: LookupKind, name: string, actor: AuditActor): Promise<LookupEntry>;
  /** Renames everywhere it is used. ConflictError when another entry has the name. */
  rename(kind: LookupKind, id: number, name: string, actor: AuditActor): Promise<LookupEntry>;
  /** Moves every use of `id` onto `intoId`, then deletes `id` (two spellings of one thing). */
  merge(kind: LookupKind, id: number, intoId: number, actor: AuditActor): Promise<LookupEntry>;
  /** ConflictError while anything uses it (merge it instead). */
  remove(kind: LookupKind, id: number, actor: AuditActor): Promise<void>;
}

// ---------------------------------------------------------------------------
// Audit log
// ---------------------------------------------------------------------------

/** Who made a change and in which request. */
export interface AuditActor {
  readonly userId: string | null;
  /** Human-readable: their email at the time. Kept after a staff member's account is deleted; a user's becomes `DELETED_USER`. */
  readonly label: string | null;
  readonly requestId: string | null;
}

/**
 * What an audit entry is about. Typed so a new writer can't invent a spelling the admin audit
 * page's filter and links don't know (land changes once wrote 'public_land').
 */
export const AUDIT_ENTITIES = [
  'hunt',
  'publicLand',
  'user',
  'import',
  'booklet',
  'data_load',
  'place_alias',
  'harvest',
  'report',
  ...LOOKUP_KINDS,
] as const;
export type AuditEntity = (typeof AUDIT_ENTITIES)[number];

/** Spellings older databases hold, read as today's (no migration rewrites the append-only log). */
export const LEGACY_AUDIT_ENTITIES: Readonly<Record<string, AuditEntity>> = { public_land: 'publicLand' };

export interface AuditEntryInput {
  readonly actor: AuditActor;
  /** "<entity>.<verb>", e.g. "user.invite", "hunt.update". */
  readonly action: string;
  readonly entity: AuditEntity;
  readonly entityId: string | null;
  /** JSON-serialisable snapshots; secrets must never be included. */
  readonly before?: unknown;
  readonly after?: unknown;
}

export interface AuditEntry {
  readonly id: number;
  /** ISO timestamp. */
  readonly at: string;
  readonly actorUserId: string | null;
  readonly actorLabel: string | null;
  readonly action: string;
  readonly entity: string;
  readonly entityId: string | null;
  readonly before: unknown;
  readonly after: unknown;
  readonly requestId: string | null;
}

export interface AuditQuery {
  readonly entity?: string;
  readonly entityId?: string;
  readonly actorUserId?: string;
  readonly limit?: number;
  readonly offset?: number;
}

/** What stands in an entry for the email and name of someone whose account was deleted. */
export const DELETED_USER = 'deleted user';

/** Append-only, with two exceptions for the privacy of people who aren't staff: `recordDeletedUser` and `deleteOldSignIns`. */
export interface AuditStore {
  record(entry: AuditEntryInput): Promise<void>;
  /**
   * Writes the entry about a deleted account, and in the same transaction takes that person's email, name and any reason
   * staff typed out of every entry. The entries of someone who is or ever was staff stay as they are.
   */
  recordDeletedUser(entry: AuditEntryInput & { readonly entity: 'user'; readonly entityId: string }): Promise<void>;
  /** Deletes the sign-ins from before `before`, but for those of people who are or ever were staff. Returns how many. */
  deleteOldSignIns(before: Date): Promise<number>;
  /** Newest first. */
  list(query?: AuditQuery): Promise<{ readonly total: number; readonly entries: AuditEntry[] }>;
}

/**
 * Counts for limits that must survive a restart: windows of an hour or more (daily invite caps,
 * once-a-day emails). Shorter limits stay in memory (`http/middleware/rate-limit.ts`).
 */
export interface LimitStore {
  /**
   * Counts one hit for `key` when fewer than `max` hits fell in the last `windowMs` and returns 0;
   * otherwise counts nothing and returns the milliseconds until the oldest of them leaves the window.
   */
  hit(key: string, max: number, windowMs: number, now?: number): Promise<number>;
}

// ---------------------------------------------------------------------------
// Data sources (domain/data-sources.ts)
// ---------------------------------------------------------------------------

/** Loads of every data source: staged, applied, discarded or superseded. */
export interface DataLoadStore {
  /**
   * Stores a load. One stored `applied` (a seed load) supersedes the source's applied load for that
   * season in the same transaction. Audited as `data.stage` unless it came from a seed file.
   */
  create(load: NewDataLoad, actor: AuditActor): Promise<StoredDataLoad>;
  get(id: number): Promise<StoredDataLoad | null>;
  /** A source's loads, newest first. */
  list(sourceKey: SourceKey, options: { readonly season?: number; readonly limit: number }): Promise<DataLoadSummary[]>;
  /** The applied load of a source and season (`null` for a source without seasons). */
  current(sourceKey: SourceKey, season: number | null): Promise<StoredDataLoad | null>;
  /** Every source's latest applied load, and how many staged loads wait per source. */
  overview(): Promise<{
    readonly lastApplied: ReadonlyMap<SourceKey, DataLoadSummary>;
    readonly staged: ReadonlyMap<SourceKey, number>;
  }>;
  /** Whether a load of this source and season already has this input (any status still kept). */
  hasInput(sourceKey: SourceKey, season: number | null, inputSha256: string): Promise<boolean>;
  /** Replaces a staged load's preview and the applied load it was computed against. ConflictError if not staged. */
  updatePreview(id: number, preview: LoadPreview, baseLoadId: number | null): Promise<StoredDataLoad>;
  /** Adds staff's answers to a staged load's clashes (replacing earlier answers for the same lands). ConflictError if not staged. */
  saveChoices(id: number, choices: ClashChoices): Promise<StoredDataLoad>;
  /**
   * Marks a staged load applied and the source's earlier applied load (same season) superseded, and
   * records `data.apply` with the counts. ConflictError when it isn't staged or another load was
   * applied since its preview (`baseLoadId`).
   */
  markApplied(id: number, actor: AuditActor): Promise<StoredDataLoad>;
  /** Discards a staged load (audited `data.discard`). ConflictError if not staged. */
  discard(id: number, actor: AuditActor): Promise<StoredDataLoad>;
  /** Deletes staged and discarded loads created before `before` (ISO). Returns how many. */
  prune(before: string): Promise<number>;
}

/** The daily check's state per source (`source_checks`): housekeeping, not audited. */
export interface SourceCheckStore {
  get(sourceKey: SourceKey): Promise<SourceCheck | null>;
  list(): Promise<SourceCheck[]>;
  /** Inserts or replaces the source's row. */
  save(check: SourceCheck): Promise<void>;
}

export interface PlaceAliasWrite {
  /** `areaKey` of the source's spelling. */
  readonly sourceKey: string;
  readonly sourceName: string;
  readonly publicLandId: number | null;
  readonly locationName: string | null;
  readonly ignore: boolean;
}

/** Staff-kept spellings of places (`place_aliases`). Versioned and audited (`alias.*`). */
export interface PlaceAliasStore {
  /** Every alias, by source name. */
  list(): Promise<PlaceAlias[]>;
  /** ConflictError when the spelling already has an alias; NotFoundError for an unknown land. */
  create(input: PlaceAliasWrite, actor: AuditActor): Promise<PlaceAlias>;
  update(id: number, expectedVersion: number, input: PlaceAliasWrite, actor: AuditActor): Promise<PlaceAlias>;
  delete(id: number, expectedVersion: number, actor: AuditActor): Promise<void>;
}

export interface DatabaseHealth {
  /** ISO time of the newest applied migration (its journal time), or null when none is recorded. */
  readonly latestMigrationAt: string | null;
}
