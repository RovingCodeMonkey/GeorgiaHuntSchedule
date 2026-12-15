import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { ValidationError } from '../../src/domain/errors.js';
import { NOTICES_FORMAT, type CountyNoticeSeed, type CountyNoticeSet } from '../../src/domain/notices.js';
import type { HuntInput, Stores } from '../../src/domain/stores.js';
import { countyNoticesText, readCountyNotices } from '../../src/infra/data/notice-files.js';
import { readCountyNames } from '../../src/infra/data/zone-map-files.js';
import { createLogger } from '../../src/lib/logger.js';
import {
  applyLoad,
  currentInput,
  seedFileOf,
  stageForm,
  syncSeedLoads,
} from '../../src/services/data-sources/loads.js';
import type { DataSourceDeps } from '../../src/services/data-sources/types.js';
import { memoryStores } from '../helpers/stores.js';

const STAFF = { userId: 'u1', label: 'staff@example.org', requestId: null };

const list = (counties: readonly string[], since: string | null = null): CountyNoticeSet => ({
  kind: 'cwd',
  name: 'Chronic Wasting Disease Management Area',
  source_url: 'https://georgiawildlife.com/CWD',
  as_of: '2026-11-13',
  counties: counties.map((county) => ({ county, since })),
});

const deer = (location_name: string, publicLandKey: string): HuntInput => ({
  location_type: 'WMA',
  location_name,
  counties: [],
  animal: 'Deer',
  weapon_type: 'Archery',
  start_date: '2026-09-12',
  end_date: '2026-10-16',
  specifications: [],
  bag_limit_notes: '',
  source_page: 1,
  source_text: location_name,
  publicLandKey,
});

