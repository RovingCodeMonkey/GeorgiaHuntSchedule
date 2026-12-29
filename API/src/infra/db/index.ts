import { existsSync } from 'node:fs';
import { SqliteDataLoadStore } from './sqlite/data-load-store.js';
import { SqliteSourceCheckStore } from './sqlite/source-check-store.js';
import { SqlitePlaceAliasStore } from './sqlite/place-alias-store.js';
import { SqliteLandChangeStore } from './sqlite/land-change-store.js';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import type { BackupConfig } from '../../config/env.js';
import { ConfigError } from '../../domain/errors.js';
import type { Stores } from '../../domain/stores.js';
import * as authSchema from './sqlite/auth-schema.js';
import { SqliteAuditStore } from './sqlite/audit-store.js';
import { SqliteAssistantStore } from './sqlite/assistant-store.js';
import { SqliteDeviceStore } from './sqlite/device-store.js';
import { SqliteHomeShortcutStore } from './sqlite/home-shortcut-store.js';
import { SqliteHarvestStatStore } from './sqlite/harvest-stat-store.js';
import { SqliteJobStore } from './sqlite/job-store.js';
import { backupSqlite } from './sqlite/backup.js';
import { atomically, openSqlite } from './sqlite/client.js';
import { SqliteFriendStore } from './sqlite/friend-store.js';
import { SqliteLimitStore } from './sqlite/limit-store.js';
import { SqliteHuntInviteStore } from './sqlite/hunt-invite-store.js';
import { SqliteOutboxStore, SqliteTripDueStore } from './sqlite/outbox-store.js';
import { SqliteTripFollowerStore } from './sqlite/trip-follower-store.js';
import { SqliteNearbyStore } from './sqlite/nearby-store.js';
import { SqliteTripReportStore } from './sqlite/trip-report-store.js';
import { SqliteTripStore } from './sqlite/trip-store.js';
import { SqliteHuntMarkStore } from './sqlite/hunt-mark-store.js';
import { SqliteFreeDayStore } from './sqlite/free-days-store.js';
import { SqliteSavedSearchStore } from './sqlite/saved-search-store.js';
import { SqliteHuntStore } from './sqlite/hunt-store.js';
import { SqliteLookupStore } from './sqlite/lookup-store.js';
import { SqlitePublicLandStore } from './sqlite/public-land-store.js';
import { SqliteAreaHarvestStore } from './sqlite/area-harvest-store.js';
import { SqliteDnrInfoStore } from './sqlite/dnr-info-store.js';
import { SqliteCorpsStore } from './sqlite/corps-store.js';
import { SqliteFeralHogStore } from './sqlite/feral-hog-store.js';
import { SqliteMastStore } from './sqlite/mast-store.js';
import { SqliteLandOutlineStore } from './sqlite/land-outline-store.js';
import { SqliteBookletStore } from './sqlite/booklet-store.js';
import { SqliteCountyNoticeStore } from './sqlite/notice-store.js';
import { SqliteRutStore } from './sqlite/rut-store.js';
import { SqliteAntlerStore } from './sqlite/antler-store.js';
import { SqliteZoneMapStore } from './sqlite/zone-map-store.js';
import { DataVersion } from './sqlite/data-version.js';
import { clearExpiredSignIns } from './sqlite/expired-sign-ins.js';
import { databaseHealth, markAlive } from './sqlite/health.js';
import { settle } from './sqlite/lookups.js';
import { userBootstrap } from './sqlite/user-bootstrap.js';

/** Better Auth's database adapter, bound to the same connection as the stores. */
export type AuthDatabase = ReturnType<typeof drizzleAdapter>;

export interface Database {
  readonly stores: Stores;
  /** For `infra/auth` only: services never see it. */
  readonly authDatabase: AuthDatabase;
}

/**
 * Opens the configured database and returns its stores plus the auth adapter.
 * `sqlite:<path>` (or `sqlite::memory:`) is the only scheme today; another
 * dialect is a new branch here plus its own `infra/db/<dialect>` folder.
 */
const DEFAULT_BACKUP: BackupConfig = { dir: null, keep: 20 };

export interface OpenDatabaseOptions {
  /**
   * Refuse a database file that doesn't exist yet rather than create an empty one (`REQUIRE_EXISTING_DB`): a
   * server whose restore failed must not serve an empty site.
   */
  readonly requireExisting?: boolean;
}

