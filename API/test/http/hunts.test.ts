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
  readonly land_map: { lat: number; lon: number; bounds: number[] | null } | null;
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
  const exportFile = async (body: object): Promise<Response> =>
    app.request('/api/hunts/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const status = async (query: string): Promise<number> => (await app.request(`/api/hunts?${query}`)).status;

  it('pages everything by default', async () => {
    const body = await get('limit=3');
    expect(body).toMatchObject({ total: 9, limit: 3, offset: 0 });
    expect(body.hunts).toHaveLength(3);
  });

  it('gives hunts at a land with a point a map target for the card links, and the rest none', async () => {
    const { hunts } = await get('limit=100');
    const at = (name: string) => hunts.filter((h) => h.location_name === name).map((h) => h.land_map);
    expect(at('Near WMA').length).toBeGreaterThan(0);
    for (const target of at('Near WMA')) expect(target).toEqual({ lat: 33, lon: -84, bounds: null });
    // Other WMA has no geometry; statewide rows have no land.
    expect(new Set(at('Other WMA'))).toEqual(new Set([null]));
    const statewide = hunts.filter((h) => h.public_land_id === null);
    expect(statewide.length).toBeGreaterThan(0);
    for (const h of statewide) expect(h.land_map).toBeNull();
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
    interface SpanJson {
      animal: string;
      weapon_type: string;
      icon: string;
      from: string;
      to: string;
      opens: boolean;
      closes: boolean;
      first_open: string;
      last_close: string;
      first_close: string;
      areas: number;
      hunts: number;
      names: string[];
    }
    interface CalendarJson {
      readonly spans: SpanJson[];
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
    /** Sunday Sep 6 to Saturday Sep 12, 2026. */
    const week = { from: '2026-09-06', to: '2026-09-12' };
    const bar = (s: SpanJson): string =>
      `${s.animal} ${s.weapon_type} ${s.from}..${s.to}${s.opens ? ' opens' : ''}${s.closes ? ' closes' : ''}`;

    it('folds the hunts open this week into bars by animal, weapon and days', async () => {
      const body = await calendar({ ...week, season: 2026 });
      expect(body.spans).toEqual([
        {
          animal: 'Deer',
          group: null,
          animals: ['Deer'],
          weapon_type: 'Archery',
          icon: 'deer',
          from: '2026-09-12',
          to: '2026-09-12',
          opens: true,
          closes: false,
          first_open: '2026-09-12',
          last_close: '2026-10-16',
          first_close: '2026-10-16',
          areas: 2,
          hunts: 2,
          names: [COMMA_NAME, 'Near WMA'],
        },
        {
          animal: 'Bear',
          group: null,
          animals: ['Bear'],
          weapon_type: 'Archery',
          icon: 'bear',
          from: '2026-09-06',
          to: '2026-09-12',
          opens: false,
          closes: false,
          first_open: '2026-09-01',
          last_close: '2026-09-30',
          first_close: '2026-09-30',
          areas: 1,
          hunts: 1,
          names: ['Far WMA'],
        },
        {
          animal: 'Squirrel',
          group: null,
          animals: ['Squirrel'],
          weapon_type: 'Small Game Weapons',
          icon: 'squirrel',
          from: '2026-09-06',
          to: '2026-09-12',
          opens: false,
          closes: false,
          first_open: '2026-08-15',
          last_close: '2027-02-28',
          first_close: '2027-02-28',
          areas: 1,
          hunts: 1,
          names: ['Statewide'],
        },
      ]);
      expect(body).toMatchObject({ undated: 1, next_open: '2026-10-17' });
    });

    it('clips bars to the week, saying which ends open and close there', async () => {
      const turn = await calendar({ from: '2026-09-27', to: '2026-10-03', animal: ['Bear', 'Deer'] });
      expect(turn.spans.map(bar)).toEqual([
        'Deer Archery 2026-09-27..2026-10-03',
        'Bear Archery 2026-09-27..2026-09-30 closes',
      ]);
      const change = await calendar({ from: '2026-10-11', to: '2026-10-17', animal: 'Deer' });
      expect(change.spans.map(bar)).toEqual([
        'Deer Archery 2026-10-11..2026-10-16 closes',
        'Deer Firearms 2026-10-17..2026-10-17 opens',
      ]);
    });

    it("applies the search's filters and side, but not its dates", async () => {
      const deer = await calendar({ ...week, animal: 'Deer', start_date: '2026-12-01', when: 'now' });
      expect(deer.spans.map(bar)).toEqual(['Deer Archery 2026-09-12..2026-09-12 opens']);
      expect(deer).toMatchObject({ undated: 0, next_open: '2026-10-17' });
      const statewide = await calendar({ from: '2026-08-09', to: '2026-08-15', scope: 'statewide' });
      expect(statewide.spans.map(bar)).toEqual(['Squirrel Small Game Weapons 2026-08-15..2026-08-15 opens']);
      expect(statewide.next_open).toBeNull();
      const grouped = await calendar({ from: '2026-08-09', to: '2026-08-15', animal_group: 'small-game' });
      expect(grouped.spans).toMatchObject([
        { animal: 'Small game', group: 'small-game', animals: ['Squirrel'], icon: 'squirrel' },
      ]);
    });

    describe('merging', () => {
      const record = (name: string, animal: string, weapon: string, start: string, end: string | null) => ({
        location_type: 'WMA' as const,
        location_name: name,
        counties: [],
        animal,
        weapon_type: weapon,
        start_date: start,
        end_date: end,
        specifications: [],
        bag_limit_notes: '',
        source_page: 1,
        source_text: `${name} ${animal} ${weapon} ${start}`,
        publicLandKey: null,
      });
      /** Sunday Nov 17 to Saturday Nov 23, 2030. */
      const window = { from: '2030-11-17', to: '2030-11-23' };

      beforeEach(async () => {
        await stores.hunts.importSeason({
          seasonStartYear: 2030,
          sourceFile: '2030.pdf',
          fileSha256: '2030',
          llmCalls: 0,
          warnings: [],
          records: [
            // Six duck areas open all week, from different days to different days: one bar.
            ...['A', 'B', 'C', 'D', 'E', 'F'].map((letter, i) =>
              record(`${letter} WMA`, 'Duck', 'Shotgun', `2030-11-0${String(i + 1)}`, `2031-01-${String(10 + i)}`),
            ),
            // Opening on Sunday, and open since before: two bars from the same Sunday.
            record('G WMA', 'Deer', 'Firearms', '2030-11-17', '2030-11-30'),
            record('H WMA', 'Deer', 'Firearms', '2030-11-01', '2030-11-30'),
            // The same days in another weapon: Archery comes first (the booklet's order).
            record('I WMA', 'Deer', 'Archery', '2030-11-17', '2030-11-30'),
            // No end date: one day.
            record('J WMA', 'Dove', 'Not Specified', '2030-11-20', null),
          ],
        });
      });

      it('names every area, sorted, with the earliest and latest ends', async () => {
        const ducks = await calendar({ ...window, animal: 'Duck' });
        expect(ducks.spans).toMatchObject([
          {
            icon: 'duck',
            areas: 6,
            hunts: 6,
            names: ['A WMA', 'B WMA', 'C WMA', 'D WMA', 'E WMA', 'F WMA'],
            first_open: '2030-11-01',
            last_close: '2031-01-15',
            first_close: '2031-01-10',
          },
        ]);
      });

      it('keeps "opens Sunday" apart from "open since before", orders weapons and counts a hunt without an end as one day', async () => {
        const body = await calendar(window);
        expect(body.spans.map(bar)).toEqual([
          'Duck Shotgun 2030-11-17..2030-11-23',
          'Deer Archery 2030-11-17..2030-11-23 opens',
          'Deer Firearms 2030-11-17..2030-11-23 opens',
          'Deer Firearms 2030-11-17..2030-11-23',
          'Dove Not Specified 2030-11-20..2030-11-20 opens closes',
        ]);
        expect(body.spans.at(-1)).toMatchObject({ icon: 'bird', first_open: '2030-11-20', last_close: '2030-11-20' });
      });
    });

    it('refuses a window over a week, or one ending before it starts', async () => {
      expect((await post({ from: '2026-09-06', to: '2026-09-12' })).status).toBe(200);
      expect((await post({ from: '2026-09-06', to: '2026-09-13' })).status).toBe(400);
      expect((await post({ from: '2026-09-02', to: '2026-09-01' })).status).toBe(400);
      expect((await post({ from: '2026-09-01' })).status).toBe(400);
    });
  });

  describe('calendar month grid and month rail', () => {
    interface DayJson {
      readonly date: string;
      readonly open: number;
      readonly opens: number;
      readonly closes: number;
    }
    interface MonthGridJson {
      readonly days: DayJson[];
      readonly undated: number;
      readonly next_open: string | null;
    }
    interface MonthRailJson {
      readonly months: { month: string; open: number; opens: number }[];
    }
    const post = async (path: string, body: object): Promise<Response> =>
      app.request(`/api/hunts/calendar/${path}/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    const grid = async (body: object): Promise<MonthGridJson> => {
      const res = await post('month', body);
      expect(res.status).toBe(200);
      return (await res.json()) as MonthGridJson;
    };
    const rail = async (body: object): Promise<MonthRailJson> => {
      const res = await post('months', body);
      expect(res.status).toBe(200);
      return (await res.json()) as MonthRailJson;
    };
    /** September 2026 as a six-week grid, Monday Aug 31 to Sunday Oct 11. */
    const september = { from: '2026-08-31', to: '2026-10-11' };

    it('counts every day of the window as the search counts that day', async () => {
      const body = await grid({ ...september, season: 2026 });
      expect(body.days).toHaveLength(42);
      expect(body.days[0]?.date).toBe('2026-08-31');
      expect(body.days.at(-1)?.date).toBe('2026-10-11');
      for (const day of body.days) {
        const search = await get(`season=2026&start_date=${day.date}&end_date=${day.date}&limit=1`);
        expect([day.date, day.open]).toEqual([day.date, search.total]);
      }
    });

    it('says which hunts open and close on a day', async () => {
      const deer = await grid({ ...september, animal: ['Bear', 'Deer'] });
      const on = (date: string): DayJson | undefined => deer.days.find((d) => d.date === date);
      expect(on('2026-09-01')).toMatchObject({ opens: 1, closes: 0 });
      // Two deer hunts open on Sep 12, at two places.
      expect(on('2026-09-12')).toMatchObject({ open: 3, opens: 2, closes: 0 });
      expect(on('2026-09-30')).toMatchObject({ open: 3, opens: 0, closes: 1 });
      expect(on('2026-10-01')).toMatchObject({ open: 2, opens: 0, closes: 0 });
    });

    it("applies the search's filters and side, but not its dates", async () => {
      const deer = await grid({ ...september, animal: 'Deer', start_date: '2026-12-01', when: 'now' });
      expect(deer.days.find((d) => d.date === '2026-09-12')?.open).toBe(2);
      expect(deer.next_open).toBe('2026-10-17');
      const statewide = await grid({ from: '2026-08-01', to: '2026-08-31', scope: 'statewide' });
      expect(statewide.days.filter((d) => d.opens > 0).map((d) => d.date)).toEqual(['2026-08-15']);
      expect(statewide.next_open).toBeNull();
    });

    it('refuses a window over six weeks, or one ending before it starts', async () => {
      expect((await post('month', { from: '2026-08-31', to: '2026-10-11' })).status).toBe(200);
      expect((await post('month', { from: '2026-08-31', to: '2026-10-12' })).status).toBe(400);
      expect((await post('month', { from: '2026-09-02', to: '2026-09-01' })).status).toBe(400);
      expect((await post('month', { from: '2026-09-01' })).status).toBe(400);
    });

    it('counts each month of the hunt year, August to May', async () => {
      const body = await rail({ season: 2026, animal: ['Deer', 'Turkey'] });
      expect(body.months.map((m) => m.month)).toEqual([
        '2026-08',
        '2026-09',
        '2026-10',
        '2026-11',
        '2026-12',
        '2027-01',
        '2027-02',
        '2027-03',
        '2027-04',
        '2027-05',
      ]);
      const of = (month: string) => body.months.find((m) => m.month === month);
      expect(of('2026-08')).toMatchObject({ open: 0, opens: 0 });
      expect(of('2026-09')).toMatchObject({ open: 2, opens: 2 });
      // Both archery hunts run on from September while Firearms opens.
      expect(of('2026-10')).toMatchObject({ open: 3, opens: 1 });
      expect(of('2027-04')).toMatchObject({ open: 1, opens: 1 });
      expect(of('2027-05')).toMatchObject({ open: 1, opens: 0 });
      // The search's dates don't narrow the rail.
      expect(await rail({ season: 2026, animal: ['Deer', 'Turkey'], start_date: '2027-04-01' })).toEqual(body);
    });

    it('takes exactly one hunt year', async () => {
      expect((await post('months', {})).status).toBe(400);
      expect((await post('months', { season: [2025, 2026] })).status).toBe(400);
    });

    it('needs a sign-in to count by marks', async () => {
      expect((await post('month', { ...september, marks: 'going' })).status).toBe(401);
      expect((await post('months', { season: 2026, marks: 'going' })).status).toBe(401);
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

  it('shows only the picked specialty kinds with only_specialty (any of, each hunt once)', async () => {
    const quota = await get('hide_specialty=true&only_specialty=true&specialty=Quota&season=2026');
    expect(quota.hunts.map((h) => h.source_text).sort()).toEqual([
      'farDeerFirearms',
      'nearDeerArchery',
      'nearDeerFirearms',
    ]);
    // Quota or Youth: two hunts carry both and count once.
    const either = await get('hide_specialty=true&only_specialty=true&specialty=Quota&specialty=Youth&season=2026');
    expect(either.hunts.map((h) => h.source_text).sort()).toEqual([
      'farBearArchery',
      'farDeerFirearms',
      'nearDeerArchery',
      'nearDeerFirearms',
    ]);
    // With the other filters: Deer, dates, and the statewide side (no specialty hunts there).
    expect((await get('hide_specialty=true&only_specialty=true&specialty=Youth&animal=Deer&season=2026')).total).toBe(
      2,
    );
    expect(
      (
        await get('hide_specialty=true&only_specialty=true&specialty=Quota&start_date=2026-11-01&season=2026')
      ).hunts.map((h) => h.source_text),
    ).toEqual(['farDeerFirearms']);
    expect((await get('scope=statewide&hide_specialty=true&only_specialty=true&specialty=Quota')).total).toBe(0);
  });

  it('refuses only_specialty without a kind, and counts nothing hidden with it', async () => {
    // Without a kind (or without hiding specialty hunts) it would quietly return every hunt.
    expect(await status('hide_specialty=true&only_specialty=true')).toBe(400);
    expect(await status('only_specialty=true&specialty=Quota')).toBe(400);
    const none = await get('hide_specialty=true&only_specialty=true&specialty=Quota&animal=Bear&season=2026');
    expect(none).toMatchObject({ total: 0, hidden_specialty: 0 });
  });

  it('applies only_specialty to the map, the calendar and the export', async () => {
    const body = { season: ['2026'], hide_specialty: true, only_specialty: true, specialty: ['Youth'] };
    const json = { method: 'POST', headers: { 'Content-Type': 'application/json' } };
    const map = await app.request('/api/hunts/locations/search', { ...json, body: JSON.stringify(body) });
    const points = (await map.json()) as { unmapped: number; features: { properties: Record<string, unknown> }[] };
    expect(points.features.map((f) => [f.properties.name, f.properties.hunt_count])).toEqual([
      ['Far WMA', 2],
      ['Near WMA', 1],
    ]);
    expect(points.unmapped).toBe(0);

    const week = await app.request('/api/hunts/calendar/search', {
      ...json,
      body: JSON.stringify({ ...body, from: '2026-09-14', to: '2026-09-20' }),
    });
    expect(week.status).toBe(200);
    const spans = (await week.json()) as { spans: { animal: string }[] };
    expect(spans.spans.map((s) => s.animal).sort()).toEqual(['Bear', 'Deer']);

    const csv = await app.request('/api/hunts/export', { ...json, body: JSON.stringify({ ...body, format: 'csv' }) });
    expect(csv.headers.get('x-total-count')).toBe('3');
    const bad = await app.request('/api/hunts/export', {
      ...json,
      body: JSON.stringify({ format: 'csv', hide_specialty: true, only_specialty: true }),
    });
    expect(bad.status).toBe(400);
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

  it('searches the newest hunt year for "latest", and every year without a season', async () => {
    const [years, latest, newest] = await Promise.all([get(''), get('season=latest'), get('season=2026')]);
    expect(latest.total).toBeGreaterThan(0);
    expect(latest).toEqual(newest);
    expect(years.total).toBeGreaterThan(latest.total);
    expect((await exportFile({ season: 'latest' })).headers.get('X-Total-Count')).toBe(String(newest.hunt_total));

    // It names one year, so it can't join others, and staff lists and the month rail take years only.
    expect(await status('season=latest&season=2026')).toBe(400);
    const rail = await app.request('/api/hunts/calendar/months/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ season: 'latest' }),
    });
    expect(rail.status).toBe(400);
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
    const res = await exportFile({ format: 'csv', lat: 32.9, lon: -84.0, radius_miles: 50, limit: 1 });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="hunts.csv"');
    expect(res.headers.get('x-total-count')).toBe('6');
    const lines = (await res.text()).trim().split('\n');
    expect(lines[0]).toMatch(
      /^Location Type,Location Name,.*,Distance \(mi\),Last season,Last hunters,Last harvest,Last success %,Avg success %,Avg seasons,Best buck \(inches\),Best buck type,County record \(county-wide\),Buck success %,Peak rut \(est\.\),Notices,Area page$/,
    );
    expect(lines).toHaveLength(1 + 6); // header + every match, ignoring limit
    // Whole miles, as the site shows them: the Web sends a rounded point.
    const answer = (await (await app.request('/api/hunts?lat=32.9&lon=-84.0&radius_miles=50&limit=100')).json()) as {
      hunts: { distance_miles: number }[];
    };
    const miles = [...new Set(answer.hunts.map((h) => h.distance_miles))];
    expect(miles.some((m) => !Number.isInteger(m))).toBe(true);
    const row = lines.find((line) => line.includes('Far WMA')) ?? '';
    expect(row).toMatch(/,41,/);
    expect(row).not.toMatch(/,41\.\d/);
  });

  it('exports only from a JSON body, so a search point stays out of the URL', async () => {
    expect((await app.request('/api/hunts/export?format=csv&lat=32.9&lon=-84.0')).status).toBe(404);
    expect((await exportFile({ format: 'pdf' })).status).toBe(400);
  });

  it('exports XLSX, and search itself always returns JSON', async () => {
    const xlsx = await exportFile({ format: 'xlsx', animal: ['Deer'] });
    expect(xlsx.headers.get('content-type')).toContain('spreadsheetml');
    const json = await app.request('/api/hunts?format=csv');
    expect(json.headers.get('content-type')).toContain('application/json');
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
