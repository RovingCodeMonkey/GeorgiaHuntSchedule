/**
 * The committed list of public lands: `public-lands.json` in the seed folder, written by
 * `npm run import-lands`. One land per line, sorted by name, so a change shows up in git land by
 * land. Reading hashes the bytes, so start-up adds lands only when the file changed.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { PublicLandsSeedSchema, type PublicLandsSeed } from '../../domain/public-lands-seed.js';
import type { PublicLandsSeedFiles } from '../../domain/seed.js';

export const PUBLIC_LANDS_FILE = 'public-lands.json';

/** The seed folder's public lands as the `PublicLandsSeedFiles` port. */
export function publicLandsSeedFiles(dir: string): PublicLandsSeedFiles {
  const path = join(dir, PUBLIC_LANDS_FILE);
  return {
    async read() {
      const bytes = await readFile(path).catch(() => null);
      if (bytes === null) return null;
      const parsed = PublicLandsSeedSchema.safeParse(JSON.parse(bytes.toString('utf8')));
      if (!parsed.success) throw new Error(`Invalid seed file ${path}:\n${z.prettifyError(parsed.error)}`);
      return { seed: parsed.data, sha256: createHash('sha256').update(bytes).digest('hex') };
    },

    async write(seed: PublicLandsSeed) {
      await mkdir(dir, { recursive: true });
      await writeFile(path, publicLandsText(seed), 'utf8');
      return path;
    },
  };
}

/** The file's text: the format, then one land per line, sorted by name. */
export function publicLandsText(seed: PublicLandsSeed): string {
  const valid = PublicLandsSeedSchema.parse(seed);
  const lands = [...valid.lands].sort((a, b) => a.name.localeCompare(b.name));
  return `{\n"format": ${JSON.stringify(valid.format)},\n"lands": [\n${lands.map((l) => JSON.stringify(l)).join(',\n')}\n]\n}\n`;
}
