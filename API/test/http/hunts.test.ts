import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { createLogger } from '../../src/lib/logger.js';
import { COMMA_NAME, seedHunts } from '../helpers/hunt-fixture.js';
import type { Stores } from '../../src/domain/stores.js';
import { memoryStores } from '../helpers/stores.js';

interface HuntJson {
  readonly public_land_id: number | null;
  readonly location_name: string;
  readonly animal: string;
  readonly specifications: string[];
  readonly specifications_text: string;
  readonly distance_miles: number | null;
  readonly start_date: string | null;
  readonly source_text: string;
}
interface SearchJson {
  readonly total: number;
  readonly hunt_total: number;
  readonly limit: number;
  readonly offset: number;
  readonly clusters: { group: string | null; label: string | null; hunt_ids: number[] }[] | null;
  readonly hidden_specialty: number;
  readonly hunts: HuntJson[];
}

describe('/api/hunts', () => {
  let app: ReturnType<typeof createApp>;
  let stores: Stores;

  beforeEach(async () => {
    stores = memoryStores();
    await seedHunts(stores);
    app = createApp({
      config: loadConfig({ LLM_PROVIDER: 'none' }),
      logger: createLogger('error'),
      profile: georgiaProfile,
      llm: null,
      stores,
    });
  });

  const get = async (query: string): Promise<SearchJson> => {
    const res = await app.request(`/api/hunts?${query}`);
    expect(res.status).toBe(200);
    return (await res.json()) as SearchJson;
  };
  const status = async (query: string): Promise<number> => (await app.request(`/api/hunts?${query}`)).status;

  it('pages everything by default', async () => {
    const body = await get('limit=3');
    expect(body).toMatchObject({ total: 9, limit: 3, offset: 0 });
    expect(body.hunts).toHaveLength(3);
  });

  it('takes several values by repeating a key, and "all" for no filter', async () => {
    expect((await get('animal=Deer&animal=Bear')).total).toBe(6);
    expect((await get('animal=all')).total).toBe(9);
    expect((await get('location_type=wma&location_type=Statewide')).total).toBe(9);
  });

  it('searches one side: public land or statewide', async () => {
    expect((await get('scope=statewide')).hunts.map((h) => h.location_name)).toEqual(['Statewide']);
    expect((await get('scope=public')).total).toBe(8);
    expect(await status('scope=everywhere')).toBe(400);
    const res = await app.request('/api/hunts/filters?scope=statewide');
    expect(await res.json()).toMatchObject({ locationTypes: ['Statewide'], publicLands: [] });
    expect((await app.request('/api/hunts/filters?scope=nope')).status).toBe(400);
  });

  describe('calendar', () => {
    interface CalendarJson {
      readonly events: {
        date: string;
        kind: string;
        animal: string;
        weapon_type: string;
        areas: number;
        hunts: number;
        names: string[] | null;
      }[];
      readonly undated: number;
      readonly next_open: string | null;
    }
    const post = async (body: object): Promise<Response> =>
      app.request('/api/hunts/calendar/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    const calendar = async (body: object): Promise<CalendarJson> => {
      const res = await post(body);
      expect(res.status).toBe(200);
      return (await res.json()) as CalendarJson;
    };
    const september = { from: '2026-09-01', to: '2026-09-30' };

    it('groups openings and closings by day, animal and weapon', async () => {
      const body = await calendar({ ...september, season: 2026 });
      expect(body.events).toEqual([
        {
          date: '2026-09-01',
          kind: 'open',
          animal: 'Bear',
          group: null,
          animals: ['Bear'],
          weapon_type: 'Archery',
          areas: 1,
          hunts: 1,
          names: ['Far WMA'],
        },
        {
          date: '2026-09-12',
          kind: 'open',
          animal: 'Deer',
          group: null,
          animals: ['Deer'],
          weapon_type: 'Archery',
          areas: 2,
          hunts: 2,
          names: [COMMA_NAME, 'Near WMA'],
        },
        {
          date: '2026-09-30',
          kind: 'close',
          animal: 'Bear',
          group: null,
          animals: ['Bear'],
          weapon_type: 'Archery',
          areas: 1,
          hunts: 1,
          names: ['Far WMA'],
        },
      ]);
      expect(body).toMatchObject({ undated: 1, next_open: '2026-10-17' });
    });

    it("applies the search's filters and side, but not its dates", async () => {
      const deer = await calendar({ ...september, animal: 'Deer', start_date: '2026-12-01', when: 'now' });
      expect(deer.events.map((e) => e.date)).toEqual(['2026-09-12']);
      expect(deer).toMatchObject({ undated: 0, next_open: '2026-10-17' });
      const statewide = await calendar({ from: '2026-08-01', to: '2026-08-31', scope: 'statewide' });
      expect(statewide.events.map((e) => `${e.kind} ${e.animal}`)).toEqual(['open Squirrel']);
      expect(statewide.next_open).toBeNull();
      const grouped = await calendar({ from: '2026-08-01', to: '2026-08-31', animal_group: 'small-game' });
      expect(grouped.events).toMatchObject([{ animal: 'Small game', group: 'small-game', animals: ['Squirrel'] }]);
    });

    it('names the areas only when there are five or fewer', async () => {
      await stores.hunts.importSeason({
        seasonStartYear: 2030,
        sourceFile: '2030.pdf',
        fileSha256: '2030',
        llmCalls: 0,
        warnings: [],
        records: ['A', 'B', 'C', 'D', 'E', 'F'].map((letter) => ({
          location_type: 'WMA',
          location_name: `${letter} WMA`,
          counties: [],
          animal: 'Duck',
          weapon_type: 'Shotgun',
          start_date: '2030-11-21',
          end_date: '2031-01-31',
          specifications: [],
          bag_limit_notes: '',
          source_page: 1,
          source_text: letter,
          publicLandKey: null,
        })),
      });
      const body = await calendar({ from: '2030-11-01', to: '2030-11-30' });
      expect(body.events).toMatchObject([{ areas: 6, hunts: 6, names: null }]);
    });

    it('refuses a window over six weeks, or one ending before it starts', async () => {
      expect((await post({ from: '2026-09-01', to: '2026-10-12' })).status).toBe(200);
      expect((await post({ from: '2026-09-01', to: '2026-10-13' })).status).toBe(400);
      expect((await post({ from: '2026-09-02', to: '2026-09-01' })).status).toBe(400);
      expect((await post({ from: '2026-09-01' })).status).toBe(400);
    });
  });

  it('counts matching hunts per location name, for the zone map', async () => {
    const names = async (body: object) => {
      const res = await app.request('/api/hunts/names/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      expect(res.status).toBe(200);
      return ((await res.json()) as { names: { location_name: string; hunt_count: number }[] }).names;
    };
    expect(await names({ scope: 'statewide' })).toEqual([{ location_name: 'Statewide', hunt_count: 1 }]);
    const all = await names({});
    expect(all.reduce((sum, n) => sum + n.hunt_count, 0)).toBe(9);
    expect(all.map((n) => n.hunt_count)).toEqual([...all.map((n) => n.hunt_count)].sort((a, b) => b - a));
  });

  it('filters by the counties a hunt lists', async () => {
    expect((await get('county=bibb&county=Fulton')).hunts.map((h) => h.location_name)).toEqual(['Near WMA']);
    expect((await get('county=Fulton')).total).toBe(0);
  });

  it('keeps commas inside location names', async () => {
    const body = await get(`location_name=${encodeURIComponent(COMMA_NAME)}`);
    expect(body.hunts.map((h) => h.location_name)).toEqual([COMMA_NAME]);
  });

  it('hides specialty hunts unless one of their tags is picked (any of)', async () => {
    const plain = await get('hide_specialty=true&season=2026');
    expect(plain.hunts.map((h) => h.source_text).sort()).toEqual([
      'commaNameDeer',
      'nearSubTurkey',
      'otherDoveUndated',
      'statewideSquirrel',
    ]);
    const quota = await get('hide_specialty=true&specialty=quota&season=2026');
    expect(quota.hunts.map((h) => h.source_text).sort()).toEqual([
      'commaNameDeer',
      'farDeerFirearms',
      'nearDeerArchery',
      'nearDeerFirearms',
      'nearSubTurkey',
      'otherDoveUndated',
      'statewideSquirrel',
    ]);
    expect(quota.hunts.find((h) => h.source_text === 'nearDeerArchery')?.specifications_text).toBe(
      'Quota; Youth; Quota: 30',
    );
    // Without hide_specialty, specialty changes nothing (the area page and staff see every hunt).
    expect((await get('specialty=Quota&season=2026')).total).toBe(8);
    expect(await status('specialty=Bonus')).toBe(400);
  });

  it('takes only hunt specifics (all required); deer-only ones need Deer', async () => {
    expect(await status('specification=Quota')).toBe(400);
    const bonus = await get('specification=Bonus&animal=Deer&season=2026');
    expect(bonus.hunts.map((h) => h.source_text)).toEqual(['farDeerFirearms']);
    expect((await get('specification=Bonus&animal_group=big-game&season=2026')).total).toBe(1);
    // Without Deer among the animals, Bonus is dropped rather than refused (an old link still loads).
    expect((await get('specification=Bonus&animal=Bear&season=2026')).total).toBe(1);
    expect((await get('specification=Bonus&season=2026')).total).toBe(8);
  });

  it('matches animal groups with lone animals and clusters the results', async () => {
    const body = await get('animal_group=Small-Game&animal=Dove&season=2026');
    expect(body.hunts.map((h) => h.animal).sort()).toEqual(['Dove', 'Squirrel']);
    expect(body).toMatchObject({ total: 2, hunt_total: 2 });
    expect(body.clusters?.map((c) => [c.group, c.label, c.hunt_ids.length])).toEqual([
      ['small-game', 'Small game', 1],
      [null, null, 1],
    ]);
    // Without a group nothing is clustered.
    expect((await get('animal=Squirrel')).clusters).toBeNull();
    expect(await status('animal_group=fish')).toBe(400);
  });

  it('counts the specialty hunts hidden when nothing matched', async () => {
    const none = await get('hide_specialty=true&animal=Bear&season=2026');
    expect(none).toMatchObject({ total: 0, hidden_specialty: 1 });
    expect((await get('hide_specialty=true&season=2026')).hidden_specialty).toBe(0);
  });

  it('offers animal groups, and no "Not Specified" on a side of the public search', async () => {
    const options = async (query: string) =>
      (await (await app.request(`/api/hunts/filters?${query}`)).json()) as {
        animals: string[];
        weaponTypes: string[];
        animalGroups: { key: string; animals: string[] }[];
      };
    const publicSide = await options('scope=public&season=2026');
    expect(publicSide.weaponTypes).not.toContain('Not Specified');
    expect(publicSide.animalGroups.map((g) => [g.key, g.animals])).toEqual([
      ['big-game', ['Deer', 'Bear', 'Turkey']],
      ['small-game', []],
      ['trapping', []],
      ['migratory-birds', ['Dove']],
    ]);
    expect((await options('season=2026')).weaponTypes).toContain('Not Specified');
  });

  it('combines dates and seasons', async () => {
    expect((await get('start_date=2026-10-16&end_date=2026-10-17')).total).toBe(4);
    expect((await get('start_date=2026-01-01&include_undated=true')).hunts.some((h) => h.start_date === null)).toBe(
      true,
    );
  });

  it('searches by distance and sorts by several keys', async () => {
    const body = await get('lat=32.9&lon=-84.0&radius_miles=50&sort=distance&sort=-start_date&animal=Deer');
    expect(body.hunts.map((h) => [h.location_name, h.start_date])).toEqual([
      ['Near WMA', '2026-10-17'],
      ['Near WMA', '2026-09-12'],
      ['Near WMA', '2025-09-13'],
      ['Far WMA', '2026-11-01'],
    ]);
    expect(body.hunts[0]?.distance_miles).toBeGreaterThan(6);
    expect((await get('animal=Deer')).hunts[0]?.distance_miles).toBeNull();
  });

  it('near a point without a radius, keeps every hunt and lists unmeasured ones last', async () => {
    const all = await get('');
    const near = await get('lat=32.9&lon=-84.0&sort=distance');
    expect(near.total).toBe(all.total);
    expect(near.hunts[0]?.location_name).toBe('Near WMA');
    expect(near.hunts.at(-1)?.distance_miles).toBeNull();
  });

  it('filters by public land id', async () => {
    const land = (await get('location_name=Far%20WMA')).hunts[0]?.public_land_id ?? 0;
    const body = await get(`public_land=${String(land)}`);
    expect(body.total).toBeGreaterThan(0);
    expect(body.hunts.every((h) => h.public_land_id === land)).toBe(true);
  });

  it('rejects invalid searches with 400', async () => {
    expect(await status('location_type=Swamp')).toBe(400);
    expect(await status('specification=Free%20Beer')).toBe(400);
    expect(await status('start_date=2026-13-01')).toBe(400);
    expect(await status('start_date=2026-10-02&end_date=2026-10-01')).toBe(400);
    expect(await status('lat=33')).toBe(400);
    expect(await status('radius_miles=50')).toBe(400);
    expect(await status('public_land=abc')).toBe(400);
    expect(await status('sort=distance')).toBe(400);
    expect(await status('sort=colour')).toBe(400);
    expect(await status('limit=5000')).toBe(400);
  });

  it('accepts the same search as a JSON body', async () => {
    const viaGet = await get('animal=Deer&weapon=Archery&sort=-start_date');
    const res = await app.request('/api/hunts/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ animal: ['Deer'], weapon: ['Archery'], sort: ['-start_date'] }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(viaGet);
  });

  it('exports every match as CSV, with distance when searching near a point, then harvest history', async () => {
    const res = await app.request('/api/hunts/export?format=csv&lat=32.9&lon=-84.0&radius_miles=50&limit=1');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="hunts.csv"');
    expect(res.headers.get('x-total-count')).toBe('6');
    const lines = (await res.text()).trim().split('\n');
    expect(lines[0]).toMatch(
      /^Location Type,Location Name,.*,Distance \(mi\),Last season,Last hunters,Last harvest,Last success %,Avg success %,Avg seasons$/,
    );
    expect(lines).toHaveLength(1 + 6); // header + every match, ignoring limit
  });

  it('exports from a JSON body too, so a search point stays out of the URL', async () => {
    const viaGet = await app.request('/api/hunts/export?format=csv&lat=32.9&lon=-84.0&radius_miles=50&animal=Deer');
    const res = await app.request('/api/hunts/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: 'csv', lat: 32.9, lon: -84.0, radius_miles: 50, animal: ['Deer'] }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="hunts.csv"');
    expect(await res.text()).toBe(await viaGet.text());
    const bad = await app.request('/api/hunts/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: 'pdf' }),
    });
    expect(bad.status).toBe(400);
  });

  it('exports XLSX, and search itself always returns JSON', async () => {
    const xlsx = await app.request('/api/hunts/export?format=xlsx&animal=Deer');
    expect(xlsx.headers.get('content-type')).toContain('spreadsheetml');
    const json = await app.request('/api/hunts?format=csv');
    expect(json.headers.get('content-type')).toContain('application/json');
    expect((await app.request('/api/hunts/export?format=pdf')).status).toBe(400);
  });

  it('returns every matching public land as GeoJSON for the map', async () => {
    const res = await app.request('/api/hunts/locations?season=2026&limit=1');
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      type: string;
      unmapped: number;
      features: { geometry: { coordinates: number[] }; properties: Record<string, unknown> }[];
    };
    expect(body.type).toBe('FeatureCollection');
    // Near WMA (incl. its sub-area row) and Far WMA; Other WMA has no position, Statewide/comma rows no land.
    expect(body.features.map((f) => [f.properties.name, f.properties.hunt_count])).toEqual([
      ['Far WMA', 2],
      ['Near WMA', 3],
    ]);
    expect(body.features[1]?.geometry.coordinates).toEqual([-84, 33]);
    expect(body.features[1]?.properties.animals).toEqual(['Deer', 'Turkey']);
    expect(body.unmapped).toBe(3); // Other WMA dove (no position) + statewide squirrel + comma-name deer
  });

  it('orders map points by distance and applies the filters', async () => {
    const res = await app.request('/api/hunts/locations?lat=32.9&lon=-84.0&radius_miles=50&animal=Bear');
    const body = (await res.json()) as { unmapped: number; features: { properties: Record<string, unknown> }[] };
    expect(body.features.map((f) => f.properties.name)).toEqual(['Far WMA']);
    expect(body.features[0]?.properties.distance_miles).toBeCloseTo(41.4, 0);
    expect(body.unmapped).toBe(0);

    const viaPost = await app.request('/api/hunts/locations/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat: 32.9, lon: -84.0, radius_miles: 50, animal: ['Bear'] }),
    });
    expect(await viaPost.json()).toEqual(body);
  });

  it('lists filter options', async () => {
    const res = await app.request('/api/hunts/filters?season=2025');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { publicLands: { id: number; name: string }[] };
    expect(body).toMatchObject({ seasons: [2025, 2026], animals: ['Deer'], weaponTypes: ['Archery'] });
    expect(body.publicLands.map((l) => l.name)).toEqual(['Near WMA']);
  });
});
