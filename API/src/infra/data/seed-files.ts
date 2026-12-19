/**
 * Seed files: one verified hunt year per file (`seed/hunts-2026.json`), committed to git.
 * Each file holds a `SeasonImport` (the shape a booklet import stores) and is replayed through
 * `HuntStore.importSeason`. Records are written one per line, so a re-import shows up in git
 * as a readable diff.
 */
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { HuntRecordSchema } from '../../domain/hunt.js';
import type { SeedFiles } from '../../domain/seed.js';
import { HUNT_ORIGINS, type SeasonImport } from '../../domain/stores.js';

const SEED_FORMAT = 1;
const FILE_PATTERN = /^hunts-(\d{4})\.json$/;

const SeedFileSchema = z.object({
  format: z.literal(SEED_FORMAT),
  seasonStartYear: z.number().int(),
  source: z.object({
    file: z.string(),
    sha256: z.string(),
    llmCalls: z.number().int().min(0),
    warnings: z.array(z.string()),
  }),
  records: z.array(
    HuntRecordSchema.and(
      z.object({
        publicLandKey: z.string().nullable(),
        /** Present only on staff rows ("manual"), which re-imports keep. */
        origin: z.enum(HUNT_ORIGINS).optional(),
      }),
    ),
  ),
});

const fileName = (seasonStartYear: number): string => `hunts-${String(seasonStartYear)}.json`;

/** Seed files in `dir` (a missing directory simply has none). */
export function seedFiles(dir: string): SeedFiles {
  return {
    async seasons() {
      let names: string[];
      try {
        names = await readdir(dir);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw err;
      }
      return names
        .flatMap((name) => {
          const year = FILE_PATTERN.exec(name)?.[1];
          return year ? [Number(year)] : [];
        })
        .sort((a, b) => a - b);
    },

    async read(seasonStartYear) {
      const path = join(dir, fileName(seasonStartYear));
      const parsed = SeedFileSchema.safeParse(JSON.parse(await readFile(path, 'utf8')));
      if (!parsed.success) throw new Error(`Invalid seed file ${path}:\n${z.prettifyError(parsed.error)}`);
      const { source, records } = parsed.data;
      return {
        seasonStartYear: parsed.data.seasonStartYear,
        sourceFile: source.file,
        fileSha256: source.sha256,
        llmCalls: source.llmCalls,
        warnings: source.warnings,
        records,
      };
    },

    async sha256(seasonStartYear) {
      const text = await readFile(join(dir, fileName(seasonStartYear)), 'utf8');
      return createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');
    },

    async write(season: SeasonImport) {
      await mkdir(dir, { recursive: true });
      const header = {
        format: SEED_FORMAT,
        seasonStartYear: season.seasonStartYear,
        source: {
          file: season.sourceFile,
          sha256: season.fileSha256,
          llmCalls: season.llmCalls,
          warnings: season.warnings,
        },
      };
      const head = JSON.stringify(header).slice(0, -1); // reopen the object to append the records
      const records = season.records.map((r) => JSON.stringify(r)).join(',\n');
      const path = join(dir, fileName(season.seasonStartYear));
      await writeFile(path, `${head},"records":[\n${records}\n]}\n`, 'utf8');
      return path;
    },
  };
}
