/** Composition root shared by the server and the CLIs. */
import { antlersSeedFiles, deerRegistrySeedFiles } from './infra/data/antler-files.js';
import { refreshAntlerEstimates } from './services/antlers.js';
import type { AppConfig } from './config/env.js';
import type { BookletProfile } from './config/profile.js';
import type { Pusher } from './domain/push.js';
import type { Stores } from './domain/stores.js';
import { harvestSeedFiles } from './infra/data/harvest-seed-files.js';
import { readLocationsFile } from './infra/data/locations-file.js';
import { bearHarvestSeedFiles } from './infra/data/bear-harvest-files.js';
import { corpsAreasSeedFiles } from './infra/data/corps-area-files.js';
import { corpsLandsSeedFiles } from './infra/data/corps-files.js';
import { countyNoticeSeedFiles } from './infra/data/notice-files.js';
import { rutSeedFiles } from './infra/data/rut-files.js';
import { feralHogSeedFiles } from './infra/data/feral-hog-files.js';
import { landChangeSeedFiles } from './infra/data/land-change-files.js';
import { seedFiles } from './infra/data/seed-files.js';
import { turkeySeedFiles } from './infra/data/turkey-files.js';
import { wmaInfoSeedFiles } from './infra/data/wma-info-files.js';
import { mastSeedFiles } from './infra/data/mast-files.js';
import { landAreasSeedFiles } from './infra/data/land-area-files.js';
import { landShapesSeedFiles } from './infra/data/land-shape-files.js';
import { publicLandsSeedFiles } from './infra/data/public-land-files.js';
import { readCountyNames, readCountyShapes, zoneMapSeedFiles } from './infra/data/zone-map-files.js';
import { createAuthService, type AuthService } from './infra/auth/index.js';
import { openDatabase } from './infra/db/index.js';
import { createMailer } from './infra/mail/index.js';
import { noticeLinks, tripNoticeEmail } from './infra/mail/trip-notices.js';
import { createPusher } from './infra/push/index.js';
import { noticeTexts } from './infra/push/notice-texts.js';
import { outboxSender, type OutboxSender } from './services/notices/outbox.js';
import type { Logger } from './lib/logger.js';
import { seedCountyAreas } from './services/area-harvest.js';
import { syncHuntLandLinks } from './services/hunt-land-links.js';
import { seedPublicLands } from './services/public-lands.js';
import { seedBooklets } from './services/booklet.js';
import { bookletSeedFiles } from './infra/data/booklet-files.js';
import { seedLandEcoregions } from './services/mast.js';
import { syncCorps } from './services/corps.js';
import { syncFeralHogs } from './services/feral-hogs.js';
import { syncLandChanges } from './services/land-changes.js';
import { seedMissingSeasons, seedMissingZoneMaps } from './services/seed.js';
import { zoneMapKinds } from './services/zone-map.js';
import type { SourceProbes } from './domain/data-checks.js';
import type { SourceArchive } from './domain/data-sources.js';
import type { TurkeySource } from './domain/county-harvest.js';
import type { LandOutlineSource } from './domain/land-outlines.js';
import type { WmaInfoSource } from './domain/wma-info.js';
import type { HarvestSource } from './domain/harvest.js';
import { pruneLoads, syncSeedLoads } from './services/data-sources/loads.js';
import type { DataSourceDeps } from './services/data-sources/types.js';
import type { StaffJobs } from './services/jobs.js';

