/**
 * The committed designated areas: `land-areas.geojson` in the seed folder, written with the land
 * outlines by `npm run import-land-shapes`. One feature per line; reading hashes the bytes, so
 * start-up reloads the file only when it changed.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { LandAreasSeedSchema, type LandAreasSeed } from '../../domain/land-areas.js';
import type { LandAreasSeedFiles } from '../../domain/seed.js';

export const LAND_AREAS_FILE = 'land-areas.geojson';

/** The seed folder's designated areas as the `LandAreasSeedFiles` port. */
export function landAreasSeedFiles(dir: string): LandAreasSeedFiles {
  const path = join(dir, LAND_AREAS_FILE);
  return {
    async read() {
      const bytes = await readFile(path).catch(() => null);
      if (bytes === null) return null;
      const parsed = LandAreasSeedSchema.safeParse(JSON.parse(bytes.toString('utf8')));
      if (!parsed.success) throw new Error(`Invalid seed file ${path}:\n${z.prettifyError(parsed.error)}`);
      return { seed: parsed.data, sha256: createHash('sha256').update(bytes).digest('hex') };
    },

    async write(seed: LandAreasSeed) {
      await mkdir(dir, { recursive: true });
      await writeFile(path, landAreasText(seed), 'utf8');
      return path;
    },

    text: (seed: LandAreasSeed) => ({ name: LAND_AREAS_FILE, text: landAreasText(seed) }),
  };
}

/** The file's text: header fields, then one feature per line. */
export function landAreasText(seed: LandAreasSeed): string {
  const valid = LandAreasSeedSchema.parse(seed);
  const features =
    valid.features.length === 0 ? '[]' : `[\n${valid.features.map((f) => JSON.stringify(f)).join(',\n')}\n]`;
  return (
    '{\n' +
    [
      `"type": ${JSON.stringify(valid.type)}`,
      `"format": ${JSON.stringify(valid.format)}`,
      `"sources": ${JSON.stringify(valid.sources, null, 2)}`,
      `"features": ${features}`,
    ].join(',\n') +
    '\n}\n'
  );
}
