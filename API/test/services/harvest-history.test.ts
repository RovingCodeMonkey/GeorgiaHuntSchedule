import { describe, expect, it } from 'vitest';
import type { HarvestStatForHistory, HistoryCandidateHunt, HuntHarvestHistory } from '../../src/domain/harvest.js';
import {
  buildHarvestHistory,
  buildHistoryWithBucks,
  HISTORY_DECAY,
  PRIOR_HUNTERS,
  shiftYears,
} from '../../src/services/harvest-history.js';

const hunt = (over: Partial<HistoryCandidateHunt> = {}): HistoryCandidateHunt => ({
  id: 1,
  seasonStartYear: 2025,
  publicLandId: 10,
  animal: 'Deer',
  weaponType: 'Firearms',
  startDate: '2025-10-29',
  endDate: '2025-11-01',
  locationName: 'Berry College WMA',
  tags: [],
  ...over,
});

let nextId = 100;
const stat = (over: Partial<HarvestStatForHistory> = {}): HarvestStatForHistory => ({
  id: nextId++,
  seasonStartYear: 2024,
  publicLandId: 10,
  locationName: null,
  animal: 'Deer',
  weaponType: 'Firearms',
  startDate: '2024-10-30',
  endDate: '2024-11-02',
  hunterNumber: 100,
  harvestedMale: 7,
  harvestedFemale: 3,
  harvestedTotal: 10,
  sourceObjectId: nextId,
  sourceWma: 'Berry College WMA',
  tags: [],
  ...over,
});

const only = (hunts: HistoryCandidateHunt[], stats: HarvestStatForHistory[]): HuntHarvestHistory => {
  const [row, ...rest] = buildHarvestHistory(hunts, stats);
  if (!row || rest.length > 0) throw new Error('expected exactly one history row');
  return row;
};

