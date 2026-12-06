/**
 * Turkey seed files: one spring of DNR's Game Check turkey figures per file
 * (`seed/turkey-spring-2025.json`), written by `npm run import-turkey` and committed, so a fresh
 * database gets them without calling the service. Rows are written one per line, so a re-fetch
 * shows up in git as a readable diff.
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { TurkeySpringSchema, type TurkeySpring } from '../../domain/county-harvest.js';
import type { TurkeySeedFiles } from '../../domain/seed.js';

const FILE_PATTERN = /^turkey-spring-(\d{4})\.json$/;
const fileName = (spring: number): string => `turkey-spring-${String(spring)}.json`;

/** Turkey seed files in `dir` (a missing directory simply has none). */
export function turkeySeedFiles(dir: string): TurkeySeedFiles {
  return {
    async springs() {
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

    async read(spring) {
      const path = join(dir, fileName(spring));
      const parsed = TurkeySpringSchema.safeParse(JSON.parse(await readFile(path, 'utf8')));
      if (!parsed.success) throw new Error(`Invalid turkey seed file ${path}:\n${z.prettifyError(parsed.error)}`);
      return parsed.data;
    },

    async write(spring: TurkeySpring) {
      await mkdir(dir, { recursive: true });
      const path = join(dir, fileName(spring.spring));
      await writeFile(path, turkeySpringText(spring), 'utf8');
      return path;
    },

    text: (spring) => ({ name: fileName(spring.spring), text: turkeySpringText(spring) }),
  };
}

/** The committed text: one row per line. */
export function turkeySpringText(spring: TurkeySpring): string {
  const valid = TurkeySpringSchema.parse(spring);
  const list = (rows: readonly unknown[]): string =>
    rows.length === 0 ? '[]' : `[\n${rows.map((r) => `  ${JSON.stringify(r)}`).join(',\n')}\n]`;
  return (
    '{\n' +
    [
      `"format": ${JSON.stringify(valid.format)}`,
      `"source": ${JSON.stringify(valid.source)}`,
      `"spring": ${String(valid.spring)}`,
      `"season": ${String(valid.season)}`,
      `"fetched_at": ${JSON.stringify(valid.fetched_at)}`,
      `"counties": ${list(valid.counties)}`,
      `"wmas": ${list(valid.wmas)}`,
      `"brood": ${list(valid.brood)}`,
    ].join(',\n') +
    '\n}\n'
  );
}
