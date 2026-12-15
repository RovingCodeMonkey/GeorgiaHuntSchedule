import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { CORPS_LANDS_FORMAT, type CorpsLandsSeed, type CorpsProject } from '../../src/domain/corps.js';
import { ConflictError } from '../../src/domain/errors.js';
import type { HuntInput, StoredHunt, Stores } from '../../src/domain/stores.js';
import { corpsLandsText } from '../../src/infra/data/corps-files.js';
import { createLogger } from '../../src/lib/logger.js';
import { huntCorps, landCorps, rebuildCorpsHunts } from '../../src/services/corps.js';
import { applyLoad, seedFileOf, stageForm, syncSeedLoads } from '../../src/services/data-sources/loads.js';
import type { DataSourceDeps } from '../../src/services/data-sources/types.js';
import { memoryStores } from '../helpers/stores.js';

const STAFF = { userId: 'u1', label: 'staff@example.org', requestId: null };
const LAKE = 'Allatoona Lake (USACE)';

const project = (over: Partial<CorpsProject> = {}): CorpsProject => ({
  key: 'allatoona',
  land: LAKE,
  name: 'Allatoona Lake',
  phone: '678-721-6700',
  url: 'https://www.sam.usace.army.mil/Missions/Civil-Works/Recreation/Allatoona-Lake/',
  permit: { needed: 'yes', text: '$25 a season', url: 'https://www.recreation.gov/permits/5161616' },
  rules: ['Hunting only in the designated areas'],
  hunts: [{ animal: 'Deer', weapon: 'Archery', during: null, note: 'Only in the designated areas' }],
  sources: [],
  as_of: '2026-12-15',
  ...over,
});

const seedOf = (projects: CorpsProject[]): CorpsLandsSeed => ({ format: CORPS_LANDS_FORMAT, projects });

const zoneHunt = (over: Partial<HuntInput>): HuntInput => ({
  location_type: 'Statewide',
  location_name: 'Statewide',
  counties: [],
  animal: 'Deer',
  weapon_type: 'Archery',
  start_date: '2026-09-12',
  end_date: '2026-10-09',
  specifications: [],
  bag_limit_notes: '',
  source_page: 15,
  source_text: 'Archery',
  publicLandKey: null,
  ...over,
});