/** What the data-source adapters need, from the config (the server, CLIs and start-up). */
export function dataSourceDeps(parts: {
  readonly config: AppConfig;
  readonly profile: BookletProfile;
  readonly logger: Logger;
  readonly stores: Stores;
  readonly harvestSource: HarvestSource | null;
  /** DNR's turkey layers (null: fetches off, or start-up, which only reads seed files). */
  readonly turkeySource: TurkeySource | null;
  /** DNR's property layer (null: fetches off, or start-up). */
  readonly wmaInfoSource: WmaInfoSource | null;
  /** DNR's hunting map, its 2018 layer and PAD-US (null: fetches off, or start-up). */
  readonly landOutlineSource: LandOutlineSource | null;
  /** Matches fetched outlines and reads uploaded PDFs off the main thread (the server only). */
  readonly jobs?: Pick<StaffJobs, 'buildOutlines' | 'readPdf'> | null;
  readonly archive: SourceArchive | null;
  /** The daily check's requests (null: off). */
  readonly probes: SourceProbes | null;
}): DataSourceDeps {
  const { jobs } = parts;
  return {
    stores: parts.stores,
    profile: parts.profile,
    logger: parts.logger,
    harvestSource: parts.harvestSource,
    harvestSourceUrl: parts.config.harvestStats?.url ?? null,
    harvestSeeds: harvestSeedFiles(parts.config.seedDir),
    turkeySource: parts.turkeySource,
    turkeySeeds: turkeySeedFiles(parts.config.seedDir),
    wmaInfoSource: parts.wmaInfoSource,
    wmaInfoSeeds: wmaInfoSeedFiles(parts.config.seedDir),
    landOutlineSource: parts.landOutlineSource,
    buildOutlines: jobs ? (input) => jobs.buildOutlines(input) : null,
    readPdf: jobs ? (bytes) => jobs.readPdf(bytes) : null,
    landShapeSeeds: landShapesSeedFiles(parts.config.seedDir),
    landAreaSeeds: landAreasSeedFiles(parts.config.seedDir),
    rutSeeds: rutSeedFiles(parts.config.seedDir),
    mastSeeds: mastSeedFiles(parts.config.seedDir),
    bearSeeds: bearHarvestSeedFiles(parts.config.seedDir),
    noticeSeeds: countyNoticeSeedFiles(parts.config.seedDir),
    corpsSeeds: corpsLandsSeedFiles(parts.config.seedDir),
    corpsAreaSeeds: corpsAreasSeedFiles(parts.config.seedDir),
    antlerSeeds: antlersSeedFiles(parts.config.seedDir),
    deerRegistrySeeds: deerRegistrySeedFiles(parts.config.seedDir),
    countyNames: () => readCountyNames(parts.config.seedDir),
    countyOutlines: () => readCountyShapes(parts.config.seedDir),
    archive: parts.archive,
    probes: parts.probes,
  };
}

/**
 * Opens the database (migrating it), seeds public lands from the locations CSV on first run,
 * then loads any committed hunt year the database doesn't have yet or whose file changed (`seedMissingSeasons`),
 * any zone map (SEED_DIR) the database doesn't have yet, and the
 * data sources' seed files through the seed rule (harvest seasons, turkey springs, the rut map, the
 * county notices, the acorn surveys and DNR's bear summaries; see `syncSeedLoads`), and feral hog
 * marks with the hog rows they make (`syncFeralHogs`), the Corps lakes' rule-made hunts (`syncCorps`), and the
 * New and Expanded land flags (`syncLandChanges`).
 */
export async function openStores(config: AppConfig, profile: BookletProfile, logger: Logger): Promise<Stores> {
  return (await openServices(config, profile, logger)).stores;
}

export interface Services {
  readonly stores: Stores;
  /** null when sign-in is off (BETTER_AUTH_SECRET unset). */
  readonly auth: AuthService | null;
  /** Sends notifications to phones; null without VAPID keys. */
  readonly pusher: Pusher | null;
  /** Sends the notices about trips; only the server starts it (`startDueTimer`). Null when sign-in is off. */
  readonly sender: OutboxSender | null;
}

