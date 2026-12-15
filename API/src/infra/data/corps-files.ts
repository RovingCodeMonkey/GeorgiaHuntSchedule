/**
 * The committed Corps of Engineers projects: `corps-lands.json` in the seed folder (each project's
 * permit, rules and allowed hunts, copied from the project's published rules).
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CorpsLandsSeedSchema, type CorpsLandsSeed } from '../../domain/corps.js';
import type { CorpsLandsSeedFiles } from '../../domain/seed.js';

export const CORPS_LANDS_FILE = 'corps-lands.json';

/** The committed projects; null when the file is missing. */
export async function readCorpsLands(seedDir: string): Promise<CorpsLandsSeed | null> {
  const text = await readFile(join(seedDir, CORPS_LANDS_FILE), 'utf8').catch(() => null);
  return text === null ? null : CorpsLandsSeedSchema.parse(JSON.parse(text));
}

/** The committed text: two-space JSON, as written back by a load. */
export function corpsLandsText(seed: CorpsLandsSeed): string {
  return `${JSON.stringify(CorpsLandsSeedSchema.parse(seed), null, 2)}\n`;
}

/** The seed folder's projects as the `CorpsLandsSeedFiles` port. */
export function corpsLandsSeedFiles(seedDir: string): CorpsLandsSeedFiles {
  return {
    read: () => readCorpsLands(seedDir),
    text: (seed) => ({ name: CORPS_LANDS_FILE, text: corpsLandsText(seed) }),
  };
}
