/**
 * Fetches published land outlines (Georgia DNR's managed lands, then USGS PAD-US for the gaps; a few
 * slow requests), matches them to public lands, stores them, prints what matched how, the lands left
 * without an outline and the locations-file points that lie outside their land, and writes
 * `seed/land-shapes.geojson` (commit it) unless `--no-save` is given.
 *   npm run import-land-shapes [-- --no-save]
 */
import 'dotenv/config';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { openStores } from '../bootstrap.js';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import { LAND_SHAPES_SEED_KEY } from '../domain/land-outlines.js';
import { landShapesSeedFiles, landShapesText } from '../infra/data/land-shape-files.js';
import { ArcgisLandOutlineSource } from '../infra/harvest/land-outlines-arcgis.js';
import { distanceMiles } from '../lib/geo.js';
import { createLogger } from '../lib/logger.js';
import { buildLandOutlines } from '../services/land-outline-build.js';
import { seedOutlinesForLands } from '../services/land-outlines.js';

/** A locations-file point further than this outside its land's outline is reported (1 km). */
const POINT_OUTSIDE_MILES = 0.62;

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { 'no-save': { type: 'boolean', default: false } } });
  const config = loadConfig();
  const logger = createLogger(config.logLevel);
  if (!config.harvestStats) throw new Error('DNR imports are off (HARVEST_STATS_URL=off)');
  const source = new ArcgisLandOutlineSource({ rpm: config.harvestStats.rpm, logger });

  const stores = await openStores(config, georgiaProfile, logger);
  try {
    const published = await source.fetch();
    const lands = await stores.publicLands.listDetailed();
    const build = buildLandOutlines({
      lands,
      huntPlaces: await stores.harvestStats.historyCandidates(),
      profile: georgiaProfile,
      published,
    });

    const counts = new Map<string, number>();
    for (const m of build.matches)
      counts.set(`${m.source} ${m.basis}`, (counts.get(`${m.source} ${m.basis}`) ?? 0) + 1);
    console.log(`${String(build.matches.length)} of ${String(lands.length)} public lands have an outline`);
    for (const [k, n] of [...counts].sort()) console.log(`  ${k}: ${String(n)}`);

    const guessed = build.matches.filter((m) => m.basis !== 'own');
    if (guessed.length > 0) {
      console.log(`Guessed (staff should check, ${String(guessed.length)}):`);
      for (const m of guessed) console.log(`    ${m.land}  <=  ${m.sourceNames.join('; ')} (${m.basis})`);
    }
    const loose = build.matches.filter((m) => m.methods.some((x) => x !== 'exact' && x !== 'loose'));
    if (loose.length > 0) {
      console.log(`Matched by alias or tokens (${String(loose.length)}):`);
      for (const m of loose) console.log(`    ${m.land}  <=  ${m.sourceNames.join('; ')} [${m.methods.join(', ')}]`);
    }
    if (build.missing.length > 0) {
      console.log(`No outline (${String(build.missing.length)}):`, ...build.missing.map((n) => `\n    ${n}`));
    }

    const byName = new Map(build.seed.features.map((f) => [f.properties.land, f]));
    const outside = lands.flatMap((land) => {
      const f = byName.get(land.name);
      if (!land.position || !f) return [];
      const miles = distanceMiles(land.position.lat, land.position.lon, f.geometry);
      return miles > POINT_OUTSIDE_MILES ? [{ land: land.name, miles, basis: f.properties.basis }] : [];
    });
    if (outside.length > 0) {
      console.log(`Locations-file points outside their outline (${String(outside.length)}; check the points):`);
      for (const o of outside.sort((a, b) => b.miles - a.miles)) {
        console.log(`    ${o.land}: ${o.miles.toFixed(1)} mi${o.basis === 'own' ? '' : ` (${o.basis} outline)`}`);
      }
    }

    // Store what the file holds, under the hash start-up would compute, so it doesn't load it again.
    const text = landShapesText(build.seed);
    const sha256 = createHash('sha256').update(text, 'utf8').digest('hex');
    const { outlines } = await seedOutlinesForLands(stores, build.seed);
    const result = await stores.outlines.replaceSeed(outlines, LAND_SHAPES_SEED_KEY, sha256);
    console.log(
      `Stored: ${String(result.shown)} shown, ${String(result.held)} held back by staff, ${String(result.dropped)} dropped`,
    );
    const kb = Math.round(Buffer.byteLength(text, 'utf8') / 1024);
    if (!values['no-save'])
      console.error(`Saved ${await landShapesSeedFiles(config.seedDir).write(build.seed)} (${String(kb)} KB)`);
  } finally {
    await stores.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
