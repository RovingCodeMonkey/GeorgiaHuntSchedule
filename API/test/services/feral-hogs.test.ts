import { beforeEach, describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { HOG_RULE_VERSION } from '../../src/domain/feral-hogs.js';
import type { FeralHogSeedFiles } from '../../src/domain/seed.js';
import type { HogMarkSeed, HuntFilter, HuntInput, SeasonImport, Stores } from '../../src/domain/stores.js';
import { createLogger } from '../../src/lib/logger.js';
import {
  huntHogRules,
  landHogDetail,
  landHogs,
  landHogStatuses,
  rebuildAllHogHunts,
  rebuildHogHunts,
  syncFeralHogs,
} from '../../src/services/feral-hogs.js';
import { withProfileGroups } from '../../src/services/hunt-search.js';
import { authApp, inviteVia } from '../helpers/auth.js';
import { listAll, memoryStores } from '../helpers/stores.js';

const rule = georgiaProfile.feralHogs;
const STAFF = { userId: 'u1', label: 'staff@example.org', requestId: null };
const logger = createLogger('error');

const hunt = (overrides: Partial<HuntInput> = {}): HuntInput => ({
  location_type: 'WMA',
  location_name: 'Hog WMA',
  counties: ['Bibb'],
  animal: 'Deer',
  weapon_type: 'Archery',
  start_date: '2026-09-12',
  end_date: '2026-10-09',
  specifications: [],
  bag_limit_notes: '',
  source_page: 40,
  source_text: 'Archery Sept. 12 - Oct. 9',
  publicLandKey: 'HOG WMA',
  ...overrides,
});

const season = (records: HuntInput[], year = 2026): SeasonImport => ({
  seasonStartYear: year,
  sourceFile: `${String(year)}.pdf`,
  fileSha256: String(year),
  llmCalls: 0,
  warnings: [],
  records,
});

const RECORDS: HuntInput[] = [
  hunt(),
  hunt({ weapon_type: 'Primitive Weapons', start_date: '2026-10-10', end_date: '2026-10-16' }),
  hunt({ weapon_type: 'Firearms', start_date: '2026-10-17', end_date: '2026-11-30', specifications: ['Buck Only'] }),
  hunt({ animal: 'Turkey', weapon_type: 'Not Specified', start_date: '2027-03-21', end_date: '2027-05-15' }),
  hunt({ animal: 'Duck', weapon_type: 'Not Specified', start_date: '2026-11-21', end_date: '2027-01-31' }),
  hunt({
    location_name: 'Hog WMA (Youth Area)',
    animal: 'Squirrel',
    weapon_type: 'Small Game Weapons',
    start_date: '2026-08-15',
    end_date: '2027-02-28',
    specifications: ['Youth'],
  }),
  // The booklet says hogs may be taken here: evidence, and a hog row from the coyote season.
  hunt({
    location_name: 'Evidence WMA',
    publicLandKey: 'EVIDENCE WMA',
    animal: 'Coyote',
    weapon_type: 'Not Specified',
    start_date: '2027-05-16',
    end_date: '2027-05-31',
    bag_limit_notes: 'Feral hogs may be hunted and taken with dogs.',
  }),
  hunt({ location_name: 'Evidence WMA', publicLandKey: 'EVIDENCE WMA' }),
  // A refuge: not under the rule, whatever staff mark.
  hunt({ location_type: 'Federal Land', location_name: 'Refuge NWR', publicLandKey: 'REFUGE NWR' }),
];

async function setUp(stores: Stores): Promise<Map<string, number>> {
  await stores.publicLands.upsertLands(
    ['Hog WMA', 'Evidence WMA', 'Refuge NWR', 'Quiet WMA'].map((name) => ({
      name,
      locationType: name.endsWith('NWR') ? 'Federal Land' : 'WMA',
      zones: [],
      counties: [],
      position: null,
    })),
  );
  await stores.hunts.importSeason(season(RECORDS));
  return new Map((await stores.publicLands.listDetailed()).map((l) => [l.name, l.id]));
}

async function mark(stores: Stores, landId: number, changes: { locationName: string; status: 'yes' | 'no' | null }[]) {
  const land = await stores.publicLands.get(landId);
  await stores.feralHogs.setMarks(
    landId,
    changes.map((c) => ({ ...c, note: null })),
    land?.version ?? 0,
    STAFF,
  );
  await rebuildAllHogHunts(stores, rule, [landId]);
}

const hogRows = async (stores: Stores) =>
  (await listAll(stores, { origins: ['hog-rule'] })).map((h) => ({
    name: h.location_name,
    weapon: h.weapon_type,
    start: h.start_date,
    end: h.end_date,
    tags: h.specificationTags,
  }));

describe('feral hog rows', () => {
  let stores: Stores;
  let lands: Map<string, number>;
  const land = (name: string): number => lands.get(name) ?? 0;

  beforeEach(async () => {
    stores = memoryStores();
    lands = await setUp(stores);
  });

  it("makes hog rows at lands with the booklet's evidence, and only there", async () => {
    await rebuildHogHunts(stores, rule, 2026);
    expect(await hogRows(stores)).toEqual([
      { name: 'Evidence WMA', weapon: 'Archery', start: '2026-09-12', end: '2026-10-09', tags: [] },
      { name: 'Evidence WMA', weapon: 'Not Specified', start: '2027-05-16', end: '2027-05-31', tags: ['Dog Hunting'] },
    ]);
    const [row] = await listAll(stores, { origins: ['hog-rule'] });
    expect(row?.animal).toBe('Feral Hog');
    expect(row?.bag_limit_notes).toBe(rule.notes);
    expect(row?.publicLandId).toBe(land('Evidence WMA'));
  });

  it("follows staff's marks, a section's over the land's, never on refuges", async () => {
    await mark(stores, land('Hog WMA'), [{ locationName: '', status: 'yes' }]);
    await mark(stores, land('Refuge NWR'), [{ locationName: '', status: 'yes' }]);
    await mark(stores, land('Evidence WMA'), [{ locationName: '', status: 'no' }]);
    expect(await hogRows(stores)).toEqual([
      { name: 'Hog WMA', weapon: 'Archery', start: '2026-09-12', end: '2026-10-09', tags: [] },
      { name: 'Hog WMA', weapon: 'Primitive Weapons', start: '2026-10-10', end: '2026-10-16', tags: [] },
      { name: 'Hog WMA', weapon: 'Firearms', start: '2026-10-17', end: '2026-11-30', tags: [] },
      { name: 'Hog WMA', weapon: 'Turkey Weapons', start: '2027-03-21', end: '2027-05-15', tags: [] },
      {
        name: 'Hog WMA (Youth Area)',
        weapon: 'Small Game Weapons',
        start: '2026-08-15',
        end: '2027-02-28',
        tags: ['Youth'],
      },
    ]);

    await mark(stores, land('Hog WMA'), [{ locationName: 'Hog WMA (Youth Area)', status: 'no' }]);
    expect((await hogRows(stores)).map((r) => r.name)).not.toContain('Hog WMA (Youth Area)');
    expect(await landHogs(stores, rule, land('Hog WMA'))).toEqual({
      status: 'yes',
      animal: rule.animal,
      sections_without: ['Hog WMA (Youth Area)'],
    });
    // A "no" never reads as "no hogs" publicly; refuges keep the chip without rows.
    expect((await landHogs(stores, rule, land('Evidence WMA'))).status).toBe('unknown');
    expect((await landHogs(stores, rule, land('Refuge NWR'))).status).toBe('yes');

    const statuses = await landHogStatuses(stores, rule);
    expect(statuses.get(land('Hog WMA'))).toBe('yes');
    expect(statuses.get(land('Evidence WMA'))).toBe('no');
    expect(statuses.get(land('Quiet WMA'))).toBeUndefined();

    const audit = await stores.audit.list({ entity: 'publicLand', entityId: String(land('Hog WMA')) });
    expect(audit.entries.map((e) => e.action)).toEqual(['feral-hogs.set', 'feral-hogs.set']);
  });

  it('refuses a stale land version', async () => {
    const id = land('Hog WMA');
    const version = (await stores.publicLands.get(id))?.version ?? 0;
    await stores.feralHogs.setMarks(id, [{ locationName: '', status: 'yes', note: null }], version, STAFF);
    await expect(
      stores.feralHogs.setMarks(id, [{ locationName: '', status: 'no', note: null }], version, STAFF),
    ).rejects.toThrow(/changed this public land/);
  });

  it('keeps hog row ids across rebuilds and season changes', async () => {
    await mark(stores, land('Hog WMA'), [{ locationName: '', status: 'yes' }]);
    await rebuildAllHogHunts(stores, rule);
    const before = await listAll(stores, { origins: ['hog-rule'] });
    await rebuildAllHogHunts(stores, rule);
    expect((await listAll(stores, { origins: ['hog-rule'] })).map((h) => [h.id, h.version])).toEqual(
      before.map((h) => [h.id, h.version]),
    );

    // The booklet moves the archery season a day: the archery hog row keeps its id, a new version.
    await stores.hunts.importSeason(
      season([hunt({ start_date: '2026-09-13' }), ...RECORDS.slice(1)].map((r) => ({ ...r }))),
    );
    await rebuildHogHunts(stores, rule, 2026);
    const archery = (await listAll(stores, { origins: ['hog-rule'] })).find((h) => h.weapon_type === 'Archery');
    const old = before.find((h) => h.weapon_type === 'Archery');
    expect(archery?.id).toBe(old?.id);
    expect(archery?.start_date).toBe('2026-09-13');
    expect(archery?.version).toBe((old?.version ?? 0) + 1);
  });

  it('keeps hog rows out of searches without the hog animal, exports and staff edits', async () => {
    await mark(stores, land('Hog WMA'), [{ locationName: '', status: 'yes' }]);
    const none: { filter: HuntFilter } = { filter: {} };
    const plain = withProfileGroups(none, georgiaProfile.animalGroups, rule.animal).filter;
    expect(plain.hideHogRule).toBe(true);
    expect((await listAll(stores, plain)).some((h) => h.origin === 'hog-rule')).toBe(false);
    const hogAnimal: { filter: HuntFilter } = { filter: { animals: ['Feral Hog'] } };
    const hogs = withProfileGroups(hogAnimal, georgiaProfile.animalGroups, rule.animal);
    expect(hogs.filter.hideHogRule).toBeUndefined();
    expect((await listAll(stores, hogs.filter)).filter((h) => h.origin === 'hog-rule')).toHaveLength(5);

    const exported = await stores.hunts.exportSeason(2026);
    expect(exported.records.some((r) => r.animal === 'Feral Hog')).toBe(false);

    const [row] = await listAll(stores, { origins: ['hog-rule'] });
    if (!row) throw new Error('no hog row');
    await expect(stores.hunts.deleteHunt(row.id, row.version, STAFF)).rejects.toThrow(/feral hog hunt is made/);

    const rules = await huntHogRules(stores, [row]);
    expect(rules.get(row.id)?.seasons).toEqual([
      { animal: 'Deer', weapon_type: 'Archery', start_date: '2026-09-12', end_date: '2026-10-09' },
    ]);
  });

  it('shows staff each section and what the rule makes there', async () => {
    const detail = await landHogDetail(stores, rule, land('Hog WMA'));
    expect(detail.sections.map((s) => [s.locationName, s.status, s.hogHunts, s.hogHuntsIfYes])).toEqual([
      ['', 'unknown', 0, 5],
      ['Hog WMA', 'unknown', 0, 4],
      ['Hog WMA (Youth Area)', 'unknown', 0, 1],
    ]);
    const evidence = await landHogDetail(stores, rule, land('Evidence WMA'));
    expect(evidence.evidence).toEqual([
      {
        publicLandId: land('Evidence WMA'),
        seasonStartYear: 2026,
        locationName: 'Evidence WMA',
        kind: 'text',
        text: 'Feral hogs may be hunted and taken with dogs.',
        page: 40,
      },
    ]);
    expect(evidence.sections[0]).toMatchObject({ status: 'yes', source: 'evidence' });
  });
});

describe('syncFeralHogs', () => {
  it('seeds marks into an empty database, then rebuilds only when something changed', async () => {
    const stores = memoryStores();
    await setUp(stores);
    const written: HogMarkSeed[][] = [];
    const seeds: FeralHogSeedFiles = {
      read: () =>
        Promise.resolve([
          { landKey: 'HOG WMA', locationName: '', status: 'yes', note: 'Known hogs' },
          { landKey: 'NO SUCH WMA', locationName: '', status: 'yes', note: null },
        ]),
      write: (marks) => {
        written.push([...marks]);
        return Promise.resolve('feral-hogs.json');
      },
    };
    await syncFeralHogs(stores, rule, seeds, logger, []);
    expect(await stores.feralHogs.ruleVersion()).toBe(HOG_RULE_VERSION);
    expect((await stores.feralHogs.marks()).map((m) => [m.locationName, m.status, m.updatedBy])).toEqual([
      ['', 'yes', 'seed'],
    ]);
    expect((await hogRows(stores)).filter((r) => r.name.startsWith('Hog WMA'))).toHaveLength(5);
    expect(await stores.feralHogs.exportMarks()).toEqual([
      { landKey: 'HOG WMA', locationName: '', status: 'yes', note: 'Known hogs' },
    ]);

    // Marks stored: the file is left alone.
    await stores.feralHogs.setMarks(
      (await stores.publicLands.listDetailed()).find((l) => l.name === 'Hog WMA')?.id ?? 0,
      [{ locationName: '', status: null, note: null }],
      (await stores.publicLands.listDetailed()).find((l) => l.name === 'Hog WMA')?.version ?? 0,
      STAFF,
    );
    await stores.feralHogs.setMarks(
      (await stores.publicLands.listDetailed()).find((l) => l.name === 'Quiet WMA')?.id ?? 0,
      [{ locationName: '', status: 'no', note: null }],
      (await stores.publicLands.listDetailed()).find((l) => l.name === 'Quiet WMA')?.version ?? 0,
      STAFF,
    );
    await syncFeralHogs(stores, rule, seeds, logger, []);
    expect((await stores.feralHogs.marks()).map((m) => m.status)).toEqual(['no']);
  });
});

describe('hog rows and user marks', () => {
  it('moves marks when hog rows merge, and drops them with rows no longer made', async () => {
    const ctx = authApp();
    const { stores } = ctx;
    const ann = (await inviteVia(ctx.auth, 'ann@example.org', 'user')).userId;
    const lands = await setUp(stores);
    const hog = lands.get('Hog WMA') ?? 0;
    await mark(stores, hog, [{ locationName: '', status: 'yes' }]);
    const rows = await listAll(stores, { origins: ['hog-rule'] });
    const primitive = rows.find((h) => h.weapon_type === 'Primitive Weapons');
    const turkey = rows.find((h) => h.weapon_type === 'Turkey Weapons');
    if (!primitive || !turkey) throw new Error('hog rows missing');
    await stores.marks.set(ann, primitive.id, 'going');
    await stores.marks.set(ann, turkey.id, 'interested');

    // The section loses its hogs: its rows go, and the marks with them.
    await mark(stores, hog, [{ locationName: '', status: 'no' }]);
    expect(await listAll(stores, { origins: ['hog-rule'] })).toEqual([]);
    expect(await stores.marks.list(ann)).toEqual([]);
  });
});
