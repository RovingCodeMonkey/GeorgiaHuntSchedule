/**
 * Staff's feral hog marks: `feral-hogs.json` in the seed folder, written by
 * `npm run db:seed -- --export`. One mark per line, by land name key (`areaKey`) and booklet
 * location name ('' = the whole land), so a change reads as a small git diff.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { FeralHogSeedFiles } from '../../domain/seed.js';
import type { HogMarkSeed } from '../../domain/stores.js';

export const FERAL_HOGS_FILE = 'feral-hogs.json';

const FeralHogsSeedSchema = z.object({
  format: z.literal(1),
  marks: z.array(
    z.object({
      land_key: z.string().min(1),
      location_name: z.string(),
      status: z.enum(['yes', 'no']),
      note: z.string().nullable(),
    }),
  ),
});

/** The seed folder's hog marks as the `FeralHogSeedFiles` port. */
export function feralHogSeedFiles(dir: string): FeralHogSeedFiles {
  const path = join(dir, FERAL_HOGS_FILE);
  return {
    async read() {
      const text = await readFile(path, 'utf8').catch(() => null);
      if (text === null) return null;
      const parsed = FeralHogsSeedSchema.safeParse(JSON.parse(text));
      if (!parsed.success) throw new Error(`Invalid seed file ${path}:\n${z.prettifyError(parsed.error)}`);
      return parsed.data.marks.map(
        (m): HogMarkSeed => ({ landKey: m.land_key, locationName: m.location_name, status: m.status, note: m.note }),
      );
    },

    async write(marks) {
      await mkdir(dir, { recursive: true });
      await writeFile(path, feralHogsText(marks), 'utf8');
      return path;
    },
  };
}

/** The committed text: one mark per line. */
export function feralHogsText(marks: readonly HogMarkSeed[]): string {
  const rows = marks.map((m) =>
    JSON.stringify({ land_key: m.landKey, location_name: m.locationName, status: m.status, note: m.note }),
  );
  return `{\n"format": 1,\n"marks": ${rows.length === 0 ? '[]' : `[\n${rows.map((r) => `  ${r}`).join(',\n')}\n]`}\n}\n`;
}
