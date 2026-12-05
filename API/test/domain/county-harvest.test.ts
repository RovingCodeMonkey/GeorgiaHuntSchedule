import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import {
  areaSqMi,
  areaTurkeyHarvest,
  bearLevel,
  broodFigures,
  BearHarvestSeedSchema,
  countyBearFigure,
  latestSeasons,
  levelRange,
  countyTurkeyFigure,
  turkeyLevel,
  turkeySortValue,
  TurkeySpringSchema,
  turkeyWmaFigure,
  turkeyWmaName,
  type BearHarvestSeed,
  type HarvestLevel,
} from '../../src/domain/county-harvest.js';
import { readBearHarvest } from '../../src/infra/data/bear-harvest-files.js';
import { turkeySeedFiles } from '../../src/infra/data/turkey-files.js';
import { readCountyShapes } from '../../src/infra/data/zone-map-files.js';
import { parseLocationsCsv } from '../../src/services/locations.js';

const PDF = 'https://georgiawildlife.com/sites/default/files/wrd/pdf/harvest/bear-2025.pdf';

function seed(seasons: BearHarvestSeed['seasons']): unknown {
  return {
    format: 'ga-hunts/bear-harvest/v1',
    source: { key: 'test', name: 'Test', url: 'https://example.org/' },
    zones_source: PDF,
    zones: [],
    seasons,
  };
}

const season2025 = {
  season: 2025,
  pdf: PDF,
  county_table: 'all' as const,
  county_subtotal: { female: 3, male: 4 },
  wma_subtotal: { female: 1, male: 0 },
  counties: [
    { county: 'Union', female: 1, male: 2 },
    { county: 'White', female: 2, male: 2 },
  ],
  wmas: [{ wma: 'Chestatee', female: 1, male: 0 }],
};

describe('bear levels', () => {
  it('puts bears per 100 square miles into fixed levels', () => {
    expect([0, 0.99, 1, 4.99, 5, 9.99, 10, 25].map(bearLevel)).toEqual([
      'rare',
      'rare',
      'low',
      'low',
      'moderate',
      'moderate',
      'high',
      'high',
    ]);
  });

  it('gives an area the range of its counties’ levels, never an average', () => {
    expect(levelRange([])).toBeNull();
    expect(levelRange(['low'])).toEqual(['low', 'low']);
    expect(levelRange(['high', 'moderate', 'high'])).toEqual(['moderate', 'high']);
    expect(levelRange(['high', 'rare', 'low'])).toEqual(['rare', 'high']);
  });

  it('averages a county’s latest five seasons, newest first', () => {
    const rows = [2018, 2019, 2020, 2021, 2022, 2023].map((season) => ({ season, harvested: season - 2018 }));
    expect(latestSeasons(rows).map((r) => r.season)).toEqual([2023, 2022, 2021, 2020, 2019]);
    const figure = countyBearFigure('White', rows, 250);
    expect(figure?.perYear).toBe(3); // 5 + 4 + 3 + 2 + 1
    expect(figure?.per100SqMi).toBeCloseTo(1.2);
    expect(figure?.level).toBe('low');
    expect(countyBearFigure('White', [], 250)).toBeNull();
    expect(countyBearFigure('White', rows, undefined)).toBeNull();
    expect(countyBearFigure('White', rows, 0)).toBeNull();
  });

  it('measures polygons in square miles, holes subtracted', () => {
    const square = (lon: number, lat: number, size: number): number[][] => [
      [lon, lat],
      [lon + size, lat],
      [lon + size, lat + size],
      [lon, lat + size],
      [lon, lat],
    ];
    // One degree square at the equator: about 69.2 by 69.1 miles.
    const degree = areaSqMi({ type: 'Polygon', coordinates: [square(0, 0, 1)] });
    expect(degree).toBeGreaterThan(4770);
    expect(degree).toBeLessThan(4790);
    const holed = areaSqMi({ type: 'Polygon', coordinates: [square(0, 0, 1), square(0.25, 0.25, 0.5)] });
    expect(holed / degree).toBeCloseTo(0.75, 2);
    const two = areaSqMi({ type: 'MultiPolygon', coordinates: [[square(0, 0, 1)], [square(2, 0, 1)]] });
    expect(two / degree).toBeCloseTo(2, 3);
  });
});