/** The stores (seeded as in `openStores`) plus sign-in over the same database connection. */
export async function openServices(config: AppConfig, profile: BookletProfile, logger: Logger): Promise<Services> {
  const { stores, authDatabase } = openDatabase(config.databaseUrl, config.backup, {
    requireExisting: config.requireExistingDb,
  });
  try {
    // The committed lands a database has never had (the locations file fills an empty one without it).
    await seedPublicLands(
      stores,
      publicLandsSeedFiles(config.seedDir),
      () => readLocationsFile(config.locationsCsvPath, logger),
      profile,
      logger,
    );
    const { seeded } = await seedMissingSeasons(stores, seedFiles(config.seedDir), logger);
    // The booklet's listings for each hunt year, when the committed file changed.
    await seedBooklets(stores, bookletSeedFiles(config.seedDir), logger);
    // Stored booklet rows follow a changed link rule once (a seed file loads only when missing or changed).
    const relinked = await syncHuntLandLinks(stores, profile, logger);
    await seedMissingZoneMaps(
      stores,
      zoneMapSeedFiles(config.seedDir),
      zoneMapKinds(profile).map((k) => k.id),
      logger,
    );
    // Data sources on the admin framework: committed seed files become loads (services/data-sources).
    const sourceDeps = dataSourceDeps({
      config,
      profile,
      logger,
      stores,
      harvestSource: null,
      turkeySource: null,
      wmaInfoSource: null,
      landOutlineSource: null,
      archive: null,
      probes: null,
    });
    await syncSeedLoads(sourceDeps);
    await pruneLoads(sourceDeps);
    const countyShapes = await readCountyShapes(config.seedDir);
    await seedCountyAreas(stores, countyShapes, logger);
    await seedLandEcoregions(stores, await mastSeedFiles(config.seedDir).ecoregions(), countyShapes, logger);
    // The app's own antler scores need county areas (seeded just above): written only when they change.
    const estimates = await refreshAntlerEstimates(stores, profile);
    if (estimates.changed) logger.info('computed antler estimates', estimates);
    // Feral hog rows: staff's marks from the seed file on a fresh database, then a rebuild when the
    // rule changed, marks were seeded, or hunt years were loaded or relinked to other lands.
    await syncFeralHogs(stores, profile.feralHogs, feralHogSeedFiles(config.seedDir), logger, [
      ...new Set([...seeded, ...relinked]),
    ]);
    // Corps hunts follow the statewide seasons: rebuilt when the rule changed or hunt years were
    // loaded or relinked (applying the project list rebuilds them too).
    await syncCorps(stores, profile.corps, logger, [...new Set([...seeded, ...relinked])]);
    // New and expanded land: staff's part from the seed file on a fresh database, then the rule.
    await syncLandChanges(stores, landChangeSeedFiles(config.seedDir), logger);
    if (!config.auth) return { stores, auth: null, pusher: null, sender: null };
    const mailer = createMailer(config.auth, logger);
    const auth = createAuthService({
      config: config.auth,
      database: authDatabase,
      mailer,
      audit: stores.audit,
      limits: stores.limits,
      trips: stores.trips,
      assistants: stores.assistants,
      assistantsEnabled: config.assistants,
      logger,
    });
    await warnUnreadableMfa(auth, logger);
    const links = noticeLinks(config.auth);
    const pusher = config.push && createPusher(config.push);
    const sender = outboxSender({
      outbox: stores.outbox,
      mailer,
      write: (facts, now) => tripNoticeEmail(facts, links, now),
      push: pusher && { pusher, write: noticeTexts(config.auth), devices: stores.devices },
      logger,
    });
    return { stores, auth, pusher, sender };
  } catch (err) {
    await stores.close();
    throw err;
  }
}

/**
 * Logs each account whose authenticator key this server's secrets can't decrypt (BETTER_AUTH_SECRET
 * changed after set-up): every code it enters would fail. Never stops the server.
 */
export async function warnUnreadableMfa(auth: AuthService, logger: Logger): Promise<void> {
  try {
    for (const email of await auth.unreadableMfa()) {
      logger.warn(
        'authenticator app unreadable: BETTER_AUTH_SECRET changed after it was set up. Put the old secret ' +
          'back, keep it and add the new one as BETTER_AUTH_SECRETS, or run npm run user:reset-mfa -- --email <email>',
        { email },
      );
    }
  } catch (error) {
    logger.warn('could not check authenticator apps', { error });
  }
}