describe('buildHarvestHistory', () => {
  it("takes the previous season's figures and a success rate", () => {
    const s = stat({ hunterNumber: 461, harvestedTotal: 85 });
    expect(only([hunt()], [s])).toEqual({
      huntId: 1,
      lastSeason: 2024,
      lastStatId: s.id,
      lastHunters: 461,
      lastHarvest: 85,
      lastSuccess: 85 / 461,
      avgSuccess: 85 / 461,
      avgSeasons: 1,
      avgFirstSeason: 2024,
      typicalSuccess: 85 / 461,
    });
  });

  it('matches dates moved by up to a week, start and end each, and picks the closest', () => {
    const week = stat({ startDate: '2024-10-22', endDate: '2024-10-25' }); // 7 days early
    expect(only([hunt()], [week]).lastStatId).toBe(week.id);
    const eightDays = stat({ startDate: '2024-10-21', endDate: '2024-10-24' });
    expect(buildHarvestHistory([hunt()], [eightDays])).toEqual([]);
    const closer = stat({ startDate: '2024-10-28', endDate: '2024-10-31' }); // 1 day early
    expect(only([hunt()], [week, closer]).lastStatId).toBe(closer.id);
  });

  it('moves the dates of older seasons forward by as many years', () => {
    const old = stat({ seasonStartYear: 2020, startDate: '2020-10-31', endDate: '2020-11-03' });
    expect(only([hunt()], [old]).lastSeason).toBe(2020);
  });

  it("falls back to the season's undated statistic, and an undated hunt only matches that", () => {
    const dated = stat({ weaponType: 'Archery', startDate: '2024-12-01', endDate: '2024-12-10' });
    const undated = stat({ weaponType: 'Archery', startDate: null, endDate: null });
    const archery = hunt({ weaponType: 'Archery', startDate: '2025-09-13', endDate: '2025-10-28' });
    expect(only([archery], [dated, undated]).lastStatId).toBe(undated.id);
    const undatedHunt = hunt({ weaponType: 'Archery', startDate: null, endDate: null });
    expect(only([undatedHunt], [dated, undated]).lastStatId).toBe(undated.id);
  });

  it('uses a compatible weapon only when the place has none of its own that season', () => {
    const firearms = stat();
    const shotgun = hunt({ weaponType: 'Shotgun Only' });
    expect(only([shotgun], [firearms]).lastStatId).toBe(firearms.id);
    const own = stat({ weaponType: 'Shotgun Only' });
    expect(only([shotgun], [firearms, own]).lastStatId).toBe(own.id);
    expect(buildHarvestHistory([hunt({ weaponType: 'Archery' })], [firearms])).toEqual([]);
  });

  it('matches the place by public land, or by name when the hunt has none', () => {
    expect(buildHarvestHistory([hunt()], [stat({ publicLandId: 11, sourceWma: 'Other WMA' })])).toEqual([]);
    const byName = stat({ publicLandId: null, locationName: 'Otting Tract WMA' });
    const park = hunt({ publicLandId: null, locationName: 'Otting Tract' });
    expect(only([park], [byName]).lastStatId).toBe(byName.id);
    // Seasons older than our booklets keep the source's own name.
    const sourceName = stat({ publicLandId: null, sourceWma: 'Otting Tract WMA' });
    expect(only([park], [sourceName]).lastStatId).toBe(sourceName.id);
  });

  it('breaks ties on tags, then on the area name', () => {
    const youth = stat({ tags: ['Youth'] });
    const general = stat();
    expect(only([hunt({ tags: ['Youth'] })], [general, youth]).lastStatId).toBe(youth.id);
    expect(only([hunt()], [youth, general]).lastStatId).toBe(general.id);
    // A youth hunt's results are never an open hunt's history, nor the other way round.
    expect(buildHarvestHistory([hunt()], [youth])).toEqual([]);
    expect(buildHarvestHistory([hunt({ tags: ['Youth'] })], [general])).toEqual([]);
    const subArea = stat({ sourceWma: 'Berry College WMA - Sub Area' });
    const main = stat();
    expect(only([hunt({ locationName: 'Berry College WMA Sub Area' })], [main, subArea]).lastStatId).toBe(subArea.id);
  });

  it('weighs each older season 0.7 of the next and keeps the gap of a missing season', () => {
    expect(HISTORY_DECAY).toBe(0.7);
    const recent = stat({ hunterNumber: 100, harvestedTotal: 20 });
    const older = stat({
      seasonStartYear: 2023,
      startDate: '2023-10-31',
      endDate: '2023-11-03',
      hunterNumber: 100,
      harvestedTotal: 10,
    });
    // Without the typical rate, two seasons share the weight 1 : 0.7 (≈ 0.59 / 0.41).
    const two = buildHarvestHistory([hunt()], [recent, older], { priorHunters: 0 })[0];
    expect(two?.avgSuccess).toBeCloseTo((1 * 0.2 + 0.7 * 0.1) / 1.7);

    // No 2023: 2022 weighs λ² against 2024's 1.
    const gap = stat({
      seasonStartYear: 2022,
      startDate: '2022-10-29',
      endDate: '2022-11-01',
      hunterNumber: 100,
      harvestedTotal: 10,
    });
    const w = HISTORY_DECAY ** 2;
    const result = buildHarvestHistory([hunt()], [recent, gap], { priorHunters: 0 })[0];
    expect(result?.avgSuccess).toBeCloseTo((20 + w * 10) / (100 + w * 100));
    expect(result).toMatchObject({ lastSeason: 2024, avgSeasons: 2, avgFirstSeason: 2022 });
  });

  it('adds k hunters at the typical rate for the animal and weapon in earlier seasons', () => {
    expect(PRIOR_HUNTERS).toBe(30);
    // Another place's statistics set the typical deer firearms rate: 20%.
    const elsewhere = stat({ publicLandId: 99, sourceWma: 'Elsewhere WMA', hunterNumber: 1000, harvestedTotal: 200 });
    const small = stat({ hunterNumber: 3, harvestedTotal: 2 });
    const k = PRIOR_HUNTERS;
    const p0 = (200 + 2) / (1000 + 3);
    const history = only([hunt()], [elsewhere, small]);
    expect(history.avgSuccess).toBeCloseTo((2 + k * p0) / (3 + k));
    // The typical rate is kept for the Recommended sort.
    expect(history.typicalSuccess).toBeCloseTo(p0);
    expect(history.lastSuccess).toBeCloseTo(2 / 3); // last season's figures stay as reported
    // A big hunt barely moves.
    const big = stat({ hunterNumber: 3000, harvestedTotal: 600 * 2 });
    expect(only([hunt()], [elsewhere, big]).avgSuccess).toBeCloseTo(0.4, 1);
    // Only seasons before the hunt's count toward the typical rate, and only the same weapon.
    const later = stat({ seasonStartYear: 2025, publicLandId: 99, hunterNumber: 1000, harvestedTotal: 900 });
    const archery = stat({ weaponType: 'Archery', publicLandId: 99, hunterNumber: 1000, harvestedTotal: 900 });
    expect(only([hunt()], [elsewhere, small, later, archery]).avgSuccess).toBeCloseTo((2 + k * p0) / (3 + k));
  });

  it('pools harvest and hunters rather than averaging rates', () => {
    const big = stat({ hunterNumber: 1000, harvestedTotal: 100 });
    const small = stat({
      seasonStartYear: 2023,
      startDate: '2023-10-31',
      endDate: '2023-11-03',
      hunterNumber: 10,
      harvestedTotal: 10,
    });
    const w = HISTORY_DECAY;
    expect(buildHarvestHistory([hunt()], [big, small], { priorHunters: 0 })[0]?.avgSuccess).toBeCloseTo(
      (100 + w * 10) / (1000 + w * 10),
    );
  });

  it("counts only seasons before the hunt's own, and skips seasons nobody hunted", () => {
    const same = stat({ seasonStartYear: 2025, startDate: '2025-10-29', endDate: '2025-11-01' });
    expect(buildHarvestHistory([hunt()], [same])).toEqual([]);
    const empty = stat({ hunterNumber: 0, harvestedTotal: 0 });
    const older = stat({ seasonStartYear: 2023, startDate: '2023-10-31', endDate: '2023-11-03' });
    expect(only([hunt()], [empty, older]).lastSeason).toBe(2023);
  });

  it('keeps animals apart', () => {
    expect(buildHarvestHistory([hunt({ animal: 'Bear' })], [stat()])).toEqual([]);
  });
});

