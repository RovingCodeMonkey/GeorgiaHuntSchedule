/**
 * The committed trophy antler files: `antlers-ga.json` (the trophy list: each area's best buck and
 * each county's record, first made from the owner's brief) and `deer-registry.json` (the Georgia
 * Deer Registry's rows, without hunters' names).
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  AntlersSeedSchema,
  DeerRegistrySeedSchema,
  type AntlersSeed,
  type DeerRegistrySeed,
} from '../../domain/antlers.js';
import type { AntlersSeedFiles, DeerRegistrySeedFiles } from '../../domain/seed.js';

export const ANTLERS_FILE = 'antlers-ga.json';
export const DEER_REGISTRY_FILE = 'deer-registry.json';

async function readJson(path: string): Promise<unknown> {
  const text = await readFile(path, 'utf8').catch(() => null);
  return text === null ? null : (JSON.parse(text) as unknown);
}

/** The trophy list as committed: one area or county per line, so a diff shows what changed. */
export function antlersText(seed: AntlersSeed): string {
  const valid = AntlersSeedSchema.parse(seed);
  const line = (row: unknown): string => `    ${JSON.stringify(row)}`;
  return [
    '{',
    `  "format": ${JSON.stringify(valid.format)},`,
    `  "source": ${JSON.stringify(valid.source)},`,
    '  "areas": [',
    valid.areas.map(line).join(',\n'),
    '  ],',
    '  "counties": [',
    valid.counties.map(line).join(',\n'),
    '  ]',
    '}',
    '',
  ]
    .filter((l, i, all) => !(l === '' && i < all.length - 1))
    .join('\n');
}

/** The registry rows as committed, one per line. */
export function deerRegistryText(seed: DeerRegistrySeed): string {
  const valid = DeerRegistrySeedSchema.parse(seed);
  return [
    '{',
    `  "format": ${JSON.stringify(valid.format)},`,
    `  "source": ${JSON.stringify(valid.source)},`,
    '  "rows": [',
    valid.rows.map((r) => `    ${JSON.stringify(r)}`).join(',\n'),
    '  ]',
    '}',
    '',
  ]
    .filter((l, i, all) => !(l === '' && i < all.length - 1))
    .join('\n');
}

export function antlersSeedFiles(seedDir: string): AntlersSeedFiles {
  const path = join(seedDir, ANTLERS_FILE);
  return {
    read: async () => {
      const json = await readJson(path);
      return json === null ? null : AntlersSeedSchema.parse(json);
    },
    write: async (seed) => {
      await writeFile(path, antlersText(seed));
      return path;
    },
    text: (seed) => ({ name: ANTLERS_FILE, text: antlersText(seed) }),
  };
}

export function deerRegistrySeedFiles(seedDir: string): DeerRegistrySeedFiles {
  const path = join(seedDir, DEER_REGISTRY_FILE);
  return {
    read: async () => {
      const json = await readJson(path);
      return json === null ? null : DeerRegistrySeedSchema.parse(json);
    },
    write: async (seed) => {
      await writeFile(path, deerRegistryText(seed));
      return path;
    },
    text: (seed) => ({ name: DEER_REGISTRY_FILE, text: deerRegistryText(seed) }),
  };
}