describe('bear harvest seed schema', () => {
  it('accepts rows that add up to the PDF’s subtotals', () => {
    expect(BearHarvestSeedSchema.safeParse(seed([season2025])).success).toBe(true);
  });

  it('refuses a transcription that doesn’t add up, and a season listed twice', () => {
    const typo = { ...season2025, counties: [{ county: 'Union', female: 1, male: 2 }] };
    expect(BearHarvestSeedSchema.safeParse(seed([typo])).error?.issues[0]?.message).toBe(
      "2025: county rows add up to 1 + 2, the PDF's subtotal is 3 + 4",
    );
    expect(BearHarvestSeedSchema.safeParse(seed([season2025, season2025])).error?.issues[0]?.message).toBe(
      'season 2025 is listed twice',
    );
  });
});

describe('committed bear summaries (seed/bear-harvest-ga.json)', () => {
  it('adds up, and spells every county as the county outlines do', async () => {
    const bear = await readBearHarvest('seed'); // parsing checks every subtotal
    const outlines = await readCountyShapes('seed');
    const names = new Set(outlines?.features.map((f) => f.properties.name));
    expect(bear?.seasons.map((s) => `${String(s.season)} ${s.county_table}`)).toEqual([
      '2025 all',
      '2024 all',
      '2023 all',
      '2020 all',
      '2019 outside-wmas',
    ]);
    expect(bear?.seasons.flatMap((s) => s.counties.map((c) => c.county)).filter((c) => !names.has(c))).toEqual([]);
    // The Southern Zone's five seasons from the 2025 chart.
    expect(bear?.zones.filter((z) => z.season >= 2021).map((z) => z.south)).toEqual([136, 173, 175, 95, 157]);
  });

  it('gives these levels to the plan’s example areas (a new season shows up here)', async () => {
    const bear = await readBearHarvest('seed');
    const outlines = await readCountyShapes('seed');
    const areas = new Map(outlines?.features.map((f) => [f.properties.name, areaSqMi(f.geometry)]));
    const rows = new Map<string, { season: number; harvested: number }[]>();
    for (const s of bear?.seasons ?? []) {
      if (s.county_table !== 'all') continue;
      for (const c of s.counties) {
        rows.set(c.county, [...(rows.get(c.county) ?? []), { season: s.season, harvested: c.female + c.male }]);
      }
    }
    const level = (county: string): HarvestLevel | null =>
      countyBearFigure(county, rows.get(county) ?? [], areas.get(county))?.level ?? null;

    const locations = parseLocationsCsv(await readFile('data/ga-locations-2026.csv', 'utf8'));
    const shown = [
      'CHESTATEE WMA',
      'COHUTTA WMA',
      'WARWOMAN WMA',
      'ALLATOONA WMA',
      'J. L. LESTER WMA',
      'DIXON MEMORIAL WMA',
    ].map((name) => {
      const counties = locations.find((l) => l.name === name)?.counties ?? [];
      const levels = counties.map((c) => `${c} ${level(c) ?? '–'}`);
      const range = levelRange(counties.flatMap((c) => level(c) ?? []));
      return `${name}: ${levels.join(', ')} → ${range ? range.join('–') : 'zone total only'}`;
    });
    expect(shown).toMatchInlineSnapshot(`
      [
        "CHESTATEE WMA: Lumpkin high, Union moderate, White high → moderate–high",
        "COHUTTA WMA: Murray high, Fannin low, Gilmer high → low–high",
        "WARWOMAN WMA: Rabun moderate → moderate–moderate",
        "ALLATOONA WMA: Bartow low, Cherokee low → low–low",
        "J. L. LESTER WMA: Polk rare → rare–rare",
        "DIXON MEMORIAL WMA: Ware –, Brantley – → zone total only",
      ]
    `);
  });
});