describe('shiftYears', () => {
  it('keeps the month and day, and turns 29 February into the 28th outside leap years', () => {
    expect(shiftYears('2024-10-30', 1)).toBe('2025-10-30');
    expect(shiftYears('2024-02-29', 1)).toBe('2025-02-28');
    expect(shiftYears('2024-02-29', 4)).toBe('2028-02-29');
  });
});

describe('buck history', () => {
  it('counts bucks only, skipping seasons without a buck count', () => {
    const counted = stat({ seasonStartYear: 2024, hunterNumber: 100, harvestedMale: 20, harvestedTotal: 30 });
    const noCount = stat({
      seasonStartYear: 2023,
      startDate: '2023-11-01',
      endDate: '2023-11-04',
      hunterNumber: 100,
      harvestedMale: null,
      harvestedFemale: null,
      harvestedTotal: 50,
    });
    const [row] = buildHistoryWithBucks([hunt()], [counted, noCount], ['Deer']);
    expect(row?.avgSeasons).toBe(2);
    expect(row?.buck).toMatchObject({ lastSeason: 2024, lastHunters: 100, lastHarvest: 20, avgSeasons: 1 });
    // Pooled toward the typical rate of the bucks themselves (20%), not of every deer.
    expect(row?.buck?.typicalSuccess).toBeCloseTo(0.2);
    expect(row?.buck?.avgSuccess).toBeCloseTo(0.2);
  });

  it('rates a hunt where only does were taken low', () => {
    const elsewhere = stat({
      publicLandId: 99,
      sourceWma: 'Other WMA',
      hunterNumber: 400,
      harvestedMale: 80,
      harvestedTotal: 100,
    });
    const does = stat({ hunterNumber: 100, harvestedMale: 0, harvestedFemale: 40, harvestedTotal: 40 });
    const [row] = buildHistoryWithBucks([hunt()], [elsewhere, does], ['Deer']);
    expect(row?.avgSuccess).toBeGreaterThan(0.3);
    expect(row?.buck?.lastHarvest).toBe(0);
    expect(row?.buck?.avgSuccess ?? 1).toBeLessThan(0.1);
  });

  it('gives other animals none', () => {
    const bear = stat({ animal: 'Bear', harvestedMale: null, harvestedFemale: null, harvestedTotal: 3 });
    const [row] = buildHistoryWithBucks([hunt({ animal: 'Bear' })], [bear], ['Deer']);
    expect(row?.buck).toBeNull();
  });
});
