/**
 * Fetches published land outlines (Georgia DNR's hunting map, then its 2018 managed lands, then USGS
 * PAD-US for the gaps; a few slow requests) and DNR's designated areas, matches them to public lands,
 * prints what matched how, the lands left without an outline and the locations-file points that lie
 * outside their land, then stages and applies them through the same data-source path as the admin
 * Data sources page (source `land-outlines`: a preview, a backup, the load recorded, the raw layers
 * archived), and writes `seed/land-shapes.geojson` and `seed/land-areas.geojson` (commit them) unless
 * `--no-save` is given. A preview with errors is not applied.
 * `--cache <file>` keeps what was fetched in that file and reads it back next time (no requests), to
 * try alias changes against one fetch.
 *   npm run import-land-shapes [-- --no-save] [--cache <file>]
 */
import 'dotenv/config';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { dataSourceDeps, openStores } from '../bootstrap.js';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import type { PublishedLandShapes } from '../domain/land-outlines.js';
import type { AuditActor } from '../domain/stores.js';
import { readCorpsAreas } from '../infra/data/corps-area-files.js';
import { folderSourceArchive } from '../infra/data/source-archive.js';
import { createLandOutlineSource } from '../infra/harvest/index.js';
import { distanceMiles } from '../lib/geo.js';
import { createLogger } from '../lib/logger.js';
import { applyLoad, seedFilesOf, stageFetch, toDataLoad } from '../services/data-sources/loads.js';
import { outlineBuildOf } from '../services/land-outlines.js';
import { loadReport } from './load-report.js';

/** A locations-file point further than this outside its land's outline is reported (1 km). */
const POINT_OUTSIDE_MILES = 0.62;

const CLI_ACTOR: AuditActor = { userId: null, label: 'cli:import-land-shapes', requestId: null };

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { 'no-save': { type: 'boolean', default: false }, cache: { type: 'string' } },
  });
  const config = loadConfig();
  const logger = createLogger(config.logLevel);
  const source = createLandOutlineSource(config, logger, null);
  if (!source) throw new Error('DNR imports are off (HARVEST_STATS_URL=off)');

  const stores = await openStores(config, georgiaProfile, logger);
  try {
    const cache = values.cache;
    const cached = cache === undefined ? null : await readFile(cache, 'utf8').catch(() => null);
    const fetched = cached === null ? await source.fetch() : (JSON.parse(cached) as PublishedLandShapes);
    if (cache !== undefined && cached === null) await writeFile(cache, JSON.stringify(fetched), 'utf8');
    const lands = await stores.publicLands.listDetailed();
    const build = await outlineBuildOf(stores, georgiaProfile, fetched, await readCorpsAreas(config.seedDir));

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

    // Stage what was fetched (not a second fetch) through the data source, then apply it.
    const deps = dataSourceDeps({
      config,
      profile: georgiaProfile,
      logger,
      stores,
      harvestSource: null,
      turkeySource: null,
      wmaInfoSource: null,
      landOutlineSource: { fetch: () => Promise.resolve(fetched) },
      archive: folderSourceArchive(config.sourceArchiveDir),
      probes: null,
    });
    const staged = await stageFetch('land-outlines', null, deps, CLI_ACTOR);
    const title = 'Land outlines';
    if (staged.preview.errors.length > 0) {
      console.log(loadReport(toDataLoad(staged), title));
      console.error(`The outlines have errors: staged as load ${String(staged.id)}, not applied`);
      process.exitCode = 1;
      return;
    }
    const applied = toDataLoad(await applyLoad(staged.id, deps, CLI_ACTOR));
    console.log(loadReport(applied, title));
    if (!values['no-save']) {
      for (const { name, text } of await seedFilesOf(applied.id, deps)) {
        const path = join(config.seedDir, name);
        await writeFile(path, text, 'utf8');
        console.error(`Saved ${path} (${String(Math.round(Buffer.byteLength(text, 'utf8') / 1024))} KB)`);
      }
    }
  } finally {
    await stores.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
