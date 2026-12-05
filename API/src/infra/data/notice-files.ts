/**
 * The committed county notices: `county-notices.json` in the seed folder (today Georgia DNR's CWD
 * Management Area counties, copied by hand from georgiawildlife.com/CWD).
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CountyNoticeSeedSchema, type CountyNoticeSeed } from '../../domain/notices.js';
import type { CountyNoticeSeedFiles } from '../../domain/seed.js';

export const NOTICES_FILE = 'county-notices.json';

/** The committed notices; null when the file is missing. */
export async function readCountyNotices(seedDir: string): Promise<CountyNoticeSeed | null> {
  const text = await readFile(join(seedDir, NOTICES_FILE), 'utf8').catch(() => null);
  return text === null ? null : CountyNoticeSeedSchema.parse(JSON.parse(text));
}

/** The seed folder's notices as the `CountyNoticeSeedFiles` port. */
export function countyNoticeSeedFiles(seedDir: string): CountyNoticeSeedFiles {
  return { read: () => readCountyNotices(seedDir) };
}
