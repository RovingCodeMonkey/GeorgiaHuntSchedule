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

/** The committed text: two-space JSON with one county per line, as the file is kept by hand. */
export function countyNoticesText(seed: CountyNoticeSeed): string {
  const valid = CountyNoticeSeedSchema.parse(seed);
  const sets = valid.notices.map((set) => {
    const counties = set.counties.map(
      (c) => `        { "county": ${JSON.stringify(c.county)}, "since": ${JSON.stringify(c.since)} }`,
    );
    return [
      '    {',
      `      "kind": ${JSON.stringify(set.kind)},`,
      `      "name": ${JSON.stringify(set.name)},`,
      `      "source_url": ${JSON.stringify(set.source_url)},`,
      `      "as_of": ${JSON.stringify(set.as_of)},`,
      '      "counties": [',
      counties.join(',\n'),
      '      ]',
      '    }',
    ].join('\n');
  });
  return ['{', `  "format": ${JSON.stringify(valid.format)},`, '  "notices": [', sets.join(',\n'), '  ]', '}', ''].join(
    '\n',
  );
}

/** The seed folder's notices as the `CountyNoticeSeedFiles` port. */
export function countyNoticeSeedFiles(seedDir: string): CountyNoticeSeedFiles {
  return {
    read: () => readCountyNotices(seedDir),
    text: (seed) => ({ name: NOTICES_FILE, text: countyNoticesText(seed) }),
  };
}
