/**
 * Loads public land boundaries from a GeoJSON file (WGS84). Features are matched
 * to public lands by name; a land may get several shapes (split areas). Each run
 * replaces the shapes previously loaded from a file of the same name.
 *   npm run import-geometries -- <file.geojson> [--name-property=name]
 */
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import type { GeoJSON } from 'geojson';
import { openStores } from '../bootstrap.js';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import { createLogger } from '../lib/logger.js';
import { assignGeometries } from '../services/geometries.js';
import { buildLocationIndex } from '../services/locations.js';

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { 'name-property': { type: 'string', default: 'name' } },
  });
  const path = positionals[0];
  if (!path) throw new Error('Usage: npm run import-geometries -- <file.geojson> [--name-property=name]');

  const config = loadConfig();
  const logger = createLogger(config.logLevel);
  const stores = await openStores(config, georgiaProfile, logger);
  try {
    const geojson = JSON.parse(await readFile(path, 'utf8')) as GeoJSON;
    const locations = buildLocationIndex(await stores.publicLands.list(), georgiaProfile.landLinks);
    const { byLand, unmatched, skipped } = assignGeometries(geojson, values['name-property'], locations);

    const source = basename(path);
    let shapes = 0;
    for (const [key, geometries] of byLand) {
      await stores.publicLands.replaceGeometries(key, source, geometries);
      shapes += geometries.length;
    }
    console.log(`Loaded ${String(shapes)} shapes for ${String(byLand.size)} public lands from ${source}`);
    if (skipped > 0) console.log(`Skipped ${String(skipped)} features without a name or a supported geometry`);
    if (unmatched.length > 0) console.log(`No public land matched:\n  ${unmatched.join('\n  ')}`);
  } finally {
    await stores.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