export function openDatabase(
  databaseUrl: string,
  backup: BackupConfig = DEFAULT_BACKUP,
  options: OpenDatabaseOptions = {},
): Database {
  const match = /^sqlite:(.+)$/.exec(databaseUrl);
  if (!match?.[1]) {
    throw new ConfigError(`Unsupported DATABASE_URL "${databaseUrl}" (expected sqlite:<path>)`);
  }
  const databasePath = match[1];
  if (options.requireExisting === true && databasePath !== ':memory:' && !existsSync(databasePath)) {
    throw new ConfigError(
      `No database at ${databasePath}, and REQUIRE_EXISTING_DB is on: restore it first (an empty one is never created)`,
    );
  }
  const connection = openSqlite(databasePath);
  const publicLands = new SqlitePublicLandStore(connection.db);
  const dataVersion = new DataVersion(connection.sqlite, () => {
    publicLands.invalidateGeometryCache();
  });
  return {
    stores: {
      dataLoads: new SqliteDataLoadStore(connection.db),
      sourceChecks: new SqliteSourceCheckStore(connection.db),
      aliases: new SqlitePlaceAliasStore(connection.db),
      landChanges: new SqliteLandChangeStore(connection.db),
      hunts: new SqliteHuntStore(connection.db),
      dnrInfo: new SqliteDnrInfoStore(connection.db),
      feralHogs: new SqliteFeralHogStore(connection.db),
      corps: new SqliteCorpsStore(connection.db),
      mast: new SqliteMastStore(connection.db),
      outlines: new SqliteLandOutlineStore(connection.db, () => {
        publicLands.invalidateGeometryCache();
      }),
      booklet: new SqliteBookletStore(connection.db),
      limits: new SqliteLimitStore(connection.db),
      marks: new SqliteHuntMarkStore(connection.db),
      savedSearches: new SqliteSavedSearchStore(connection.db),
      freeDays: new SqliteFreeDayStore(connection.db),
      friends: new SqliteFriendStore(connection.db),
      invites: new SqliteHuntInviteStore(connection.db),
      trips: new SqliteTripStore(connection.db),
      reports: new SqliteTripReportStore(connection.db),
      nearby: new SqliteNearbyStore(connection.db),
      followers: new SqliteTripFollowerStore(connection.db),
      tripDue: new SqliteTripDueStore(connection.db),
      outbox: new SqliteOutboxStore(connection.db),
      devices: new SqliteDeviceStore(connection.db),
      homeShortcuts: new SqliteHomeShortcutStore(connection.db),
      zoneMaps: new SqliteZoneMapStore(connection.db),
      rut: new SqliteRutStore(connection.db),
      antlers: new SqliteAntlerStore(connection.db),
      notices: new SqliteCountyNoticeStore(connection.db),
      areaHarvest: new SqliteAreaHarvestStore(connection.db),
      harvestStats: new SqliteHarvestStatStore(connection.db),
      publicLands,
      lookups: new SqliteLookupStore(connection.db),
      audit: new SqliteAuditStore(connection.db),
      assistants: new SqliteAssistantStore(connection.db),
      jobs: new SqliteJobStore(connection.db),
      atomically: (work) => atomically(connection.sqlite, work),
      userBootstrap: (userId, today, startsBy) =>
        settle(() => userBootstrap(connection.db, userId, today, startsBy ?? today)),
      clearExpiredSignIns: (now) => settle(() => clearExpiredSignIns(connection.db, now)),
      backup: (reason) => backupSqlite(connection.sqlite, { databasePath, ...backup }, reason),
      dataVersion: () => settle(() => dataVersion.read()),
      renewDataVersion: () =>
        settle(() => {
          dataVersion.renew();
        }),
      health: () => settle(() => databaseHealth(connection.sqlite)),
      markAlive: (at) =>
        settle(() => {
          markAlive(connection.sqlite, at);
        }),
      close: () => {
        connection.close();
        return Promise.resolve();
      },
    },
    // better-sqlite3 is synchronous, so Better Auth's multi-step writes can't use an async
    // transaction; each statement is still atomic.
    authDatabase: drizzleAdapter(connection.db, { provider: 'sqlite', schema: authSchema }),
  };
}

/** The stores alone (CLIs and tests that don't need sign-in). */
export function createStores(databaseUrl: string, backup?: BackupConfig, options?: OpenDatabaseOptions): Stores {
  return openDatabase(databaseUrl, backup, options).stores;
}
