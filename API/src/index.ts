import 'dotenv/config';
import type { Server } from 'node:http';
import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { georgiaProfile } from './config/profiles/georgia.js';
import { ConfigError } from './domain/errors.js';
import { dataSourceDeps, openServices } from './bootstrap.js';
import { HttpSourceProbes } from './infra/data-checks/http-probes.js';
import { folderJobFiles, jobFilesDir } from './infra/data/job-files.js';
import { createSourceArchive } from './infra/data/source-archive.js';
import { canvasSharePictures } from './infra/share-pictures.js';
import {
  createArcgisClient,
  createHarvestSource,
  createTurkeySource,
  createLandOutlineSource,
  createWmaInfoSource,
} from './infra/harvest/index.js';
import { createLlmProvider } from './infra/llm/index.js';
import { ExportPool } from './infra/workers/export-pool.js';
import { JobThread } from './infra/workers/job-thread.js';
import { createLogger } from './lib/logger.js';
import { watchParent } from './lib/parent-watch.js';
import { createShutdown } from './lib/shutdown.js';
import { startCheckTimer } from './services/data-sources/check-timer.js';
import { startHeartbeat } from './services/heartbeat.js';
import { housekeepingTasks, startHousekeeping } from './services/housekeeping.js';
import { StaffJobs } from './services/jobs.js';
import { WebSocketServer } from 'ws';
import { WS_MAX_PAYLOAD } from './domain/trip-live.js';
import { startDueTimer } from './services/trips/due-timer.js';
import { createTripLiveHub } from './services/trips/live.js';
import { clearLeftUploads, createPhotoStore, uploadTempDir } from './infra/photos/index.js';
import { createPhotoDeleter } from './services/photos/deleter.js';

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    if (err instanceof ConfigError) {
      process.stderr.write(`${err.message}\n`);
      process.exit(1);
    }
    throw err;
  }

  const logger = createLogger(config.logLevel);
  if (config.llm.provider === 'none' && config.llm.missingKey) {
    logger.warn('GEMINI_API_KEY is not set: search works, but booklet imports run without LLM gap filling');
  }
  const { stores, auth, pusher, sender } = await openServices(config, georgiaProfile, logger);
  // This start may bring another release or setting: browsers check the answers they keep once more.
  await stores.renewDataVersion();
  // One ArcGIS client, so harvest fetches and the daily check keep to one pace.
  const arcgis = createArcgisClient(config, logger);
  const harvestSource = createHarvestSource(config, logger, arcgis);
  const turkeySource = createTurkeySource(config, logger, arcgis);
  const wmaInfoSource = createWmaInfoSource(config, logger, arcgis);
  const landOutlineSource = createLandOutlineSource(config, logger, arcgis);
  const sourceArchive = createSourceArchive(config);
  const photoStore = createPhotoStore(config);
  const photoDeleter = createPhotoDeleter({ outbox: stores.outbox, photoStore, logger });
  if (config.nodeEnv === 'production' && config.sourceBucket === null) {
    logger.warn('SOURCE_ARCHIVE_BUCKET is not set: raw source files stay on this server, and a rebuild loses them');
  }
  if (config.nodeEnv === 'production' && config.tripPhotosBucket === null) {
    logger.warn('TRIP_PHOTOS_BUCKET is not set: trip photos stay on this server, and a rebuild loses them');
  }
  const sourceProbes = config.dataChecks.enabled
    ? new HttpSourceProbes({ arcgis, webRpm: config.dataChecks.webRpm, logger })
    : null;
  if (!auth) logger.info('sign-in is off (BETTER_AUTH_SECRET unset): the admin area and its API are disabled');
  else if (config.auth?.smtpUrl === null) logger.warn('SMTP_URL is not set: sign-in emails are written to the log');
  const huntExporter = new ExportPool({ workers: config.exportWorkers });
  const { databaseUrl, backup, llm, logLevel, sourceArchiveDir, sourceBucket } = config;
  const jobs = new StaffJobs({
    stores,
    runner: new JobThread({
      config: { databaseUrl, backup, llm, logLevel, sourceArchiveDir, sourceBucket },
      logger,
    }),
    files: folderJobFiles(jobFilesDir(config)),
    logger,
  });
  await jobs.recover();
  const wss = new WebSocketServer({ noServer: true, maxPayload: WS_MAX_PAYLOAD });
  const tripLive = auth ? createTripLiveHub({ stores, auth, logger, wss }) : null;
  const dueTimer = startDueTimer({
    stores,
    sender,
    photoDeleter,
    logger,
    tripLive,
    nearbyAsksEnabled: config.nearbyAsks,
    ...(auth ? { onNearbyAskCreated: (info) => auth.sendOwnerNearbyAskNotice(info) } : {}),
  });
  const app = createApp({
    config,
    logger,
    profile: georgiaProfile,
    llm: createLlmProvider(config, logger),
    stores,
    auth,
    pusher,
    harvestSource,
    turkeySource,
    wmaInfoSource,
    landOutlineSource,
    sourceArchive,
    jobs,
    sourceProbes,
    huntExporter,
    sharePictures: canvasSharePictures(),
    dueTimer,
    tripLive,
    photoStore,
    photoDeleter,
    ...(tripLive ? { messageLimiter: tripLive.messageLimiter } : {}),
  });
  const sourceDeps = dataSourceDeps({
    config,
    profile: georgiaProfile,
    logger,
    stores,
    harvestSource,
    turkeySource,
    wmaInfoSource,
    landOutlineSource,
    jobs,
    archive: sourceArchive,
    probes: sourceProbes,
  });
  const checkTimer = sourceProbes && startCheckTimer(sourceDeps, { maxRequests: config.dataChecks.maxRequests });

  const heartbeat = config.nodeEnv === 'production' ? startHeartbeat(stores, logger) : null;
  const housekeeping = startHousekeeping(
    housekeepingTasks(
      stores,
      sourceDeps,
      auth,
      {
        photoStore,
        photoDeleter,
        clearLeftUploads: (now, signal) => clearLeftUploads(uploadTempDir(config.tripPhotosDir), now, signal),
      },
      jobs,
    ),
    logger,
  );

  const server = serve({ fetch: app.fetch, port: config.port, websocket: { server: wss } }, (info) => {
    logger.info('server listening', { port: info.port, llm: config.llm.provider });
  });

  const stopServer = createShutdown({
    // `serve` makes a plain HTTP server unless told otherwise.
    server: server as Server,
    stop: [
      // Close live WebSockets first with 1012 so deploys don't stall for 8 s waiting on clients.
      () => tripLive?.closeAll() ?? Promise.resolve(),
      () => checkTimer?.stop(),
      () => housekeeping.stop(),
      () => dueTimer.stop(),
      () => photoDeleter.stop(),
      () => heartbeat?.stop(),
      // Downloads still being built would hold up their requests.
      () => huntExporter.close(),
      // An import that is running ends now, with nothing of it stored.
      () => jobs.close(),
    ],
    finish: () => auth?.emailsSent() ?? Promise.resolve(),
    closeDatabase: () => stores.close(),
    logger,
  });
  const shutdown = (signal: NodeJS.Signals): void => {
    void stopServer(signal);
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  // Started by the root scripts (scripts/with-ports.mjs): stop with them, however they stopped.
  if (config.parentPid !== null) {
    const parentPid = config.parentPid;
    watchParent(parentPid, () => {
      logger.info('launcher gone', { pid: parentPid });
      shutdown('SIGTERM');
    });
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
  process.exit(1);
});