describe('turkey levels and WMA figures', () => {
  it('puts gobblers per square mile of county into fixed levels', () => {
    expect([0, 0.079, 0.08, 0.169, 0.17, 0.299, 0.3, 0.81].map(turkeyLevel)).toEqual([
      'rare',
      'rare',
      'low',
      'low',
      'moderate',
      'moderate',
      'high',
      'high',
    ]);
    // Polk: about 242 gobblers a spring on 312 sq mi.
    const polk = countyTurkeyFigure('Polk', [{ season: 2024, harvested: 242 }], 312);
    expect(polk?.perSqMi).toBeCloseTo(0.776, 3);
    expect(polk?.level).toBe('high');
    expect(countyTurkeyFigure('Polk', [], 312)).toBeNull();
  });

  const springs = (harvested: number[], areaSqMi: number | null) =>
    harvested.map((h, i) => ({ season: 2024 - i, harvested: h, areaSqMi }));

  it('shows a WMA’s number only with enough gobblers, and a rate only on enough land', () => {
    // Berry College: 23 on 20.8 sq mi: a number and a rate.
    expect(turkeyWmaFigure(springs([23, 21, 25, 20, 26], 20.8))).toMatchObject({ kind: 'count', perYear: 23 });
    expect(turkeyWmaFigure(springs([23, 21, 25, 20, 26], 20.8)).perSqMi).toBeCloseTo(1.106, 3);
    // Cohutta: 18 on 145 sq mi: a number and a low rate.
    expect(turkeyWmaFigure(springs([18], 144.69)).perSqMi).toBeCloseTo(0.124, 3);
    // Broad River: 4 on 0.67 sq mi: only "a few", never 5.97 per sq mi.
    expect(turkeyWmaFigure(springs([4, 4], 0.67))).toEqual({
      kind: 'few',
      seasons: [
        { season: 2024, harvested: 4 },
        { season: 2023, harvested: 4 },
      ],
      perYear: 4,
      perSqMi: null,
    });
    // Enough birds but under 5 sq mi, or 5–9 a spring: a number without a rate.
    expect(turkeyWmaFigure(springs([12], 4.9))).toMatchObject({ kind: 'count', perSqMi: null });
    expect(turkeyWmaFigure(springs([7], 30))).toMatchObject({ kind: 'count', perSqMi: null });
    // Nothing reported.
    expect(turkeyWmaFigure(springs([0, 0], 13.5)).kind).toBe('none');
    expect(turkeyWmaFigure([]).kind).toBe('none');
  });

  it('names tract rows, and checks a spring’s hunt year and counties', () => {
    expect(turkeyWmaName({ name: 'Altamaha WMA', tract: 'WEST' })).toBe('Altamaha WMA - WEST');
    expect(turkeyWmaName({ name: 'Berry College WMA', tract: null })).toBe('Berry College WMA');
    const spring = {
      format: 'ga-hunts/turkey-harvest/v1',
      source: { key: 'ga-gamecheck-turkey', name: 'Turkey', url: 'https://example.org/' },
      spring: 2025,
      season: 2024,
      fetched_at: '2026-12-05T00:00:00Z',
      counties: [{ county: 'Polk', gobblers: 242, physio_region: '1' }],
      wmas: [],
      brood: [],
    };
    expect(TurkeySpringSchema.safeParse(spring).success).toBe(true);
    expect(TurkeySpringSchema.safeParse({ ...spring, season: 2025 }).success).toBe(false);
    expect(
      TurkeySpringSchema.safeParse({
        ...spring,
        counties: [...spring.counties, { ...spring.counties[0], county: 'polk' }],
      }).success,
    ).toBe(false);
  });
});

