import type { AppConfig } from '../../config/env.js';
import { georgiaProfile } from '../../config/profiles/georgia.js';
import type { TurkeySource } from '../../domain/county-harvest.js';
import type { HarvestSource } from '../../domain/harvest.js';
import type { LandOutlineSource } from '../../domain/land-outlines.js';
import type { WmaInfoSource } from '../../domain/wma-info.js';
import type { Logger } from '../../lib/logger.js';
import { ArcgisClient } from './arcgis-client.js';
import { ArcgisHarvestSource } from './arcgis.js';
import { ArcgisTurkeySource } from './turkey-arcgis.js';
import { ArcgisLandOutlineSource } from './land-outlines-arcgis.js';
import { ArcgisWmaInfoSource } from './wma-info-arcgis.js';

/** The ArcGIS client the server shares between harvest fetches and the daily check (one pace); null when off. */
export function createArcgisClient(config: AppConfig, logger: Logger): ArcgisClient | null {
  return config.harvestStats && new ArcgisClient({ rpm: config.harvestStats.rpm, logger });
}

/** The configured harvest summaries source, or null when harvest imports are off. */
export function createHarvestSource(
  config: AppConfig,
  logger: Logger,
  client: ArcgisClient | null = null,
): HarvestSource | null {
  return (
    config.harvestStats && new ArcgisHarvestSource({ ...config.harvestStats, logger, ...(client ? { client } : {}) })
  );
}

/** DNR's Game Check turkey layers through the shared client, or null when fetches are off. */
export function createTurkeySource(
  config: AppConfig,
  logger: Logger,
  client: ArcgisClient | null,
): TurkeySource | null {
  return (
    config.harvestStats &&
    new ArcgisTurkeySource({ rpm: config.harvestStats.rpm, logger, ...(client ? { client } : {}) })
  );
}

/** DNR's property layer through the shared client, or null when fetches are off. */
export function createWmaInfoSource(
  config: AppConfig,
  logger: Logger,
  client: ArcgisClient | null,
): WmaInfoSource | null {
  return (
    config.harvestStats &&
    new ArcgisWmaInfoSource({ rpm: config.harvestStats.rpm, logger, ...(client ? { client } : {}) })
  );
}

/** DNR's hunting map, its 2018 layer and PAD-US through the shared client, or null when fetches are off. */
export function createLandOutlineSource(
  config: AppConfig,
  logger: Logger,
  client: ArcgisClient | null,
): LandOutlineSource | null {
  return (
    config.harvestStats &&
    new ArcgisLandOutlineSource({
      rpm: config.harvestStats.rpm,
      logger,
      ...(client ? { client } : {}),
      corps: {
        reservoirs: georgiaProfile.outlines.corps.map((c) => c.reservoir),
        sites: georgiaProfile.outlines.corps.map((c) => c.recreationSite),
      },
    })
  );
}