describe('Corps of Engineers lakes', () => {
  let stores: Stores;
  let seed: CorpsLandsSeed | null;
  let deps: DataSourceDeps;

  const corpsHunts = async (): Promise<StoredHunt[]> =>
    (await stores.hunts.searchHunts({ seasonStartYears: [2026], origins: ['corps-rule'] }, { limit: 100 })).hunts;

  beforeEach(async () => {
    stores = memoryStores();
    await stores.publicLands.upsertLands([
      { name: LAKE, locationType: 'Federal Land', zones: [], counties: ['Bartow', 'Cherokee'], position: null },
    ]);
    await stores.hunts.importSeason({
      seasonStartYear: 2026,
      sourceFile: '2026.pdf',
      fileSha256: '2026',
      llmCalls: 0,
      warnings: [],
      records: [
        zoneHunt({}),
        zoneHunt({ weapon_type: 'Firearms', start_date: '2026-10-17', end_date: '2027-01-10' }),
        zoneHunt({ location_name: 'Statewide (Private Lands)', end_date: '2027-01-31' }),
      ],
    });
    seed = seedOf([project()]);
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
      noticeSeeds: null,
      corpsSeeds: {
        read: () => Promise.resolve(seed),
        text: (s) => ({ name: 'corps-lands.json', text: corpsLandsText(s) }),
      },
      countyNames: () => Promise.resolve([]),
      countyOutlines: () => Promise.resolve(null),
      archive: null,
      probes: null,
    };
  });
  afterEach(async () => {
    await stores.close();
  });

  it('applies the committed list and makes the project’s hunts from Georgia’s seasons', async () => {
    expect(await syncSeedLoads(deps, ['corps-lands'])).toEqual({ applied: ['corps-lands'], staged: [], adopted: [] });
    const made = await corpsHunts();
    // Archery through every deer season; the week between them (no season) stays closed.
    expect(made.map((h) => [h.location_name, h.animal, h.weapon_type, h.start_date, h.end_date])).toEqual([
      [LAKE, 'Deer', 'Archery', '2026-09-12', '2026-10-09'],
      [LAKE, 'Deer', 'Archery', '2026-10-17', '2027-01-10'],
    ]);
    expect(made[0]).toMatchObject({
      origin: 'corps-rule',
      location_type: 'Federal Land',
      bag_limit_notes: 'Only in the designated areas',
    });

    // The site's DTOs name the project; the land's lists the hunts its rules allow.
    const [hunt] = made;
    if (!hunt) throw new Error('no hunt');
    expect((await huntCorps(stores, made)).get(hunt.id)).toMatchObject({
      key: 'allatoona',
      rule_made: true,
      permit: { needed: 'yes', text: '$25 a season' },
    });
    expect(await landCorps(stores, hunt.publicLandId ?? 0)).toMatchObject({
      name: 'Allatoona Lake',
      hunts: [{ animal: 'Deer', weapon: 'Archery', during: null, note: 'Only in the designated areas' }],
    });

    // A rebuild keeps the id; staff can't edit a rule-made hunt.
    await rebuildCorpsHunts(stores, georgiaProfile.corps, 2026);
    expect((await corpsHunts()).map((h) => h.id)).toEqual(made.map((h) => h.id));
    await expect(stores.hunts.deleteHunt(hunt.id, hunt.version, STAFF)).rejects.toBeInstanceOf(ConflictError);
  });

  it('previews a staff edit, refuses an unknown land, and writes the seed file back', async () => {
    await syncSeedLoads(deps, ['corps-lands']);
    const edited = seedOf([
      project({ hunts: [{ animal: 'Deer', weapon: null, during: null, note: null }] }),
      project({ key: 'nowhere', land: 'Nowhere Lake (USACE)', name: 'Nowhere Lake' }),
    ]);
    const bad = await stageForm('corps-lands', null, edited, deps, STAFF);
    expect(bad.preview.errors).toEqual(['Nowhere Lake: no public land is named “Nowhere Lake (USACE)”']);

    const load = await stageForm('corps-lands', null, seedOf([edited.projects[0] ?? project()]), deps, STAFF);
    expect(load.preview.errors).toEqual([]);
    expect(load.preview.counts).toEqual({ added: 0, changed: 1, removed: 0, unchanged: 0 });
    expect(load.preview.facts).toContainEqual({ label: 'Corps hunts (2026–2027)', value: 2 });
    await applyLoad(load.id, deps, STAFF);
    expect((await corpsHunts()).map((h) => [h.weapon_type, h.start_date, h.end_date])).toEqual([
      ['Archery', '2026-09-12', '2026-10-09'],
      ['Firearms', '2026-10-17', '2027-01-10'],
    ]);
    const file = await seedFileOf(load.id, deps);
    expect(file.name).toBe('corps-lands.json');
    expect(JSON.parse(file.text)).toEqual(seedOf([edited.projects[0] ?? project()]));
  });

  it('steps aside where the booklet lists the animal at the lake', async () => {
    await syncSeedLoads(deps, ['corps-lands']);
    await stores.hunts.importSeason({
      seasonStartYear: 2026,
      sourceFile: '2026b.pdf',
      fileSha256: '2026b',
      llmCalls: 0,
      warnings: [],
      records: [
        zoneHunt({}),
        zoneHunt({ weapon_type: 'Firearms', start_date: '2026-10-17', end_date: '2027-01-10' }),
        zoneHunt({
          location_type: 'Federal Land',
          location_name: LAKE,
          publicLandKey: 'ALLATOONA LAKE USACE',
          start_date: '2026-11-01',
          end_date: '2026-11-30',
        }),
      ],
    });
    await rebuildCorpsHunts(stores, georgiaProfile.corps, 2026);
    expect(await corpsHunts()).toEqual([]);
  });
});
