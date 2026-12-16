/**
 * The committed Corps hunting areas: `corps-hunting-areas.geojson` in the seed folder, written by
 * `npm run import-corps-maps` from the sources in `corps-map-sources.json`. One feature per line, so a
 * new map shows up in git area by area.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { CorpsAreasSeedSchema, type CorpsAreasSeed } from '../../domain/corps-areas.js';
import { CorpsMapSourcesSchema, type CorpsMapSources } from '../../domain/corps-map-sources.js';
import type { CorpsAreasSeedFiles } from '../../domain/seed.js';

export const CORPS_AREAS_FILE = 'corps-hunting-areas.geojson';

/** The committed areas; null when the file is missing. */
export async function readCorpsAreas(seedDir: string): Promise<CorpsAreasSeed | null> {
  const path = join(seedDir, CORPS_AREAS_FILE);
  const text = await readFile(path, 'utf8').catch(() => null);
  if (text === null) return null;
  const parsed = CorpsAreasSeedSchema.safeParse(JSON.parse(text));
  if (!parsed.success) throw new Error(`Invalid seed file ${path}:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

export const CORPS_MAP_SOURCES_FILE = 'corps-map-sources.json';

/** Where each project's areas come from (`domain/corps-map-sources.ts`). */
export async function readCorpsMapSources(seedDir: string): Promise<CorpsMapSources> {
  const path = join(seedDir, CORPS_MAP_SOURCES_FILE);
  const parsed = CorpsMapSourcesSchema.safeParse(JSON.parse(await readFile(path, 'utf8')));
  if (!parsed.success) throw new Error(`Invalid seed file ${path}:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

/** The seed folder's Corps hunting areas as the `CorpsAreasSeedFiles` port. */
export function corpsAreasSeedFiles(seedDir: string): CorpsAreasSeedFiles {
  return { read: () => readCorpsAreas(seedDir) };
}

export async function writeCorpsAreas(seedDir: string, seed: CorpsAreasSeed): Promise<string> {
  await mkdir(seedDir, { recursive: true });
  const path = join(seedDir, CORPS_AREAS_FILE);
  await writeFile(path, corpsAreasText(seed), 'utf8');
  return path;
}

/** The file's text: header fields, then one feature per line. */
export function corpsAreasText(seed: CorpsAreasSeed): string {
  const valid = CorpsAreasSeedSchema.parse(seed);
  const features =
    valid.features.length === 0 ? '[]' : `[\n${valid.features.map((f) => JSON.stringify(f)).join(',\n')}\n]`;
  return (
    '{\n' +
    [
      `"type": ${JSON.stringify(valid.type)}`,
      `"format": ${JSON.stringify(valid.format)}`,
      `"source": ${JSON.stringify(valid.source, null, 2)}`,
      `"features": ${features}`,
    ].join(',\n') +
    '\n}\n'
  );
}
