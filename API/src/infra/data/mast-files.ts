/**
 * The committed acorn surveys: `mast-ga.json` in the seed folder (Georgia DNR's North Georgia Oak Acorn
 * and Hickory Nut Survey PDFs, transcribed by hand; one survey added each September).
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { MastSeedSchema, type MastSeed } from '../../domain/mast.js';
import type { MastSeedFiles } from '../../domain/seed.js';

export const MAST_FILE = 'mast-ga.json';

/** The committed surveys; null when the file is missing. */
export async function readMast(seedDir: string): Promise<MastSeed | null> {
  const path = join(seedDir, MAST_FILE);
  const text = await readFile(path, 'utf8').catch(() => null);
  if (text === null) return null;
  const parsed = MastSeedSchema.safeParse(JSON.parse(text));
  if (!parsed.success) throw new Error(`Invalid seed file ${path}:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

/** The seed folder's acorn surveys as the `MastSeedFiles` port. */
export function mastSeedFiles(seedDir: string): MastSeedFiles {
  return { read: () => readMast(seedDir) };
}
