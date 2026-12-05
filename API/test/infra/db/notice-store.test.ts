import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { noticesFor, type CountyNoticeSet } from '../../../src/domain/notices.js';
import type { AuditActor, Stores } from '../../../src/domain/stores.js';
import { readCountyNotices } from '../../../src/infra/data/notice-files.js';
import { readCountyShapes } from '../../../src/infra/data/zone-map-files.js';
import { createLogger } from '../../../src/lib/logger.js';
import { parseLocationsCsv } from '../../../src/services/locations.js';
import { seedCountyNotices } from '../../../src/services/seed.js';
import { memoryStores } from '../../helpers/stores.js';

const actor: AuditActor = { userId: 'u1', label: 'staff@example.org', requestId: null };
const URL_CWD = 'https://georgiawildlife.com/CWD';

const cwd = (counties: CountyNoticeSet['counties']): CountyNoticeSet => ({
  kind: 'cwd',
  name: 'Chronic Wasting Disease Management Area',
  source_url: URL_CWD,
  as_of: '2026-11-13',
  counties,
});

describe('county notice store', () => {
  let stores: Stores;
  beforeEach(() => {
    stores = memoryStores();
  });
  afterEach(async () => {
    await stores.close();
  });

  it('replaces a kind’s counties and lists them by name, matching county spellings', async () => {
    expect(await stores.notices.list()).toEqual([]);
    await stores.notices.replace(cwd([{ county: 'Lowndes', since: null }]));
    await stores.notices.replace(
      cwd([
        { county: 'lowndes', since: null },
        { county: 'Cook', since: '2026-11-13' },
      ]),
    );
    expect(await stores.notices.list()).toEqual([
      { kind: 'cwd', county: 'Cook', since: '2026-11-13', sourceUrl: URL_CWD },
      { kind: 'cwd', county: 'Lowndes', since: null, sourceUrl: URL_CWD },
    ]);
  });

  it('follows county merges, and a county under a notice cannot be deleted', async () => {
    await stores.notices.replace(cwd([{ county: 'Cook', since: null }]));
    const cookId = (await stores.lookups.list('county')).find((c) => c.name === 'Cook')?.id ?? 0;
    await expect(stores.lookups.remove('county', cookId, actor)).rejects.toMatchObject({
      code: 'CONFLICT',
      message: expect.stringContaining('county notices') as string,
    });
    const typo = await stores.lookups.create('county', 'Cooke', actor);
    await stores.lookups.merge('county', cookId, typo.id, actor);
    expect((await stores.notices.list()).map((n) => n.county)).toEqual(['Cooke']);
  });

  it('gives lands’ counties and a hunt year’s zone counties', async () => {
    await stores.publicLands.upsertLands([
      {
        name: 'Grand Bay WMA',
        locationType: 'WMA',
        zones: [],
        counties: ['Lowndes', 'Lanier'],
        position: { lat: 30.9, lon: -83.2 },
      },
    ]);
    const landId = 1; // the only land of a fresh database
    expect([...(await stores.notices.landCounties([landId, 99])).values()].map((c) => [...c].sort())).toEqual([
      ['Lanier', 'Lowndes'],
    ]);
    await stores.zoneMaps.replace('deer-zones', {
      format: 1,
      seasonStartYear: 2026,
      source: { file: '2026.pdf', page: 1 },
      zones: [{ name: 'Cyan', color: '#00ffff', locationName: 'Zone Cyan', counties: ['Cook', 'Tift'] }],
    });
    const zones = await stores.notices.zoneCounties(2026, ['Zone Cyan', 'Zone Gray']);
    expect([...zones.entries()].map(([k, v]) => [k, [...v].sort()])).toEqual([['Zone Cyan', ['Cook', 'Tift']]]);
    expect((await stores.notices.zoneCounties(2025, ['Zone Cyan'])).size).toBe(0);
  });

  it('loads the committed notices when they differ from the stored ones, and only then', async () => {
    const logger = createLogger('error');
    let seed = { format: 'ga-hunts/county-notices/v1' as const, notices: [cwd([{ county: 'Lowndes', since: null }])] };
    const seeds = { read: () => Promise.resolve(seed) };
    expect(await seedCountyNotices(stores, seeds, logger)).toEqual(['cwd']);
    expect(await seedCountyNotices(stores, seeds, logger)).toEqual([]);
    seed = {
      ...seed,
      notices: [
        cwd([
          { county: 'Lowndes', since: null },
          { county: 'Coffee', since: '2026-11-13' },
        ]),
      ],
    };
    expect(await seedCountyNotices(stores, seeds, logger)).toEqual(['cwd']);
    expect((await stores.notices.list()).map((n) => n.county)).toEqual(['Coffee', 'Lowndes']);
  });
});

describe('committed county notices (seed/county-notices.json)', () => {
  it('lists DNR’s CWD Management Area as of Nov 13, 2026, spelled as the county outlines', async () => {
    const seed = await readCountyNotices('seed');
    const outlines = await readCountyShapes('seed');
    const names = new Set(outlines?.features.map((f) => f.properties.name));
    const set = seed?.notices[0];
    expect(set?.kind).toBe('cwd');
    expect(set?.counties.map((c) => c.county)).toEqual(['Atkinson', 'Berrien', 'Coffee', 'Cook', 'Lanier', 'Lowndes']);
    expect(set?.counties.filter((c) => !names.has(c.county))).toEqual([]);
  });

  it('puts these public lands in the CWD area (a county change shows up here)', async () => {
    const seed = await readCountyNotices('seed');
    const notices = (seed?.notices ?? []).flatMap((set) =>
      set.counties.map((c) => ({ kind: set.kind, county: c.county, since: c.since, sourceUrl: set.source_url })),
    );
    const locations = parseLocationsCsv(await readFile('data/ga-locations-2026.csv', 'utf8'));
    const inside = locations
      .map((l) => ({ name: l.name, counties: noticesFor(l.counties, notices, 'Deer')[0]?.counties ?? [] }))
      .filter((l) => l.counties.length > 0)
      .map((l) => `${l.name}: ${l.counties.join(', ')}`)
      .sort();
    expect(inside).toMatchInlineSnapshot(`
      [
        "GRAND BAY WMA: Lanier, Lowndes",
        "LOLA TRACT VPA: Lowndes",
        "PARADISE PFA: Berrien",
        "SPARKS CUT OFF VPA: Cook",
      ]
    `);
  });
});
