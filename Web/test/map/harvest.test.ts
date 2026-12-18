import { describe, expect, it } from 'vitest';
import type { CountyHarvestResponse } from '../../src/api/client';
import {
  HARVEST_MAP_CHOICES,
  harvestChoiceAnimal,
  harvestLegend,
  harvestMapLayers,
  rateLabel,
  unitCaption,
} from '../../src/map/harvest';
import { LEVEL_COLORS } from '../../src/nearby/nearby';
import { NO_ZONE_COLOR, ZONE_FILL_LAYER } from '../../src/map/zones';

const county = (name: string, level: 'high' | 'moderate' | 'low' | 'rare', rate: number) => ({
  county: name,
  level,
  rate,
  per_year: rate,
  years: [{ year: 2025, harvested: rate }],
});

const BEAR: CountyHarvestResponse = {
  animal: 'Bear',
  unit: 'bears_per_100_sq_mi',
  levels: [
    { level: 'high', from: 10 },
    { level: 'moderate', from: 5 },
    { level: 'low', from: 1 },
    { level: 'rare', from: 0 },
  ],
  source: { name: 'DNR', url: 'https://example.test/' },
  counties: [county('Lumpkin', 'high', 20), county('Union', 'high', 17), county('White', 'moderate', 6)],
};

const TURKEY: CountyHarvestResponse = {
  ...BEAR,
  animal: 'Turkey',
  unit: 'gobblers_per_sq_mi',
  levels: [
    { level: 'high', from: 0.3 },
    { level: 'moderate', from: 0.17 },
    { level: 'low', from: 0.08 },
    { level: 'rare', from: 0 },
  ],
  counties: [county('Polk', 'high', 0.81)],
};

describe('county map harvest layers', () => {
  it('tells its "Map shows" values apart from zone layers', () => {
    expect(harvestChoiceAnimal(HARVEST_MAP_CHOICES.Bear)).toBe('Bear');
    expect(harvestChoiceAnimal(HARVEST_MAP_CHOICES.Turkey)).toBe('Turkey');
    expect(harvestChoiceAnimal('3')).toBeNull();
    expect(harvestChoiceAnimal(null)).toBeNull();
  });

  it('gives each level its range in the unit and its county count, highest first', () => {
    expect(harvestLegend(BEAR).map((r) => [r.label, r.counties])).toEqual([
      ['High · 10 or more', 2],
      ['Moderate · 5–10', 1],
      ['Low · 1–5', 0],
      ['Rare · under 1', 0],
    ]);
    expect(harvestLegend(TURKEY).map((r) => r.label)).toEqual([
      'High · 0.30 or more',
      'Moderate · 0.17–0.30',
      'Low · 0.08–0.17',
      'Rare · under 0.08',
    ]);
    expect(unitCaption('gobblers_per_sq_mi')).toBe('Gobblers per sq mi per spring');
    expect(rateLabel('bears_per_100_sq_mi', 20)).toBe('20.0 bears per 100 sq mi per year');
    expect(rateLabel('gobblers_per_sq_mi', 0.4)).toBe('0.40 gobblers per sq mi per spring');
  });

  it('fills counties by level, grey without figures, keeping the zone fill layer id', () => {
    const plain = (layer: unknown): { id?: string; paint: Record<string, unknown> } =>
      layer as { id?: string; paint: Record<string, unknown> };
    const fill = plain(harvestMapLayers(BEAR.counties, ['White'])[0]);
    expect(fill.id).toBe(ZONE_FILL_LAYER);
    expect(fill.paint['fill-color']).toEqual([
      'match',
      ['get', 'name'],
      ['Lumpkin', 'Union'],
      LEVEL_COLORS.high,
      ['White'],
      LEVEL_COLORS.moderate,
      NO_ZONE_COLOR,
    ]);
    expect(plain(harvestMapLayers([], [])[0]).paint['fill-color']).toBe(NO_ZONE_COLOR);
  });
});
