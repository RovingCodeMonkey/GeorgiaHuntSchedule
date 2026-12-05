import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import {
  areaSqMi,
  bearLevel,
  BearHarvestSeedSchema,
  countyBearFigure,
  latestSeasons,
  levelRange,
  type BearHarvestSeed,
  type HarvestLevel,
} from '../../src/domain/county-harvest.js';
import { readBearHarvest } from '../../src/infra/data/bear-harvest-files.js';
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
