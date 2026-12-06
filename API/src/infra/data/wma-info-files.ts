/**
 * The committed DNR property info: `wma-info.json` in the seed folder, written by
 * `npm run import-wma-info`. Rows are written one per line, so a re-fetch shows up in git as a
 * readable diff.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { WmaInfoSeedFiles } from '../../domain/seed.js';
import { WmaInfoSeedSchema, type WmaInfoSeed } from '../../domain/wma-info.js';

export const WMA_INFO_FILE = 'wma-info.json';

/** The seed folder's property info as the `WmaInfoSeedFiles` port. */
export function wmaInfoSeedFiles(dir: string): WmaInfoSeedFiles {
  const path = join(dir, WMA_INFO_FILE);
  return {
    async read() {
      const text = await readFile(path, 'utf8').catch(() => null);
      if (text === null) return null;
      const parsed = WmaInfoSeedSchema.safeParse(JSON.parse(text));
      if (!parsed.success) throw new Error(`Invalid seed file ${path}:\n${z.prettifyError(parsed.error)}`);
      return parsed.data;
    },

    async write(seed: WmaInfoSeed) {
      await mkdir(dir, { recursive: true });
      await writeFile(path, wmaInfoText(seed), 'utf8');
      return path;
    },

    text: (seed) => ({ name: WMA_INFO_FILE, text: wmaInfoText(seed) }),
  };
}

/** The committed text: one row per line. */
export function wmaInfoText(seed: WmaInfoSeed): string {
  const valid = WmaInfoSeedSchema.parse(seed);
  const rows =
    valid.rows.length === 0 ? '[]' : `[\n${valid.rows.map((r) => `  ${JSON.stringify(r)}`).join(',\n')}\n]`;
  return (
    '{\n' +
    [
      `"format": ${JSON.stringify(valid.format)}`,
      `"source": ${JSON.stringify(valid.source)}`,
      `"fetched_at": ${JSON.stringify(valid.fetched_at)}`,
      `"rows": ${rows}`,
    ].join(',\n') +
    '\n}\n'
  );
}
