import { describe, expect, it } from 'vitest';
import { areaAnimals, areaTrend, latestRows } from '../../src/area/harvest';
import { areaSearchSchema, parseLandId } from '../../src/area/schema';
import {
  areaHuntsBody,
  bookletNotes,
  bookletPages,
  bookletPagesLabel,
  directionsUrl,
  seasonSections,
} from '../../src/area/seasons';
import { buildTimeline, positionOf, timelineWindow } from '../../src/area/timeline';
import { harvestStat } from '../msw/harvest';
import { huntDto } from '../msw/hunts';

describe('area URL', () => {
  it('drops invalid values and ids', () => {
    expect(areaSearchSchema.parse({ season: 'x', tab: 'map', animal: 'Turkey' })).toEqual({
      season: undefined,
      tab: undefined,
      animal: undefined,
    });
    expect(parseLandId('12')).toBe(12);
    expect(parseLandId('0')).toBeNull();
    expect(parseLandId('1.5')).toBeNull();
    expect(parseLandId('abc')).toBeNull();
  });
});

describe('area seasons', () => {
  it('asks for every hunt of the land and year, soonest first', () => {
    expect(areaHuntsBody(7, 2026)).toEqual({
      season: ['2026'],
      public_land: ['7'],
      sort: ['start_date'],
      limit: 1000,
      offset: 0,
    });
  });

  it('splits hunts around today', () => {
    const hunts = [
      huntDto({ id: 1, start_date: '2026-12-14', end_date: '2027-01-01' }),
      huntDto({ id: 2, start_date: '2026-11-30', end_date: '2026-12-13' }),
      huntDto({ id: 3, start_date: '2026-09-12', end_date: '2026-10-16' }),
      huntDto({ id: 4, start_date: null, end_date: null }),
      huntDto({ id: 5, start_date: '2026-12-04', end_date: '2026-12-04' }),
    ];
    const s = seasonSections(hunts, '2026-12-04');
    expect(s.open.map((h) => h.id)).toEqual([2, 5]);
    expect(s.upcoming.map((h) => h.id)).toEqual([1]);
    expect(s.past.map((h) => h.id)).toEqual([3]);
    expect(s.undated.map((h) => h.id)).toEqual([4]);
  });

  it('names the booklet pages', () => {
    expect(bookletPages([{ source_page: 38 }, { source_page: 37 }, { source_page: 38 }])).toEqual([37, 38]);
    expect(bookletPagesLabel([37])).toBe('Booklet page 37');
    expect(bookletPagesLabel([37, 38])).toBe('Booklet pages 37–38');
    expect(bookletPagesLabel([12, 37])).toBe('Booklet pages 12, 37');
    expect(bookletPagesLabel([])).toBeNull();
  });

  it('collects each booklet note once, with its hunts', () => {
    expect(
      bookletNotes([
        huntDto({ bag_limit_notes: 'Either sex.' }),
        huntDto({ weapon_type: 'Firearms', bag_limit_notes: 'Either sex. ' }),
        huntDto({ weapon_type: 'Firearms', bag_limit_notes: 'Either sex.' }),
        huntDto({ bag_limit_notes: '' }),
      ]),
    ).toEqual([{ text: 'Either sex.', hunts: ['Deer · Archery', 'Deer · Firearms'] }]);
  });

  it('links directions to the destination only', () => {
    expect(directionsUrl({ lat: 34.214966, lon: -84.671466 })).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=34.21497,-84.67147',
    );
  });
});

describe('area timeline', () => {
  it('runs August to May, widened to whole months around hunts outside it', () => {
    expect(timelineWindow(2026, [])).toEqual({ start: '2026-08-01', end: '2027-05-31', days: 304 });
    expect(timelineWindow(2026, [huntDto({ start_date: '2026-07-15', end_date: '2027-06-10' })])).toEqual({
      start: '2026-07-01',
      end: '2027-06-30',
      days: 365,
    });
  });

  it('places bars, months and today, and counts undated hunts', () => {
    const hunts = [
      huntDto({ id: 1, animal: 'Turkey', weapon_type: 'Shotgun', start_date: '2027-03-21', end_date: '2027-05-15' }),
      huntDto({ id: 2, start_date: '2026-08-01', end_date: '2026-08-01' }),
      huntDto({ id: 3, start_date: '2026-10-01', end_date: '2026-10-07' }),
      huntDto({ id: 4, start_date: null, end_date: null }),
    ];
    const t = buildTimeline(2026, hunts, '2026-12-04');
    expect(t.rows.map((r) => [r.label, r.bars.map((b) => b.hunt.id)])).toEqual([
      ['Deer · Archery', [2, 3]],
      ['Turkey · Shotgun', [1]],
    ]);
    const [first] = t.rows[0]?.bars ?? [];
    expect(first?.left).toBe(0);
    expect(first?.width).toBeCloseTo(1 / 304); // one day
    expect(t.months.map((m) => m.label)).toEqual([
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
    ]);
    expect(t.months[1]?.at).toBeCloseTo(31 / 304);
    expect(t.today).toBeCloseTo(positionOf(t.window, '2026-12-04'));
    expect(t.undated).toBe(1);
    expect(buildTimeline(2024, [], '2026-12-04').today).toBeNull();
  });
});

describe('area harvest', () => {
  const stats = [
    harvestStat({ seasonStartYear: 2024, hunterNumber: 100, harvestedTotal: 10 }),
    harvestStat({ seasonStartYear: 2025, hunterNumber: 50, harvestedTotal: 10, startDate: null, endDate: null }),
    harvestStat({ seasonStartYear: 2025, weaponType: 'Firearms', hunterNumber: 50, harvestedTotal: 20 }),
    harvestStat({ seasonStartYear: 2023, animal: 'Bear', harvestedMale: null, harvestedFemale: null }),
  ];

  it('lists the animals with figures, deer first', () => {
    expect(areaAnimals(stats)).toEqual(['Deer', 'Bear']);
    expect(areaAnimals([])).toEqual([]);
  });

  it('pools each season, with no totals where DNR reported nothing', () => {
    expect(
      areaTrend(stats, 'Deer', [2025, 2023, 2024]).map((p) => [p.season, p.totals?.hunters, p.totals?.success]),
    ).toEqual([
      [2023, undefined, undefined],
      [2024, 100, 0.1],
      [2025, 100, 0.3],
    ]);
  });

  it("gives the latest season's rows, dated first", () => {
    const latest = latestRows(stats, 'Deer');
    expect(latest?.season).toBe(2025);
    expect(latest?.rows.map((r) => r.weaponType)).toEqual(['Firearms', 'Archery']);
    expect(latestRows(stats, 'Bear')?.season).toBe(2023);
    expect(latestRows([], 'Deer')).toBeNull();
  });
});
