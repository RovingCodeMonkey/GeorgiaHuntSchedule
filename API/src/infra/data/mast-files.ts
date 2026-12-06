/**
 * The committed acorn surveys: `mast-ga.json` in the seed folder (Georgia DNR's North Georgia Oak Acorn
 * and Hickory Nut Survey PDFs, transcribed by hand; one survey added each September).
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { MultiPolygon, Polygon } from 'geojson';
import { z } from 'zod';
import { MastSeedSchema, type MastSeed } from '../../domain/mast.js';
import type { EcoregionShapes, MastSeedFiles } from '../../domain/seed.js';
import { inline } from './inline-json.js';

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

/** EPA's Level IV ecoregions of Georgia (`scripts/ecoregions-to-geojson.mjs`; public domain). */
export const ECOREGIONS_FILE = 'ga-ecoregions.geojson';

const EcoregionsSchema = z.object({
  type: z.literal('FeatureCollection'),
  features: z.array(
    z.object({
      type: z.literal('Feature'),
      properties: z.object({ l3_code: z.string().min(1), l4_code: z.string().min(1) }).loose(),
      geometry: z.object({ type: z.enum(['Polygon', 'MultiPolygon']), coordinates: z.array(z.unknown()) }),
    }),
  ),
});

/** The ecoregion outlines; null when the file is missing. */
export async function readEcoregions(seedDir: string): Promise<EcoregionShapes | null> {
  const path = join(seedDir, ECOREGIONS_FILE);
  const text = await readFile(path, 'utf8').catch(() => null);
  if (text === null) return null;
  const parsed = EcoregionsSchema.safeParse(JSON.parse(text));
  if (!parsed.success) throw new Error(`Invalid seed file ${path}:\n${z.prettifyError(parsed.error)}`);
  return {
    features: parsed.data.features.map((f) => ({
      properties: { l3: f.properties.l3_code, l4: f.properties.l4_code },
      geometry: f.geometry as Polygon | MultiPolygon,
    })),
  };
}

/** The committed text: one route or rating row per line, as transcribed. */
export function mastText(seed: MastSeed): string {
  const valid = MastSeedSchema.parse(seed);
  const rows = (items: readonly unknown[], indent: string): string =>
    items.map((item) => `${indent}${inline(item)}`).join(',\n');
  const surveys = valid.surveys.map((s) =>
    [
      '    {',
      `      "season": ${String(s.season)},`,
      `      "surveyed_on": ${JSON.stringify(s.surveyed_on)},`,
      `      "pdf": ${JSON.stringify(s.pdf)},`,
      '      "routes": [',
      rows(s.routes, '        '),
      '      ],',
      '      "ecoregions": [',
      rows(s.ecoregions, '        '),
      '      ],',
      `      "north_georgia": ${inline(s.north_georgia)}`,
      '    }',
    ].join('\n'),
  );
  return [
    '{',
    `  "format": ${JSON.stringify(valid.format)},`,
    `  "source": ${inline(valid.source)},`,
    '  "routes": [',
    rows(valid.routes, '    '),
    '  ],',
    '  "surveys": [',
    surveys.join(',\n'),
    '  ]',
    '}',
    '',
  ].join('\n');
}

/** The seed folder's acorn surveys and ecoregion outlines as the `MastSeedFiles` port. */
export function mastSeedFiles(seedDir: string): MastSeedFiles {
  return {
    read: () => readMast(seedDir),
    ecoregions: () => readEcoregions(seedDir),
    text: (seed) => ({ name: MAST_FILE, text: mastText(seed) }),
  };
}
