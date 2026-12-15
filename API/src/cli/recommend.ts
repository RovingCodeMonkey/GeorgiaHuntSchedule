/**
 * Prints the top of the "Recommended" sort (domain/recommend.ts) for a search point, animals and
 * days, as the Web's default search sends it (specialty hunts hidden, no viewer, so no mark boost).
 * A by-eye check of the weights, not a report.
 *   npm run recommend -- --lat=32.84 --lon=-83.63 --animal=Deer [--animal=Bear] [--from=2026-12-12 --to=2026-12-13]
 *     [--season=2026] [--top=20]
 */
import 'dotenv/config';
import { parseArgs } from 'node:util';
import { openStores } from '../bootstrap.js';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import { HuntSearchSchema } from '../domain/hunt-search.js';
import { freshness } from '../domain/land-changes.js';
import { closeness, deerQuality, isSmallHunt } from '../domain/recommend.js';
import { createLogger } from '../lib/logger.js';
import { searchHunts } from '../services/hunt-search.js';
import { huntLandChanges } from '../services/land-changes.js';

const pct = (rate: number | null | undefined): string =>
  rate === null || rate === undefined ? '—' : `${(rate * 100).toFixed(1)}%`;

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      lat: { type: 'string' },
      lon: { type: 'string' },
      animal: { type: 'string', multiple: true },
      from: { type: 'string' },
      to: { type: 'string' },
      season: { type: 'string' },
      top: { type: 'string', default: '20' },
    },
  });
  const input = HuntSearchSchema.parse({
    animal: values.animal ?? ['Deer'],
    scope: 'public',
    hide_specialty: 'true',
    sort: ['-recommended', 'start_date'],
    limit: values.top,
    ...(values.lat === undefined ? {} : { lat: values.lat }),
    ...(values.lon === undefined ? {} : { lon: values.lon }),
    ...(values.from === undefined ? {} : { start_date: values.from }),
    ...(values.to === undefined ? {} : { end_date: values.to }),
    ...(values.season === undefined ? {} : { season: [values.season] }),
  });
  const config = loadConfig();
  const stores = await openStores(config, georgiaProfile, createLogger(config.logLevel));
  try {
    const { hunts, total } = await searchHunts(stores, input);
    const changes = await huntLandChanges(stores, hunts);
    console.log(`${String(total)} hunts; top ${String(hunts.length)} by Recommended:`);
    console.log('rank  miles  close  hunters  avg     typical  quality  fresh  hunt');
    hunts.forEach((h, i) => {
      const miles = h.distanceMiles;
      const small = isSmallHunt(h.animal, h.harvest?.lastHunters ?? null);
      const isDeer = h.animal.toLowerCase() === 'deer';
      const quality = isDeer
        ? deerQuality(h.harvest?.avgSuccess ?? null, h.harvest?.typicalSuccess ?? null).toFixed(2)
        : 'area';
      const cells = [
        String(i + 1).padStart(4),
        (miles === null ? '—' : miles.toFixed(1)).padStart(6),
        (miles === null ? '—' : closeness(miles, small).toFixed(2)).padStart(6),
        String(h.harvest?.lastHunters ?? '—').padStart(8),
        pct(h.harvest?.avgSuccess).padStart(6),
        pct(h.harvest?.typicalSuccess).padStart(8),
        quality.padStart(8),
        freshness(changes.get(h.id) ?? null)
          .toFixed(2)
          .padStart(6),
      ];
      const dates = `${h.start_date ?? 'undated'}–${h.end_date ?? ''}`;
      console.log(`${cells.join(' ')}  ${h.location_name} · ${h.animal} ${h.weapon_type} · ${dates}`);
    });
  } finally {
    await stores.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
