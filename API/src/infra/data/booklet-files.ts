/**
 * The committed booklet excerpts: `booklet-YYYY.json` in the seed folder, one hunt year per file, written by
 * `npm run extract-booklet` and `db:seed -- --export`. One excerpt and one link per line, so a re-extraction
 * shows up in git as a readable diff; reading hashes the bytes, so start-up reloads a file only when it changed.
 */
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { BookletSeedSchema, type BookletSeed } from '../../domain/booklet.js';
import type { BookletSeedFiles } from '../../domain/seed.js';

const FILE_PATTERN = /^booklet-(\d{4})\.json$/;
const fileName = (seasonStartYear: number): string => `booklet-${String(seasonStartYear)}.json`;

/** The seed folder's booklet excerpts as the `BookletSeedFiles` port (a missing folder has none). */
export function bookletSeedFiles(dir: string): BookletSeedFiles {
  return {
    async seasons() {
      const names = await readdir(dir).catch(() => [] as string[]);
      return names
        .map((n) => FILE_PATTERN.exec(n)?.[1])
        .filter((y): y is string => y !== undefined)
        .map(Number)
        .sort((a, b) => a - b);
    },

    async read(seasonStartYear: number) {
      const path = join(dir, fileName(seasonStartYear));
      const bytes = await readFile(path).catch(() => null);
      if (bytes === null) return null;
      const parsed = BookletSeedSchema.safeParse(JSON.parse(bytes.toString('utf8')));
      if (!parsed.success) throw new Error(`Invalid seed file ${path}:\n${z.prettifyError(parsed.error)}`);
      return { seed: parsed.data, sha256: createHash('sha256').update(bytes).digest('hex') };
    },

    async write(seed: BookletSeed) {
      await mkdir(dir, { recursive: true });
      const path = join(dir, fileName(seed.seasonStartYear));
      await writeFile(path, bookletText(seed), 'utf8');
      return path;
    },
  };
}

/** The file's text: header fields, then one excerpt and one link per line. */
export function bookletText(seed: BookletSeed): string {
  const valid = BookletSeedSchema.parse(seed);
  const list = (items: readonly unknown[]): string =>
    items.length === 0 ? '[]' : `[\n${items.map((i) => JSON.stringify(i)).join(',\n')}\n]`;
  return (
    '{\n' +
    [
      `"format": ${JSON.stringify(valid.format)}`,
      `"seasonStartYear": ${JSON.stringify(valid.seasonStartYear)}`,
      `"source": ${JSON.stringify(valid.source)}`,
      `"excerpts": ${list(valid.excerpts)}`,
      `"links": ${list(valid.links)}`,
    ].join(',\n') +
    '\n}\n'
  );
}
