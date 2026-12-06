/**
 * The committed bear harvest summaries: `bear-harvest-ga.json` in the seed folder (Georgia DNR's
 * North Georgia Black Bear Harvest Summary PDFs, read or typed on the Data sources page, or
 * transcribed by hand; one season added each year).
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BearHarvestSeedSchema, type BearHarvestSeed } from '../../domain/county-harvest.js';
import type { BearHarvestSeedFiles } from '../../domain/seed.js';
import { inline } from './inline-json.js';

export const BEAR_HARVEST_FILE = 'bear-harvest-ga.json';

/** The committed summaries; null when the file is missing. */
export async function readBearHarvest(seedDir: string): Promise<BearHarvestSeed | null> {
  const text = await readFile(join(seedDir, BEAR_HARVEST_FILE), 'utf8').catch(() => null);
  return text === null ? null : BearHarvestSeedSchema.parse(JSON.parse(text));
}

/** The committed text: newest season first, one county, WMA or zone row per line, as transcribed. */
export function bearHarvestText(seed: BearHarvestSeed): string {
  const valid = BearHarvestSeedSchema.parse(seed);
  const rows = (items: readonly unknown[], indent: string): string =>
    items.map((item) => `${indent}${inline(item)}`).join(',\n');
  const source = JSON.stringify(valid.source, null, 2).replace(/\n/g, '\n  ');
  const seasons = [...valid.seasons]
    .sort((a, b) => b.season - a.season)
    .map((s) =>
      [
        '    {',
        `      "season": ${String(s.season)},`,
        `      "pdf": ${JSON.stringify(s.pdf)},`,
        `      "county_table": ${JSON.stringify(s.county_table)},`,
        `      "county_subtotal": ${inline(s.county_subtotal)},`,
        `      "wma_subtotal": ${inline(s.wma_subtotal)},`,
        '      "counties": [',
        rows(s.counties, '        '),
        '      ],',
        '      "wmas": [',
        rows(s.wmas, '        '),
        '      ]',
        '    }',
      ].join('\n'),
    );
  return [
    '{',
    `  "format": ${JSON.stringify(valid.format)},`,
    `  "source": ${source},`,
    `  "zones_source": ${JSON.stringify(valid.zones_source)},`,
    '  "zones": [',
    rows(
      [...valid.zones].sort((a, b) => a.season - b.season),
      '    ',
    ),
    '  ],',
    '  "seasons": [',
    seasons.join(',\n'),
    '  ]',
    '}',
    '',
  ].join('\n');
}

/** The seed folder's bear summaries as the `BearHarvestSeedFiles` port. */
export function bearHarvestSeedFiles(seedDir: string): BearHarvestSeedFiles {
  return {
    read: () => readBearHarvest(seedDir),
    text: (seed) => ({ name: BEAR_HARVEST_FILE, text: bearHarvestText(seed) }),
  };
}
