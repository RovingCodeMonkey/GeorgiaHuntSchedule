/**
 * The committed land outlines: `land-shapes.geojson` in the seed folder, written by
 * `npm run import-land-shapes`. One feature per line, so a re-fetch shows up in git land by land.
 * Reading hashes the bytes, so start-up reloads the file only when it changed.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { LandOutlinesSeedSchema, type LandOutlinesSeed } from '../../domain/land-outlines.js';
import type { LandShapesSeedFiles } from '../../domain/seed.js';

export const LAND_SHAPES_FILE = 'land-shapes.geojson';

/** The seed folder's land outlines as the `LandShapesSeedFiles` port. */
export function landShapesSeedFiles(dir: string): LandShapesSeedFiles {
  const path = join(dir, LAND_SHAPES_FILE);
  return {
    async read() {
      const bytes = await readFile(path).catch(() => null);
      if (bytes === null) return null;
      const parsed = LandOutlinesSeedSchema.safeParse(JSON.parse(bytes.toString('utf8')));
      if (!parsed.success) throw new Error(`Invalid seed file ${path}:\n${z.prettifyError(parsed.error)}`);
      return { seed: parsed.data, sha256: createHash('sha256').update(bytes).digest('hex') };
    },

    async write(seed: LandOutlinesSeed) {
      await mkdir(dir, { recursive: true });
      await writeFile(path, landShapesText(seed), 'utf8');
      return path;
    },

    text: (seed: LandOutlinesSeed) => ({ name: LAND_SHAPES_FILE, text: landShapesText(seed) }),
  };
}

/** The file's text: header fields, then one feature per line. */
export function landShapesText(seed: LandOutlinesSeed): string {
  const valid = LandOutlinesSeedSchema.parse(seed);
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
