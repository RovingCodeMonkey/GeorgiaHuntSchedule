/**
 * The committed rut map: `rut-ga.json` in the seed folder (Georgia DNR and UGA's county rut map,
 * transcribed and checked by hand). The map changes about once a decade, so there is no importer.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { RutSeedSchema, type RutSeed } from '../../domain/rut.js';
import type { RutSeedFiles } from '../../domain/seed.js';

export const RUT_FILE = 'rut-ga.json';

/** The committed rut map; null when the file is missing. */
export async function readRutMap(seedDir: string): Promise<RutSeed | null> {
  const text = await readFile(join(seedDir, RUT_FILE), 'utf8').catch(() => null);
  return text === null ? null : RutSeedSchema.parse(JSON.parse(text));
}

export async function writeRutMap(seedDir: string, seed: RutSeed): Promise<string> {
  const path = join(seedDir, RUT_FILE);
  await writeFile(path, rutMapText(seed));
  return path;
}

/** The committed text (pretty-printed, as transcribed). */
export function rutMapText(seed: RutSeed): string {
  return `${JSON.stringify(RutSeedSchema.parse(seed), null, 2)}\n`;
}

/** The seed folder's rut map as the `RutSeedFiles` port. */
export function rutSeedFiles(seedDir: string): RutSeedFiles {
  return {
    read: () => readRutMap(seedDir),
    write: (seed) => writeRutMap(seedDir, seed),
    text: (seed) => ({ name: RUT_FILE, text: rutMapText(seed) }),
  };
}
