/**
 * Harvest seed files: one season's raw check-in summaries per file (`seed/harvest-2025.json`),
 * exactly as the source returned them, committed to git. Start-up replays them through the same
 * matching as a live import, so a fresh database gets statistics and history without calling the
 * source, and matching improvements apply on the next load. Rows are written one per line, so a
 * re-fetch shows up in git as a readable diff.
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { HarvestSourceRow } from '../../domain/harvest.js';
import type { HarvestSeed, HarvestSeedFiles } from '../../domain/seed.js';

const SEED_FORMAT = 1;
const FILE_PATTERN = /^harvest-(\d{4})\.json$/;

const count = z.number().int().min(0).nullable();
const RowSchema = z.object({
  objectId: z.number().int(),
  wmaName: z.string(),
  hunt: z.string(),
  numHunters: count,
  numBucks: count,
  numDoes: count,
  totalDeer: count,
  totalBears: count,
}) satisfies z.ZodType<HarvestSourceRow>;

const HarvestSeedSchema = z.object({
  format: z.literal(SEED_FORMAT),
  seasonStartYear: z.number().int(),
  /** Where the rows came from (the feature layer's URL). */
  source: z.string(),
  /** ISO timestamp of the fetch. */
  fetchedAt: z.string(),
  rows: z.array(RowSchema),
});

const fileName = (seasonStartYear: number): string => `harvest-${String(seasonStartYear)}.json`;

/** Harvest seed files in `dir` (a missing directory simply has none). */
export function harvestSeedFiles(dir: string): HarvestSeedFiles {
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
      const parsed = HarvestSeedSchema.safeParse(JSON.parse(await readFile(path, 'utf8')));
      if (!parsed.success) throw new Error(`Invalid harvest seed file ${path}:\n${z.prettifyError(parsed.error)}`);
      const { format: _format, ...seed } = parsed.data;
      return seed;
    },

    async write(seed: HarvestSeed) {
      await mkdir(dir, { recursive: true });
      const header = {
        format: SEED_FORMAT,
        seasonStartYear: seed.seasonStartYear,
        source: seed.source,
        fetchedAt: seed.fetchedAt,
      };
      const head = JSON.stringify(header).slice(0, -1); // reopen the object to append the rows
      const rows = [...seed.rows]
        .sort((a, b) => a.objectId - b.objectId)
        .map((r) => JSON.stringify(RowSchema.parse(r)))
        .join(',\n');
      const path = join(dir, fileName(seed.seasonStartYear));
      await writeFile(path, `${head},"rows":[\n${rows}\n]}\n`, 'utf8');
      return path;
    },
  };
}
