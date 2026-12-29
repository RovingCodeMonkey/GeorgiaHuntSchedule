/**
 * Storage ports. Services depend on these interfaces only; the database
 * dialect (SQLite today) lives behind them in `infra/db`. All methods are
 * async so a networked database can implement them without API changes.
 */
import type {
  AuditStore,
  DatabaseHealth,
  DataLoadStore,
  LimitStore,
  LookupStore,
  PlaceAliasStore,
  SourceCheckStore,
} from './admin.js';
import type { AssistantStore } from './assistants.js';
import type { DeviceStore } from './devices.js';
import type { HomeShortcutStore } from './home-shortcut.js';
import type { JobStore } from './jobs.js';
import type { AreaHarvestStore, AntlerStore, HarvestStatStore } from './harvest.js';
import type { BookletStore, CorpsStore, FeralHogStore, HuntStore } from './hunts.js';
import type {
  CountyNoticeStore,
  DnrInfoStore,
  LandChangeStore,
  LandOutlineStore,
  MastStore,
  PublicLandStore,
  RutStore,
  ZoneMapStore,
} from './lands.js';
import type {
  FreeDayStore,
  FriendStore,
  HuntInviteStore,
  HuntMarkStore,
  SavedSearchStore,
  UserBootstrap,
} from './social.js';
import type { NearbyStore, OutboxStore, TripDueStore, TripFollowerStore, TripReportStore, TripStore } from './trips.js';

export * from './admin.js';
export * from './assistants.js';
export * from './devices.js';
export * from './harvest.js';
export * from './home-shortcut.js';
export * from './hunts.js';
export * from './jobs.js';
export * from './lands.js';
export * from './social.js';
export * from './trips.js';

/** How many rows `clearExpiredSignIns` deleted. */
export interface ExpiredSignIns {
  readonly sessions: number;
  /** One-time links and codes, and trusted devices. */
  readonly verifications: number;
  readonly rateLimits: number;
}

/** All stores over one database connection. */
export interface Stores {
  readonly landChanges: LandChangeStore;
  readonly dataLoads: DataLoadStore;
  readonly corps: CorpsStore;
  readonly sourceChecks: SourceCheckStore;
  readonly aliases: PlaceAliasStore;
  readonly hunts: HuntStore;
  readonly feralHogs: FeralHogStore;
  readonly outlines: LandOutlineStore;
  readonly booklet: BookletStore;
  readonly dnrInfo: DnrInfoStore;
  readonly mast: MastStore;
  readonly limits: LimitStore;
  readonly marks: HuntMarkStore;
  readonly savedSearches: SavedSearchStore;
  readonly freeDays: FreeDayStore;
  readonly friends: FriendStore;
  readonly invites: HuntInviteStore;
  readonly trips: TripStore;
  readonly reports: TripReportStore;
  readonly nearby: NearbyStore;
  readonly followers: TripFollowerStore;
  readonly tripDue: TripDueStore;
  readonly outbox: OutboxStore;
  readonly devices: DeviceStore;
  readonly homeShortcuts: HomeShortcutStore;
  readonly zoneMaps: ZoneMapStore;
  readonly rut: RutStore;
  readonly antlers: AntlerStore;
  readonly notices: CountyNoticeStore;
  readonly areaHarvest: AreaHarvestStore;
  readonly harvestStats: HarvestStatStore;
  readonly publicLands: PublicLandStore;
  readonly lookups: LookupStore;
  readonly audit: AuditStore;
  readonly assistants: AssistantStore;
  readonly jobs: JobStore;
  /**
   * Everything `work` writes through these stores is stored together, or none of it when it throws or the program ends. Only
   * where nobody else uses this connection meanwhile (a command, or a job's own thread): `work` awaits, so another request's
   * writes would join in. Nothing slow belongs inside: every other connection's writes wait for it.
   */
  atomically<T>(work: () => Promise<T>): Promise<T>;
  /**
   * Everything a page load asks about the signed-in user, in one call that reads their settings once. A trip that starts
   * by `startsBy` (absent = today) is on already.
   */
  userBootstrap(userId: string, today: string, startsBy?: string): Promise<UserBootstrap>;
  /**
   * Copies the whole database (consistently, while in use) into the backup folder and prunes old
   * copies. Returns the file written, or null when there is nothing to keep (an in-memory database).
   * `reason` becomes part of the file name, e.g. "before-import".
   */
  backup(reason: string): Promise<string | null>;
  /**
   * A random token that every write to the data behind the public pages replaces, whoever made it (staff, start-up, a
   * CLI, another process). Accounts, marks, trips and staff bookkeeping don't change it. Cheap enough for every request.
   */
  dataVersion(): Promise<string>;
  /**
   * Replaces that token without a change to the data, once per server start (`index.ts`): public answers also hold
   * settings and are worked out by code, and both change only with a restart. Browsers keep them until the token changes.
   */
  renewDataVersion(): Promise<void>;
  /**
   * Proves the database answers (for GET /health); rejects when it doesn't. Returns the newest
   * applied migration's time, so a deploy can tell its migrations ran.
   */
  health(): Promise<DatabaseHealth>;
  /**
   * Writes the time into the database file itself, so a copy of it says how recent it is (`services/heartbeat.ts`).
   * Not a change to the data: `dataVersion` stays as it is.
   */
  markAlive(at: Date): Promise<void>;
  /** Deletes sign-ins, links and codes that ran out before `now`, and sign-in limit counts nobody needs any more. */
  clearExpiredSignIns(now: Date): Promise<ExpiredSignIns>;
  close(): Promise<void>;
}
