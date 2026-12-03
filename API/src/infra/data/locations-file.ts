import { readFile } from 'node:fs/promises';
import type { LocationInfo } from '../../domain/location.js';
import type { Logger } from '../../lib/logger.js';
import { parseLocationsCsv } from '../../services/locations.js';

/** Reads the locations CSV; a missing or unreadable file yields no locations (logged). */
export async function readLocationsFile(path: string, logger: Logger): Promise<LocationInfo[]> {
  try {
    const locations = parseLocationsCsv(await readFile(path, 'utf8'));
    logger.info('locations file read', { path, count: locations.length });
    return locations;
  } catch (err) {
    logger.warn('locations file unavailable', { path, error: err });
    return [];
  }
}
