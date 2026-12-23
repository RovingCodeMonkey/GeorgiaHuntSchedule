/**
 * Prints the top of the "Recommended" sort (domain/recommend.ts) for a search point, animals and
 * days, as the Web's default search sends it (specialty hunts hidden, no viewer, so no mark boost).
 * A by-eye check of the weights, not a report.
 *   npm run recommend -- --lat=32.84 --lon=-83.63 --animal=Deer [--animal=Bear] [--from=2026-12-12 --to=2026-12-13]
 *     [--season=2026] [--top=20] [--sort=trophy|trophy_success]
 */
import 'dotenv/config';
import { parseArgs } from 'node:util';
import { openStores } from '../bootstrap.js';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import { HuntSearchSchema } from '../domain/hunt-search.js';
import { antlerFactor, scoreText } from '../domain/antlers.js';
import type { StoredHunt, Stores } from '../domain/stores.js';
import { freshness } from '../domain/land-changes.js';
import { closeness, deerQuality, isSmallHunt } from '../domain/recommend.js';
import { createLogger } from '../lib/logger.js';
import { huntAntlers } from '../services/antlers.js';
import { searchHunts } from '../services/hunt-search.js';
import { huntLandChanges } from '../services/land-changes.js';

const pct = (rate: number | null | undefined): string =>
  rate === null || rate === undefined ? '—' : `${(rate * 100).toFixed(1)}%`;

const SORTS = ['recommended', 'trophy', 'trophy_success'] as const;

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
      sort: { type: 'string', default: 'recommended' },
    },
  });
  const sort = SORTS.find((s) => s === values.sort);
  if (!sort) throw new Error(`--sort must be one of ${SORTS.join(', ')}`);
  const input = HuntSearchSchema.parse({
    animal: values.animal ?? ['Deer'],
    scope: 'public',
    hide_specialty: 'true',
    sort: [`-${sort}`, 'start_date'],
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
    const { hunts, total } = await searchHunts(stores, input, input, null, georgiaProfile.trophy);
    if (sort !== 'recommended') {
      await printTrophy(stores, hunts, total);
      return;
    }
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

/** The trophy sorts' top hunts with what they weigh. */
async function printTrophy(stores: Stores, hunts: readonly StoredHunt[], total: number): Promise<void> {
  const antlers = await huntAntlers(stores, hunts, georgiaProfile.trophy);
  console.log(`${String(total)} hunts; top ${String(hunts.length)}:`);
  console.log('rank  miles    buck  kind      factor  bucks  typical  hunt');
  hunts.forEach((h, i) => {
    const a = antlers.get(h.id) ?? null;
    const cells = [
      String(i + 1).padStart(4),
      (h.distanceMiles === null ? '—' : h.distanceMiles.toFixed(1)).padStart(6),
      (a ? scoreText(a.score_eighths) : '—').padStart(8),
      (a?.kind ?? '—').padEnd(8),
      antlerFactor(a, h.specificationTags.includes('Antlerless Only'), georgiaProfile.trophy).toFixed(2).padStart(6),
      pct(h.harvest?.buckAvgSuccess).padStart(6),
      pct(h.harvest?.buckTypicalSuccess).padStart(8),
    ];
    const dates = `${h.start_date ?? 'undated'}–${h.end_date ?? ''}`;
    console.log(`${cells.join(' ')}  ${h.location_name} · ${h.animal} ${h.weapon_type} · ${dates}`);
  });
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
