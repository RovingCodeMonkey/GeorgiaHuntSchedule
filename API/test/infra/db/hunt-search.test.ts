import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { HuntFilter, HuntPage, Stores } from '../../../src/domain/stores.js';
import { openSqlite } from '../../../src/infra/db/sqlite/client.js';
import { seedHunts } from '../../helpers/hunt-fixture.js';
import { memoryStores } from '../../helpers/stores.js';

describe('hunt search', () => {
  let stores: Stores;
  let label: Map<number, string>;

  beforeEach(async () => {
    stores = memoryStores();
    const ids = await seedHunts(stores);
    label = new Map([...ids].map(([l, id]) => [id, l]));
  });
  afterEach(async () => {
    await stores.close();
  });

  /** Labels of matching hunts, in result order. */
  const find = async (filter: HuntFilter = {}, page: HuntPage = { limit: 1000 }): Promise<string[]> =>
    (await stores.hunts.searchHunts(filter, page)).hunts.map((h) => label.get(h.id) ?? `#${String(h.id)}`);
  const findSet = async (filter: HuntFilter): Promise<string[]> => (await find(filter)).sort();

  it('returns everything without filters', async () => {
    expect((await stores.hunts.searchHunts()).total).toBe(9);
  });

  it('keeps the public-land and statewide sides apart', async () => {
    expect(await findSet({ scope: 'statewide' })).toEqual(['statewideSquirrel']);
    const publicSide = await findSet({ scope: 'public' });
    expect(publicSide).toHaveLength(8);
    expect(publicSide).not.toContain('statewideSquirrel');
    // ANDed with the location-type filter: a statewide type finds nothing on the public side.
    expect(await findSet({ scope: 'public', locationTypes: ['Statewide'] })).toEqual([]);
    expect((await stores.hunts.locationSummary({ scope: 'statewide' })).lands).toEqual([]);
  });

  it('filters by the counties a hunt lists (case-insensitive)', async () => {
    expect(await findSet({ counties: ['BIBB', 'Fulton'] })).toEqual(['nearDeerArchery']);
    expect(await findSet({ counties: ['Fulton'] })).toEqual([]);
  });

  it('filters by any of several location types, names, animals and weapons (case-insensitive)', async () => {
    expect(await findSet({ locationTypes: ['Statewide'] })).toEqual(['statewideSquirrel']);
    expect(await findSet({ locationNames: ['near wma', 'FAR WMA'] })).toEqual([
      'farBearArchery',
      'farDeerFirearms',
      'nearDeerArchery',
      'nearDeerArchery2025',
      'nearDeerFirearms',
    ]);
    expect(await findSet({ animals: ['bear', 'Turkey'] })).toEqual(['farBearArchery', 'nearSubTurkey']);
    expect(await findSet({ weaponTypes: ['firearms'] })).toEqual(['farDeerFirearms', 'nearDeerFirearms']);
    expect(await findSet({ animals: ['Deer'], weaponTypes: ['Archery'], seasonStartYears: [2025] })).toEqual([
      'nearDeerArchery2025',
    ]);
  });

  it('matches location names exactly: sub-areas are separate', async () => {
    expect(await findSet({ locationNames: ['Near WMA (Sub Area)'] })).toEqual(['nearSubTurkey']);
    expect(await findSet({ locationNames: ['Near WMA'] })).not.toContain('nearSubTurkey');
  });

  it('requires ALL listed specifications', async () => {
    expect(await findSet({ specifications: ['Quota'] })).toEqual([
      'farDeerFirearms',
      'nearDeerArchery',
      'nearDeerFirearms',
    ]);
    expect(await findSet({ specifications: ['Quota', 'Youth'] })).toEqual(['farDeerFirearms', 'nearDeerArchery']);
    expect(await findSet({ specifications: ['quota', 'youth', 'bonus'] })).toEqual(['farDeerFirearms']);
  });

  it('returns hunts open during the window, with inclusive edges', async () => {
    // nearDeerArchery ends on dateFrom; nearDeerFirearms starts on dateTo.
    expect(await findSet({ dateFrom: '2026-10-16', dateTo: '2026-10-17' })).toEqual([
      'commaNameDeer',
      'nearDeerArchery',
      'nearDeerFirearms',
      'statewideSquirrel',
    ]);
    expect(await findSet({ dateFrom: '2026-10-17' })).toEqual([
      'farDeerFirearms',
      'nearDeerFirearms',
      'nearSubTurkey',
      'statewideSquirrel',
    ]);
    expect(await findSet({ dateTo: '2026-09-11' })).toEqual([
      'farBearArchery',
      'nearDeerArchery2025',
      'statewideSquirrel',
    ]);
  });

  it('includes undated rows with a date filter only when asked', async () => {
    const window = { dateFrom: '2026-01-01', dateTo: '2027-12-31' };
    expect(await find(window)).not.toContain('otherDoveUndated');
    expect(await find({ ...window, includeUndated: true })).toContain('otherDoveUndated');
    expect(await find({})).toContain('otherDoveUndated');
  });

  it('searches by distance: only hunts at lands in range, closest first', async () => {
    const landDistances = await stores.publicLands.landDistances({ lat: 32.9, lon: -84.0, radiusMiles: 50 });
    const result = await stores.hunts.searchHunts(
      { landDistances, restrictToLands: true },
      {
        sort: [
          { key: 'distance', descending: false },
          { key: 'start_date', descending: false },
        ],
      },
    );
    expect(result.hunts.map((h) => label.get(h.id))).toEqual([
      'nearDeerArchery2025',
      'nearDeerArchery',
      'nearDeerFirearms',
      'nearSubTurkey',
      'farBearArchery',
      'farDeerFirearms',
    ]);
    expect(result.hunts[0]?.distanceMiles).toBeCloseTo(6.9, 0);
    expect(result.hunts.at(-1)?.distanceMiles).toBeCloseTo(41.4, 0);

    const close = await stores.publicLands.landDistances({ lat: 32.9, lon: -84.0, radiusMiles: 10 });
    expect(await findSet({ landDistances: close, restrictToLands: true })).toEqual([
      'nearDeerArchery',
      'nearDeerArchery2025',
      'nearDeerFirearms',
      'nearSubTurkey',
    ]);
    expect(await find({ landDistances: new Map(), restrictToLands: true })).toEqual([]);
  });

  it('with no radius, sorts by distance but keeps hunts without a public land (last)', async () => {
    const landDistances = await stores.publicLands.landDistances({ lat: 32.9, lon: -84.0 });
    const { total, hunts } = await stores.hunts.searchHunts(
      { landDistances },
      { limit: 1000, sort: [{ key: 'distance', descending: false }] },
    );
    expect(total).toBe(9); // nothing dropped
    expect(hunts.map((h) => label.get(h.id))).toContain('statewideSquirrel');
    expect(label.get(hunts[0]?.id ?? 0)).toMatch(/^near/);
    // Hunts with no distance (no public land) come after every measured one.
    const measured = hunts.map((h) => h.distanceMiles !== null);
    expect(measured).toEqual([...measured].sort((a, b) => Number(b) - Number(a)));
    expect(measured).toContain(false);
  });

  it('filters by public land id, matching every booklet name linked to the land', async () => {
    const [near] = await stores.publicLands.findNear({ lat: 32.9, lon: -84.0, radiusMiles: 10 });
    expect(await findSet({ publicLandIds: [near?.id ?? 0] })).toEqual([
      'nearDeerArchery',
      'nearDeerArchery2025',
      'nearDeerFirearms',
      'nearSubTurkey',
    ]);
  });

  it('measures to the closer of a land with two shapes', async () => {
    const square = (lat: number): { type: 'Polygon'; coordinates: number[][][] } => ({
      type: 'Polygon',
      coordinates: [
        [
          [-84.05, lat - 0.05],
          [-83.95, lat - 0.05],
          [-83.95, lat + 0.05],
          [-84.05, lat + 0.05],
          [-84.05, lat - 0.05],
        ],
      ],
    });
    await stores.publicLands.replaceGeometries('FAR WMA', 'shapes.geojson', [square(36.0), square(32.0)]);
    const distances = await stores.publicLands.landDistances({ lat: 31.9, lon: -84.0, radiusMiles: 20 });
    const [hit] = (await stores.hunts.searchHunts({ landDistances: distances, restrictToLands: true })).hunts;
    expect(label.get(hit?.id ?? 0)).toMatch(/^far/);
    expect(hit?.distanceMiles).toBeCloseTo(3.45, 1);
  });

  it('sorts by several keys in order, keeping undated rows last for date keys', async () => {
    expect(
      await find(
        {},
        {
          limit: 1000,
          sort: [
            { key: 'animal', descending: false },
            { key: 'end_date', descending: true },
          ],
        },
      ),
    ).toEqual([
      'farBearArchery',
      'farDeerFirearms',
      'nearDeerFirearms',
      'nearDeerArchery', // ties with commaNameDeer on end_date: lower id first
      'commaNameDeer',
      'nearDeerArchery2025',
      'otherDoveUndated',
      'statewideSquirrel',
      'nearSubTurkey',
    ]);
    const newestFirst = await find({}, { limit: 1000, sort: [{ key: 'start_date', descending: true }] });
    expect(newestFirst[0]).toBe('nearSubTurkey');
    expect(newestFirst.at(-1)).toBe('otherDoveUndated');
  });

  it('pages a multi-key sort without repeats or gaps', async () => {
    const sort = [
      { key: 'location_name', descending: false },
      { key: 'start_date', descending: true },
    ] as const;
    const all = await find({}, { limit: 1000, sort });
    const pages = [
      ...(await find({}, { limit: 4, offset: 0, sort })),
      ...(await find({}, { limit: 4, offset: 4, sort })),
      ...(await find({}, { limit: 4, offset: 8, sort })),
    ];
    expect(pages).toEqual(all);
    expect((await stores.hunts.searchHunts({ animals: ['Deer'] }, { limit: 2 })).total).toBe(5);
  });

  it('returns canonical specification tags alongside the full text', async () => {
    const [hunt] = (
      await stores.hunts.searchHunts({
        specifications: ['Quota', 'Youth'],
        seasonStartYears: [2026],
        weaponTypes: ['Archery'],
      })
    ).hunts;
    expect(hunt?.specificationTags).toEqual(['Quota', 'Youth']);
    expect(hunt?.specifications).toEqual(['Quota', 'Youth', 'Quota: 30']);
  });

  it('lists filter options, optionally for some seasons', async () => {
    const all = await stores.hunts.filterOptions();
    expect(all.seasons).toEqual([2025, 2026]);
    expect(all.animals).toEqual(['Bear', 'Deer', 'Dove', 'Squirrel', 'Turkey']);
    expect(all.specifications).toEqual(['Bonus', 'Dates Not Published', 'Quota', 'Youth']);
    expect(all.dateRange).toEqual({ min: '2025-09-13', max: '2027-05-15' });
    expect(all.locationNames).toEqual([
      'Altamaha WMA— Buffalo Swamp, Lewis Island, and McGowan Lake Tracts',
      'Far WMA',
      'Near WMA',
      'Near WMA (Sub Area)',
      'Other WMA',
      'Statewide',
    ]);
    expect(all).not.toHaveProperty('locationGroups');

    const only2025 = await stores.hunts.filterOptions([2025]);
    expect(only2025).toMatchObject({ seasons: [2025, 2026], animals: ['Deer'], locationNames: ['Near WMA'] });

    const statewide = await stores.hunts.filterOptions([], 'statewide');
    expect(statewide).toMatchObject({ locationTypes: ['Statewide'], animals: ['Squirrel'], publicLands: [] });
    const publicSide = await stores.hunts.filterOptions([], 'public');
    expect(publicSide.locationTypes).toEqual(['WMA']);
    expect(publicSide.animals).not.toContain('Squirrel');
  });

  it('uses search indexes for season/animal/origin and hide_specialty queries', () => {
    const conn = openSqlite(':memory:');
    try {
      conn.sqlite.exec(`
        INSERT INTO imports (season_start_year, source_file, file_sha256, imported_at) VALUES (2026, 'b.pdf', 'h', '2026-01-01');
        INSERT INTO animals (name) VALUES ('Deer');
        INSERT INTO weapon_types (name) VALUES ('Archery');
        INSERT INTO specifications (name) VALUES ('Quota'), ('Youth'), ('Bonus'), ('Disabled'), ('Adult/Child');
      `);
      const insertHunt = conn.sqlite.prepare(
        `INSERT INTO hunts (import_id, season_start_year, location_type, location_name, animal_id, weapon_type_id, specifications_text, bag_limit_notes, source_page, source_text)
         VALUES (1, 2026, 'WMA', 'Test WMA', 1, 1, '', '', 1, '')`,
      );
      const insertSpec = conn.sqlite.prepare(
        `INSERT INTO hunt_specifications (hunt_id, specification_id) VALUES (?, ?)`,
      );
      for (let i = 1; i <= 200; i++) {
        insertHunt.run();
        insertSpec.run(i, ((i - 1) % 5) + 1);
      }
      conn.sqlite.exec('ANALYZE');

      const plan = conn.sqlite
        .prepare(
          `EXPLAIN QUERY PLAN
           SELECT h.id FROM hunts h
           LEFT JOIN hunt_harvest_history hh ON hh.hunt_id = h.id
           WHERE h.season_start_year = 2026 AND h.animal_id = 1 AND h.origin != 'hog-rule'
             AND NOT (h.id IN (
               SELECT hs.hunt_id FROM hunt_specifications hs
               INNER JOIN specifications s ON s.id = hs.specification_id
               WHERE lower(s.name) IN ('youth')
             ))`,
        )
        .all() as { detail: string }[];
      const details = plan.map((r) => r.detail).join('\n');
      expect(details).toContain('hunts_season_animal_origin_idx');
      expect(details).toContain('hunt_specifications_spec_hunt_idx');

      const indexNames = (table: string): string[] =>
        (conn.sqlite.prepare(`PRAGMA index_list('${table}')`).all() as { name: string }[]).map((r) => r.name);
      expect(indexNames('hunt_counties')).toContain('hunt_counties_county_hunt_idx');
      expect(indexNames('public_land_counties')).toContain('public_land_counties_county_idx');
      expect(indexNames('hunts')).toContain('hunts_import_idx');
      expect(indexNames('friendships')).toContain('friendships_requested_status_idx');
      expect(indexNames('audit_log')).toContain('audit_log_actor_idx');
    } finally {
      conn.close();
    }
  });
});
