/**
 * The committed bear harvest summaries: `bear-harvest-ga.json` in the seed folder (Georgia DNR's
 * North Georgia Black Bear Harvest Summary PDFs, transcribed by hand; one season added each year).
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BearHarvestSeedSchema, type BearHarvestSeed } from '../../domain/county-harvest.js';
import type { BearHarvestSeedFiles } from '../../domain/seed.js';

export const BEAR_HARVEST_FILE = 'bear-harvest-ga.json';

/** The committed summaries; null when the file is missing. */
export async function readBearHarvest(seedDir: string): Promise<BearHarvestSeed | null> {
  const text = await readFile(join(seedDir, BEAR_HARVEST_FILE), 'utf8').catch(() => null);
  return text === null ? null : BearHarvestSeedSchema.parse(JSON.parse(text));
}

/** The seed folder's bear summaries as the `BearHarvestSeedFiles` port. */
export function bearHarvestSeedFiles(seedDir: string): BearHarvestSeedFiles {
  return { read: () => readBearHarvest(seedDir) };
}
