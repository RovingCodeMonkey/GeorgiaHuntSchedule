import type { AppConfig } from '../../config/env.js';
import type { HarvestSource } from '../../domain/harvest.js';
import type { Logger } from '../../lib/logger.js';
import { ArcgisHarvestSource } from './arcgis.js';

/** The configured harvest summaries source, or null when harvest imports are off. */
export function createHarvestSource(config: AppConfig, logger: Logger): HarvestSource | null {
  return config.harvestStats && new ArcgisHarvestSource({ ...config.harvestStats, logger });
}
