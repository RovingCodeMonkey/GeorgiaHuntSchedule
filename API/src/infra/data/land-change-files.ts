/**
 * Staff's part of the New and Expanded flags: `land-changes.json` in the seed folder, written by
 * `npm run db:seed -- --export`. One flag per line, so a change reads as a small git diff.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { LandChangesSeedSchema, type LandChangesSeed } from '../../domain/land-changes.js';
import type { LandChangeSeedFiles } from '../../domain/seed.js';

export const LAND_CHANGES_FILE = 'land-changes.json';

/** The seed folder's land flags as the `LandChangeSeedFiles` port. */
export function landChangeSeedFiles(dir: string): LandChangeSeedFiles {
  const path = join(dir, LAND_CHANGES_FILE);
  return {
    async read() {
      const text = await readFile(path, 'utf8').catch(() => null);
      if (text === null) return null;
      const parsed = LandChangesSeedSchema.safeParse(JSON.parse(text));
      if (!parsed.success) throw new Error(`Invalid seed file ${path}:\n${z.prettifyError(parsed.error)}`);
      return parsed.data;
    },

    async write(seed) {
      await mkdir(dir, { recursive: true });
      await writeFile(path, landChangesText(seed), 'utf8');
      return path;
    },
  };
}

const list = (rows: readonly unknown[]): string =>
  rows.length === 0 ? '[]' : `[\n${rows.map((r) => `  ${JSON.stringify(r)}`).join(',\n')}\n]`;

/** The committed text: one flag per line. */
export function landChangesText(seed: LandChangesSeed): string {
  return `{\n"format": ${String(seed.format)},\n"added": ${list(seed.added)},\n"dismissed": ${list(seed.dismissed)}\n}\n`;
}
