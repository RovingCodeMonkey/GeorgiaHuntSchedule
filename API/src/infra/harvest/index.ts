import type { AppConfig } from '../../config/env.js';
import type { HarvestSource } from '../../domain/harvest.js';
import type { Logger } from '../../lib/logger.js';
import { ArcgisClient } from './arcgis-client.js';
import { ArcgisHarvestSource } from './arcgis.js';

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
