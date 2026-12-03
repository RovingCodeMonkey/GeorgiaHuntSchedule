/** Composition root shared by the server and the CLIs. */
import type { AppConfig } from './config/env.js';
import type { BookletProfile } from './config/profile.js';
import type { Stores } from './domain/stores.js';
import { readLocationsFile } from './infra/data/locations-file.js';
import { seedFiles } from './infra/data/seed-files.js';
import { zoneMapSeedFiles } from './infra/data/zone-map-files.js';
import { createAuthService, type AuthService } from './infra/auth/index.js';
import { openDatabase } from './infra/db/index.js';
import { createMailer } from './infra/mail/index.js';
import type { Logger } from './lib/logger.js';
import { seedPublicLandsIfEmpty } from './services/public-lands.js';
import { seedMissingSeasons, seedMissingZoneMaps } from './services/seed.js';
import { zoneMapKinds } from './services/zone-map.js';

/**
 * Opens the database (migrating it), seeds public lands from the locations CSV on first run,
 * then loads any committed hunt year and zone map (SEED_DIR) the database doesn't have yet.
 */
export async function openStores(config: AppConfig, profile: BookletProfile, logger: Logger): Promise<Stores> {
  return (await openServices(config, profile, logger)).stores;
}

export interface Services {
  readonly stores: Stores;
  /** null when sign-in is off (BETTER_AUTH_SECRET unset). */
  readonly auth: AuthService | null;
}

/** The stores (seeded as in `openStores`) plus sign-in over the same database connection. */
export async function openServices(config: AppConfig, profile: BookletProfile, logger: Logger): Promise<Services> {
  const { stores, authDatabase } = openDatabase(config.databaseUrl, config.backup);
  try {
    await seedPublicLandsIfEmpty(
      stores.publicLands,
      () => readLocationsFile(config.locationsCsvPath, logger),
      profile,
      logger,
    );
    await seedMissingSeasons(stores, seedFiles(config.seedDir), logger);
    await seedMissingZoneMaps(
      stores,
      zoneMapSeedFiles(config.seedDir),
      zoneMapKinds(profile).map((k) => k.id),
      logger,
    );
    const auth =
      config.auth &&
      createAuthService({
        config: config.auth,
        database: authDatabase,
        mailer: createMailer(config.auth, logger),
        audit: stores.audit,
        logger,
      });
    return { stores, auth };
  } catch (err) {
    await stores.close();
    throw err;
  }
}
