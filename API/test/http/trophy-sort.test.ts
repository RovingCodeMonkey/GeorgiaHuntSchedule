import { beforeAll, describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { antlerFactor, type ListedLandAntlers } from '../../src/domain/antlers.js';
import type { HuntHarvestHistory } from '../../src/domain/harvest.js';
import { deerQuality, isSmallHunt, trophyScore } from '../../src/domain/recommend.js';
import type { HuntInput } from '../../src/domain/stores.js';
import type { FilterOptionsResponse, HuntSearchResponse, PublicLandDto } from '../../src/http/rpc.js';
import { authApp, signedInUser, type AuthApp } from '../helpers/auth.js';

const at = (inches: number): number => inches * 8;
const rule = georgiaProfile.trophy;
/** The typical buck rate of every hunt below. */
const TYPICAL = 0.2;

/**
 * Three lands near the search point (33.0, -84.0): Big (a scored 175″, about 35 miles off), Small
 * (an estimated 115″, on the doorstep) and Bare (no score, on the doorstep), one deer hunt each, an
 * Antlerless Only hunt at Big, a deer hunt at no land and a bear hunt.
 */
const LANDS = [
  { name: 'Big WMA', lat: 33.5 },
  { name: 'Small WMA', lat: 33.0 },
  { name: 'Bare WMA', lat: 33.0 },
] as const;

const hunt = (label: string, land: string | null, extra: Partial<HuntInput> = {}): HuntInput => ({
  location_type: 'WMA',
  location_name: land ?? 'Nowhere WMA',
  counties: [],
  animal: 'Deer',
  weapon_type: 'Firearms',
  start_date: '2026-10-17',
  end_date: '2026-10-31',
  specifications: [],
  bag_limit_notes: '',
  source_page: 1,
  source_text: label,
  publicLandKey: land?.toUpperCase() ?? null,
  ...extra,
});

describe('the trophy sorts', () => {
  let ctx: AuthApp;
  let ids: Map<string, number>;
  let lands: Map<string, number>;
  let ann: string;

  const id = (label: string): number => ids.get(label) ?? 0;
  const landId = (name: string): number => lands.get(name) ?? 0;

  beforeAll(async () => {
    ctx = authApp();
    await ctx.stores.publicLands.upsertLands(
      LANDS.map((l) => ({
        name: l.name,
        locationType: 'WMA' as const,
        zones: [],
        counties: ['Jasper'],
        position: { lat: l.lat, lon: -84.0 },
      })),
    );
    lands = new Map((await ctx.stores.publicLands.listDetailed()).map((l) => [l.name, l.id]));
    await ctx.stores.hunts.importSeason({
      seasonStartYear: 2026,
      sourceFile: '2026.pdf',
      fileSha256: '2026',
      llmCalls: 0,
      warnings: [],
      records: [
        hunt('big', 'Big WMA'),
        hunt('small', 'Small WMA'),
        hunt('bare', 'Bare WMA'),
        hunt('antlerless', 'Big WMA', {
          start_date: '2026-11-14',
          end_date: '2026-11-15',
          specifications: ['Antlerless Only'],
        }),
        hunt('nowhere', null),
        hunt('bear', 'Big WMA', { animal: 'Bear' }),
      ],
    });
    const { hunts } = await ctx.stores.hunts.searchHunts({}, { limit: 100 });
    ids = new Map(hunts.map((h) => [h.source_text, h.id]));
    const listed = (name: string, inches: number, kind: 'scored' | 'estimate'): ListedLandAntlers => ({
      landId: landId(name),
      sourceName: name,
      score_eighths: at(inches),
      non_typical: false,
      method: 'Firearms',
      kind,
    });
    await ctx.stores.antlers.replaceList(
      [listed('Big WMA', 175, 'scored'), listed('Small WMA', 115, 'estimate')],
      [{ county: 'Jasper', score_eighths: at(188), non_typical: true, method: null }],
      [],
      { userId: null, label: null, requestId: null },
    );
    ann = (await signedInUser(ctx, { email: 'ann@example.org', role: 'user' })).cookie;
  });

  const history = (label: string, buck: number): HuntHarvestHistory => ({
    huntId: id(label),
    lastSeason: 2025,
    lastStatId: null,
    lastHunters: 100,
    lastHarvest: 50,
    lastSuccess: 0.5,
    avgSuccess: 0.5,
    avgSeasons: 1,
    avgFirstSeason: 2025,
    typicalSuccess: 0.5,
    buck: {
      lastSeason: 2025,
      lastHunters: 100,
      lastHarvest: Math.round(buck * 100),
      avgSuccess: buck,
      avgSeasons: 1,
      typicalSuccess: TYPICAL,
    },
  });

  const NEAR = { season: 2026, animal: ['Deer'], lat: 33.0, lon: -84.0 };
  const search = async (body: object, cookie?: string): Promise<{ res: Response; data: HuntSearchResponse }> => {
    const res = await ctx.request('/api/hunts/search', { json: body, ...(cookie ? { cookie } : {}) });
    expect(res.status).toBe(200);
    return { res, data: (await res.clone().json()) as HuntSearchResponse };
  };
  const order = (data: HuntSearchResponse): string[] => data.hunts.map((h) => h.source_text);

  it('ranks by antlers × closeness like the pure function, Antlerless Only and unmeasured hunts last', async () => {
    const { res, data } = await search({ ...NEAR, sort: ['-trophy'] });
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    const scored = data.hunts
      .filter((h) => h.distance_miles !== null)
      .map((h) => ({
        label: h.source_text,
        score: trophyScore({
          antlers: antlerFactor(h.antlers, h.specifications.includes('Antlerless Only'), rule),
          miles: h.distance_miles,
          small: isSmallHunt(h.animal, h.last_hunters),
        }),
      }));
    expect([...scored].sort((a, b) => b.score - a.score).map((s) => s.label)).toEqual(scored.map((s) => s.label));
    expect(order(data).slice(-2)).toEqual(['antlerless', 'nowhere']);
  });

  it('weighs buck success, never does, in trophy_success', async () => {
    await ctx.stores.harvestStats.replaceHistory([history('big', 0.02), history('bare', 0.6)], '2026-12-08T00:00:00Z');
    const { data } = await search({ season: 2026, animal: ['Deer'], sort: ['-trophy_success'] });
    const scored = data.hunts.map((h) => ({
      label: h.source_text,
      score: trophyScore({
        antlers: antlerFactor(h.antlers, h.specifications.includes('Antlerless Only'), rule),
        buckQuality: deerQuality(h.buck_history?.avg_success ?? null, h.buck_history ? TYPICAL : null),
        miles: null,
      }),
    }));
    expect([...scored].sort((a, b) => b.score - a.score).map((s) => s.label)).toEqual(scored.map((s) => s.label));
    // 0.7 × 3 beats 175″ (2.0) × 1/3.
    expect(order(data).indexOf('bare')).toBeLessThan(order(data).indexOf('big'));
    expect(data.hunts.find((h) => h.source_text === 'big')?.buck_history).toMatchObject({
      last_harvest: 2,
      avg_success: 0.02,
    });
  });

  it('sorts by the best buck on record, ignoring distance, other animals last', async () => {
    const { res, data } = await search({ ...NEAR, animal: ['Deer', 'Bear'], sort: ['-antlers'] });
    expect(res.headers.get('cache-control')).not.toBe('private, no-store');
    expect(order(data).slice(0, 3).sort()).toEqual(['antlerless', 'big', 'small']);
    expect(order(data)[2]).toBe('small');
    expect(order(data).slice(3).sort()).toEqual(['bare', 'bear', 'nowhere']);
  });

  it('boosts the viewer’s marked hunts', async () => {
    const before = await search({ ...NEAR, sort: ['-trophy'] });
    expect(order(before.data)[0]).not.toBe('bare');
    const marked = await ctx.request(`/api/me/marks/${String(id('bare'))}`, {
      method: 'PUT',
      json: { status: 'going' },
      cookie: ann,
    });
    expect(marked.status).toBe(200);
    // 0.7 × 2 (going) beats Big at 35 miles (2.0 × 0.63).
    expect(order((await search({ ...NEAR, sort: ['-trophy'] }, ann)).data)[0]).toBe('bare');
  });

  it('sends each deer hunt its land’s score and highest county record, other animals none', async () => {
    const { data } = await search({ season: 2026, animal: ['Deer', 'Bear'] });
    const of = (label: string) => data.hunts.find((h) => h.source_text === label);
    expect(of('big')?.antlers).toMatchObject({
      score_eighths: at(175),
      kind: 'scored',
      county: { county: 'Jasper', score_eighths: at(188), non_typical: true, source: 'list' },
    });
    expect(of('bear')?.antlers).toBeNull();
    expect(of('bear')?.buck_history).toBeNull();
    expect(of('nowhere')?.antlers).toBeNull();
  });

  it('gives the area page the place among scored lands and the county records', async () => {
    const res = await ctx.request(`/api/public-lands/${String(landId('Big WMA'))}`);
    const big = (await res.json()) as PublicLandDto;
    expect(big.trophy).toMatchObject({
      place: 1,
      scored_areas: 1,
      publishers: rule.publishers,
      county_records: [{ county: 'Jasper', score_eighths: at(188), source: 'list' }],
    });
    const small = (await (
      await ctx.request(`/api/public-lands/${String(landId('Small WMA'))}`)
    ).json()) as PublicLandDto;
    expect(small.trophy.place).toBeNull();
  });

  it('adds the trophy columns to exports and lists the animals with the filter options', async () => {
    const csv = await (
      await ctx.request('/api/hunts/export', { json: { format: 'csv', season: 2026, animal: ['Deer'] } })
    ).text();
    expect(csv).toContain('Best buck (inches),Best buck type,County record (county-wide),Buck success %');
    expect(csv).toContain('175 0/8,Scored buck,Jasper: 188 0/8 non-typical');
    const filters = (await (await ctx.request('/api/hunts/filters?scope=public')).json()) as FilterOptionsResponse;
    expect(filters.trophyAnimals).toEqual(['Deer']);
  });
});