describe('turkey around an area', () => {
  const survey = (region: string, surveyYear: number, hens: number, poults: number) => ({
    region,
    surveyYear,
    hens,
    poults,
  });

  it('gives each region’s latest brood survey beside its average over the latest five', () => {
    const surveys = [
      survey('2', 2020, 100, 400), // the sixth survey back: left out
      ...[2021, 2022, 2023, 2024].map((y) => survey('2', y, 100, 200)),
      survey('2', 2025, 100, 150),
      survey('3', 2025, 0, 0), // no hens: skipped
      survey('1', 2025, 40, 80),
    ];
    expect(broodFigures(['2', '3', '2', '1'], surveys)).toEqual([
      { region: '1', surveyYear: 2025, hens: 40, poultsPerHen: 2, averagePerHen: null, averageYears: 1 },
      { region: '2', surveyYear: 2025, hens: 100, poultsPerHen: 1.5, averagePerHen: 1.9, averageYears: 5 },
    ]);
  });

  it('keeps a land with Game Check rows or county figures, and leaves out one with neither', () => {
    const county = {
      county: 'Polk',
      region: '1' as const,
      figure: countyTurkeyFigure('Polk', [{ season: 2025, harvested: 50 }], 100),
    };
    const few = areaTurkeyHarvest({
      counties: [county],
      landRows: [{ season: 2025, harvested: 3, areaSqMi: 20 }],
      sourceNames: ['Berry College WMA'],
      surveys: [survey('1', 2025, 10, 20)],
    });
    expect(few).toMatchObject({
      levelRange: ['high', 'high'],
      land: { kind: 'few', perYear: 3, perSqMi: null, sourceNames: ['Berry College WMA'] },
      brood: [{ region: '1', poultsPerHen: 2 }],
    });
    // Rank by the county level first, then the land's birds.
    expect(turkeySortValue(few ?? fail())).toBe(4003);
    const none = { county: 'Nowhere', region: null, figure: null };
    expect(areaTurkeyHarvest({ counties: [none], landRows: [], sourceNames: [], surveys: [] })).toBeNull();
    expect(
      areaTurkeyHarvest({
        counties: [none],
        landRows: [{ season: 2025, harvested: 0, areaSqMi: null }],
        sourceNames: ['X'],
        surveys: [],
      }),
    ).toMatchObject({ levelRange: null, land: { kind: 'none' }, brood: [] });
  });
});

function fail(): never {
  throw new Error('expected a value');
}

describe('committed turkey springs (seed/turkey-spring-YYYY.json)', () => {
  it('has five springs of every county, spelled as the county outlines, with their regions', async () => {
    const files = turkeySeedFiles('seed');
    const springs = await files.springs();
    expect(springs).toEqual([2022, 2023, 2024, 2025, 2026]);
    const outlines = await readCountyShapes('seed');
    const names = new Set(outlines?.features.map((f) => f.properties.name));
    for (const year of springs) {
      const spring = await files.read(year);
      expect(spring.counties).toHaveLength(159);
      expect(spring.counties.filter((c) => !names.has(c.county)).map((c) => c.county)).toEqual([]);
      expect(spring.counties.every((c) => c.physio_region !== null)).toBe(true);
      expect(spring.brood.map((b) => b.region)).toEqual(['1', '2', '3', '4', '5']);
    }
    // DNR's statewide total for spring 2026.
    expect((await files.read(2026)).counties.reduce((n, c) => n + c.gobblers, 0)).toBe(12635);
  });

  it('spreads counties over the provisional levels (a new spring shows up here)', async () => {
    const files = turkeySeedFiles('seed');
    const outlines = await readCountyShapes('seed');
    const areas = new Map(outlines?.features.map((f) => [f.properties.name, areaSqMi(f.geometry)]));
    const rows = new Map<string, { season: number; harvested: number }[]>();
    for (const year of await files.springs()) {
      const spring = await files.read(year);
      for (const c of spring.counties) {
        rows.set(c.county, [...(rows.get(c.county) ?? []), { season: spring.season, harvested: c.gobblers }]);
      }
    }
    const levels = [...rows].map(([county, r]) => countyTurkeyFigure(county, r, areas.get(county))?.level);
    const count = (level: HarvestLevel): number => levels.filter((l) => l === level).length;
    expect(levels.every((l) => l !== undefined)).toBe(true);
    expect({
      high: count('high'),
      moderate: count('moderate'),
      low: count('low'),
      rare: count('rare'),
    }).toMatchInlineSnapshot(`
      {
        "high": 25,
        "low": 57,
        "moderate": 56,
        "rare": 21,
      }
    `);
    expect(countyTurkeyFigure('Polk', rows.get('Polk') ?? [], areas.get('Polk'))?.level).toBe('high');
  });
});