describe('CWD Management Area as a data source', () => {
  let stores: Stores;
  let seed: CountyNoticeSeed | null;
  let deps: DataSourceDeps;

  beforeEach(async () => {
    stores = memoryStores();
    await stores.publicLands.upsertLands([
      { name: 'Grand Bay WMA', locationType: 'WMA', zones: [], counties: ['Lowndes', 'Lanier'], position: null },
      { name: 'Broxton Rocks', locationType: 'WMA', zones: [], counties: ['Coffee'], position: null },
    ]);
    await stores.hunts.importSeason({
      seasonStartYear: 2026,
      sourceFile: '2026.pdf',
      fileSha256: '2026',
      llmCalls: 0,
      warnings: [],
      records: [deer('Grand Bay WMA', 'GRAND BAY WMA'), deer('Broxton Rocks', 'BROXTON ROCKS')],
    });
    seed = { format: NOTICES_FORMAT, notices: [list(['Lowndes'])] };
    deps = {
      stores,
      profile: georgiaProfile,
      logger: createLogger('error'),
      harvestSource: null,
      harvestSourceUrl: null,
      harvestSeeds: null,
      turkeySource: null,
      turkeySeeds: null,
      wmaInfoSource: null,
      wmaInfoSeeds: null,
      landOutlineSource: null,
      landShapeSeeds: null,
      landAreaSeeds: null,
      rutSeeds: null,
      mastSeeds: null,
      bearSeeds: null,
      noticeSeeds: {
        read: () => Promise.resolve(seed),
        text: (s) => ({ name: 'county-notices.json', text: countyNoticesText(s) }),
      },
      countyNames: () => readCountyNames('seed'),
      countyOutlines: () => Promise.resolve(null),
      archive: null,
      probes: null,
    };
  });
  afterEach(async () => {
    await stores.close();
  });

  const counties = async (): Promise<string[]> => (await stores.notices.list()).map((n) => n.county);

  it('applies the committed list, takes a staff form, and then only stages a changed file', async () => {
    expect(await syncSeedLoads(deps, ['cwd'])).toEqual({ applied: ['cwd'], staged: [], adopted: [] });
    expect(await counties()).toEqual(['Lowndes']);
    expect(await syncSeedLoads(deps, ['cwd'])).toEqual({ applied: [], staged: [], adopted: [] });

    // Staff add Coffee: the preview names its land and the deer hunt gaining the notice.
    expect(await currentInput('cwd', null, deps)).toEqual(list(['Lowndes']));
    const load = await stageForm('cwd', null, list(['Lowndes', 'coffee'], '2026-11-13'), deps, STAFF);
    expect(load).toMatchObject({ origin: 'form', status: 'staged', sourceUrl: 'https://georgiawildlife.com/CWD' });
    expect(load.preview.counts).toEqual({ added: 1, changed: 1, removed: 0, unchanged: 0 });
    expect(load.preview.changes.find((c) => c.kind === 'added')?.after).toEqual({
      County: 'Coffee',
      Since: '2026-11-13',
      'Public lands': 'Broxton Rocks',
    });
    expect(load.preview.facts).toEqual([
      { label: 'Counties', value: 2 },
      { label: 'Public lands in them', value: 2 },
      { label: 'Deer hunts gaining the notice (2026–2027)', value: 1 },
      { label: 'Deer hunts losing it', value: 0 },
    ]);
    expect(load.preview.errors).toEqual([]);
    await applyLoad(load.id, deps, STAFF);
    expect(await counties()).toEqual(['Coffee', 'Lowndes']);

    // A changed committed file no longer overwrites what staff applied: it waits for review.
    seed = { format: NOTICES_FORMAT, notices: [list(['Lowndes', 'Cook'])] };
    expect(await syncSeedLoads(deps, ['cwd'])).toEqual({ applied: [], staged: ['cwd'], adopted: [] });
    expect(await counties()).toEqual(['Coffee', 'Lowndes']);

    // The load's seed file is the committed format.
    const file = await seedFileOf(load.id, deps);
    expect(file.name).toBe('county-notices.json');
    expect(JSON.parse(file.text)).toEqual({
      format: NOTICES_FORMAT,
      notices: [list(['Lowndes', 'coffee'], '2026-11-13')],
    });
  });

  it('adopts a list stored before loads were recorded', async () => {
    await stores.notices.replace(list(['Lowndes']));
    expect(await syncSeedLoads(deps, ['cwd'])).toEqual({ applied: [], staged: [], adopted: ['cwd'] });
  });

  it('refuses a county Georgia lacks, a county twice and an empty list', async () => {
    await syncSeedLoads(deps, ['cwd']);
    const load = await stageForm('cwd', null, list(['Lowndes', 'Atlantis']), deps, STAFF);
    expect(load.preview.errors).toEqual(["Atlantis isn't one of our Georgia counties"]);
    await expect(applyLoad(load.id, deps, STAFF)).rejects.toBeInstanceOf(ValidationError);
    await expect(stageForm('cwd', null, list(['Lowndes', 'LOWNDES']), deps, STAFF)).rejects.toThrow(
      /LOWNDES is listed twice/,
    );
    await expect(stageForm('cwd', null, list([]), deps, STAFF)).rejects.toBeInstanceOf(ValidationError);
    await expect(stageForm('cwd', 2025, list(['Lowndes']), deps, STAFF)).rejects.toThrow(/has no seasons/);
  });

  it('warns when many counties are added at once', async () => {
    await syncSeedLoads(deps, ['cwd']);
    const load = await stageForm(
      'cwd',
      null,
      list(['Lowndes', 'Bibb', 'Clay', 'Cobb', 'Dade', 'Early', 'Floyd']),
      deps,
      STAFF,
    );
    expect(load.preview.warnings).toEqual(["6 counties added at once: check them against DNR's page"]);
  });
});

describe('committed county notices file', () => {
  it('is written back exactly as committed', async () => {
    const seed = await readCountyNotices('seed');
    if (!seed) throw new Error('seed/county-notices.json is missing');
    expect(countyNoticesText(seed)).toBe(await readFile('seed/county-notices.json', 'utf8'));
  });
});
