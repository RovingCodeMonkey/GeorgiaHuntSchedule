import { describe, expect, it } from 'vitest';
import { quotaDeadlineFor } from '../../src/config/profile.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import {
  collapseDays,
  compareChoices,
  expandRanges,
  parseAllowedWeekdays,
  planSeason,
  weekdayOf,
  type PlanHuntEntry,
  type PlanPriority,
} from '../../src/domain/season-plan.js';
import type { LandRut } from '../../src/domain/rut.js';
import type { StoredHunt } from '../../src/domain/stores.js';

let nextId = 1;

function makeHunt(overrides: Partial<StoredHunt> = {}): StoredHunt {
  const id = overrides.id ?? nextId++;
  return {
    id,
    importId: 1,
    seasonStartYear: 2026,
    publicLandId: id,
    location_type: 'WMA',
    location_name: `Area ${String(id)} WMA`,
    counties: ['Example'],
    animal: 'Deer',
    weapon_type: 'Firearms',
    start_date: '2026-10-24',
    end_date: '2026-12-06',
    specifications: [],
    specificationTags: [],
    bag_limit_notes: '',
    source_page: 42,
    source_text: `Hunt ${String(id)}`,
    distanceMiles: null,
    origin: 'import',
    version: 1,
    editedAt: null,
    editedBy: null,
    revertible: false,
    hasPendingImport: false,
    harvest: null,
    ...overrides,
  };
}

function entry(overrides: Partial<StoredHunt> = {}, rut: LandRut | null = null): PlanHuntEntry {
  return { hunt: makeHunt(overrides), rut };
}

function rutPeak(peakStart: string, county = 'Example', lowSample = false): LandRut {
  return { parts: [{ peak_start: peakStart, counties: [county], low_sample: lowSample }] };
}

function history(avgSuccess: number, avgSeasons = 3) {
  return {
    lastSeason: 2025,
    lastStatId: null,
    lastHunters: 100,
    lastHarvest: Math.round(avgSuccess * 100),
    lastSuccess: avgSuccess,
    avgSuccess,
    avgSeasons,
    avgFirstSeason: 2023,
    typicalSuccess: 0.15,
    buckLastSeason: null,
    buckLastHunters: null,
    buckLastHarvest: null,
    buckAvgSuccess: null,
    buckAvgSeasons: null,
    buckTypicalSuccess: null,
  };
}

describe('quotaDeadlineFor', () => {
  it('resolves Deer deadline in seasonStartYear and marks past deadlines closed', () => {
    const open = quotaDeadlineFor(georgiaProfile, 'Deer', 2026, '2026-08-31');
    expect(open).toMatchObject({
      animal: 'Deer',
      open: '2026-06-01',
      close: '2026-09-01',
      closed: false,
      closedMessage: null,
    });
    const closed = quotaDeadlineFor(georgiaProfile, 'deer', 2026, '2026-09-02');
    expect(closed).toMatchObject({
      closed: true,
      closedMessage: 'Applications closed September 1',
    });
  });

  it('places Turkey deadline in the season second calendar year', () => {
    const turkey = quotaDeadlineFor(georgiaProfile, 'Turkey', 2026, '2026-12-22');
    expect(turkey).toMatchObject({
      animal: 'Turkey',
      open: '2026-06-01',
      close: '2027-02-15',
      closed: false,
    });
    const closed = quotaDeadlineFor(georgiaProfile, 'Turkey', 2026, '2027-02-16');
    expect(closed).toMatchObject({
      closed: true,
      closedMessage: 'Applications closed February 15',
    });
  });
});

describe('parseAllowedWeekdays', () => {
  it('parses Days: spec into a Weekday set and returns null when absent', () => {
    const parsed = parseAllowedWeekdays(['Bonus', 'Days: Wed, Sat']);
    expect(parsed ? [...parsed].sort() : null).toEqual(['Sat', 'Wed']);
    expect(parseAllowedWeekdays(['Bonus', 'Quota: 30'])).toBeNull();
  });
});

describe('planSeason', () => {
  it('prefers peak rut and Bonus as yes/no before peak-day count (Bonus open Saturday beats ordinary Sat+Sun)', () => {
    const ordinary = entry(
      {
        id: 1,
        location_name: 'Ordinary WMA',
        start_date: '2026-11-07',
        end_date: '2026-11-08',
        harvest: history(0.4),
      },
      rutPeak('11-07', 'Paulding'),
    );
    const bonusSatOnly = entry(
      {
        id: 2,
        location_name: 'Bonus Sat WMA',
        start_date: '2026-11-07',
        end_date: '2026-11-07',
        specificationTags: ['Bonus'],
        specifications: ['Bonus'],
        harvest: history(0.1),
      },
      rutPeak('11-07', 'Laurens'),
    );

    const plan = planSeason({
      season: 2026,
      state: 'georgia',
      animals: ['Deer'],
      days: { ranges: [{ from: '2026-11-07', to: '2026-11-08' }] },
      entries: [ordinary, bonusSatOnly],
    });

    expect(plan.trips).toHaveLength(1);
    expect(plan.trips[0]?.location_name).toBe('Bonus Sat WMA');
    expect(plan.trips[0]?.alternatives.map((a) => a.location_name)).toEqual(['Ordinary WMA']);
    expect(plan.trips[0]?.reason).toContain('estimated peak rut');
    expect(plan.trips[0]?.reason).not.toMatch(/\bodds\b/i);
  });

  it('matches brute-force optimal choice across small weekend seasons', () => {
    const weekends = [
      { from: '2026-10-24', to: '2026-10-25' },
      { from: '2026-10-31', to: '2026-11-01' },
      { from: '2026-11-07', to: '2026-11-08' },
    ];
    const entries = [
      entry(
        { id: 10, location_name: 'A WMA', start_date: '2026-10-24', end_date: '2026-11-08', harvest: history(0.2) },
        rutPeak('10-24', 'A'),
      ),
      entry(
        {
          id: 11,
          location_name: 'B WMA',
          start_date: '2026-10-31',
          end_date: '2026-10-31',
          specificationTags: ['Bonus'],
          specifications: ['Bonus'],
          harvest: history(0.15),
        },
        rutPeak('10-31', 'B'),
      ),
      entry(
        {
          id: 12,
          location_name: 'C WMA',
          start_date: '2026-10-31',
          end_date: '2026-11-01',
          specificationTags: ['Bonus'],
          specifications: ['Bonus'],
          harvest: history(0.12),
        },
        rutPeak('10-31', 'C'),
      ),
      entry(
        { id: 13, location_name: 'D WMA', start_date: '2026-11-07', end_date: '2026-11-08', harvest: history(0.3) },
        rutPeak('11-01', 'D'),
      ),
    ];

    const priorities: PlanPriority[] = ['peak_rut', 'bonus', 'success', 'distance'];
    const plan = planSeason({
      season: 2026,
      state: 'georgia',
      animals: ['Deer'],
      days: { ranges: weekends },
      priorities,
      entries,
    });

    // Weekend 1: A (peak). Weekend 2: C beats B (both peak+bonus, C has 2 peak days vs 1). Weekend 3: D (peak, unused beats A).
    expect(plan.trips.map((t) => t.hunt_id)).toEqual([10, 12, 13]);

    // Brute-force check over every combination of hunts open on each weekend:
    // maximize (peak-rut weekends, bonus weekends, distinct hunts, total peak-rut days, summed avgSuccess).
    const openByWeekend = weekends.map((w) => {
      const days = expandRanges([w]);
      return entries.filter((e) => days.some((d) => (e.hunt.start_date ?? '') <= d && d <= (e.hunt.end_date ?? '')));
    });
    let bestScore: readonly number[] = [-1, -1, -1, -1, -1];
    let bestCombo: number[] = [];
    for (const w0 of openByWeekend[0] ?? []) {
      for (const w1 of openByWeekend[1] ?? []) {
        for (const w2 of openByWeekend[2] ?? []) {
          const combo = [w0, w1, w2];
          let peakWeekends = 0;
          let bonusWeekends = 0;
          let peakDays = 0;
          let successSum = 0;
          combo.forEach((e, idx) => {
            const w = weekends[idx];
            if (!w) return;
            const days = expandRanges([w]).filter(
              (d) => (e.hunt.start_date ?? '') <= d && d <= (e.hunt.end_date ?? ''),
            );
            const pDays = days.filter((d) =>
              e.rut?.parts.some((p) => {
                const start = `2026-${p.peak_start}`;
                const end = expandRanges([{ from: start, to: '2026-12-31' }])[13] ?? start;
                return start <= d && d <= end;
              }),
            ).length;
            if (pDays > 0) peakWeekends += 1;
            if (e.hunt.specificationTags.includes('Bonus')) bonusWeekends += 1;
            peakDays += pDays;
            successSum += e.hunt.harvest?.avgSuccess ?? 0;
          });
          const distinct = new Set(combo.map((e) => e.hunt.id)).size;
          const score = [peakWeekends, bonusWeekends, distinct, peakDays, successSum];
          const better = score.some((v, i) => v !== (bestScore[i] ?? 0) && v > (bestScore[i] ?? 0));
          const worse = score.some((v, i) => v !== (bestScore[i] ?? 0) && v < (bestScore[i] ?? 0));
          if (
            better &&
            (!worse ||
              score.findIndex((v, i) => v !== bestScore[i]) === score.findIndex((v, i) => v > (bestScore[i] ?? 0)))
          ) {
            bestScore = score;
            bestCombo = combo.map((e) => e.hunt.id);
          }
        }
      }
    }
    expect(plan.trips.map((t) => t.hunt_id)).toEqual(bestCombo);
    expect(compareChoices).toBeTypeOf('function');
    expect(plan.totals.bonus_hunts).toBe(1);
    expect(plan.totals.peak_rut_days).toBe(6);
  });

  it('handles Sunday-only days, dates to avoid, and max_trips picking the best trips', () => {
    const entries = [
      entry(
        {
          id: 20,
          location_name: 'Early Ordinary',
          start_date: '2026-10-04',
          end_date: '2026-10-04',
          harvest: history(0.1),
        },
        null,
      ),
      entry(
        {
          id: 21,
          location_name: 'Avoided Date WMA',
          start_date: '2026-10-11',
          end_date: '2026-10-11',
          specificationTags: ['Bonus'],
          specifications: ['Bonus'],
          harvest: history(0.9),
        },
        rutPeak('10-11'),
      ),
      entry(
        {
          id: 22,
          location_name: 'Peak Bonus WMA',
          start_date: '2026-10-18',
          end_date: '2026-10-18',
          specificationTags: ['Bonus'],
          specifications: ['Bonus'],
          harvest: history(0.2),
        },
        rutPeak('10-18'),
      ),
      entry(
        {
          id: 23,
          location_name: 'Peak High Success',
          start_date: '2026-10-25',
          end_date: '2026-10-25',
          specificationTags: ['Bonus'],
          specifications: ['Bonus'],
          harvest: history(0.4),
        },
        rutPeak('10-25'),
      ),
    ];

    const plan = planSeason({
      season: 2026,
      state: 'georgia',
      animals: ['Deer'],
      days: {
        weekdays: ['Sun'],
        ranges: [{ from: '2026-10-01', to: '2026-10-31' }],
        avoid: [{ from: '2026-10-11', to: '2026-10-11' }],
      },
      maxTrips: 2,
      entries,
    });

    expect(plan.days_source).toBe('named');
    expect(plan.trips.map((t) => t.location_name)).toEqual(['Peak Bonus WMA', 'Peak High Success']);
    expect(plan.trips.every((t) => t.days.every((r) => weekdayOf(r.from) === 'Sun'))).toBe(true);
  });

  it('splits long runs across new year, respects max_trip_days, and leaves a single leftover day open', () => {
    const entries = [
      entry(
        {
          id: 30,
          location_name: 'First Half WMA',
          start_date: '2026-12-26',
          end_date: '2026-12-30',
          harvest: history(0.3),
        },
        rutPeak('12-25', 'Seminole'),
      ),
      entry(
        {
          id: 31,
          location_name: 'Second Half WMA',
          start_date: '2026-12-31',
          end_date: '2027-01-03',
          harvest: history(0.25),
        },
        rutPeak('12-25', 'Decatur'),
      ),
    ];

    const plan = planSeason({
      season: 2026,
      state: 'georgia',
      animals: ['Deer'],
      days: { ranges: [{ from: '2026-12-25', to: '2027-01-03' }] },
      maxTripDays: 5,
      entries,
    });

    expect(plan.trips.map((t) => [t.location_name, t.days])).toEqual([
      ['First Half WMA', [{ from: '2026-12-26', to: '2026-12-30' }]],
      ['Second Half WMA', [{ from: '2026-12-31', to: '2027-01-03' }]],
    ]);
    // Dec 25 is a single leftover day before Dec 26–30, so it stays open.
    expect(plan.open_days).toEqual([{ from: '2026-12-25', to: '2026-12-25', reason: 'Single day left over' }]);
  });

  it('merges adjacent trips at the same hunt and respects Days: weekday limits', () => {
    const entries = [
      entry(
        {
          id: 40,
          location_name: 'Midweek WMA',
          start_date: '2026-11-01',
          end_date: '2026-11-15',
          specifications: ['Days: Wed, Sat'],
        },
        null,
      ),
    ];

    const plan = planSeason({
      season: 2026,
      state: 'georgia',
      animals: ['Deer'],
      days: {
        ranges: [
          { from: '2026-11-04', to: '2026-11-04' }, // Wed
          { from: '2026-11-07', to: '2026-11-08' }, // Sat-Sun -> only Sat covered
        ],
      },
      entries,
    });

    expect(plan.trips).toHaveLength(2);
    expect(plan.trips[0]?.days).toEqual([{ from: '2026-11-04', to: '2026-11-04' }]);
    expect(plan.trips[1]?.days).toEqual([{ from: '2026-11-07', to: '2026-11-07' }]);

    // Adjacent same-hunt trips merge into one.
    const adjacent = planSeason({
      season: 2026,
      state: 'georgia',
      animals: ['Deer'],
      days: { ranges: [{ from: '2026-11-01', to: '2026-11-10' }] },
      maxTripDays: 4,
      entries: [entry({ id: 41, location_name: 'Same Place WMA', start_date: '2026-11-01', end_date: '2026-11-10' })],
    });
    expect(adjacent.trips).toHaveLength(1);
    expect(adjacent.trips[0]?.days).toEqual([{ from: '2026-11-01', to: '2026-11-10' }]);
  });

  it('recognizes peak rut when any county part of a multi-week area is at peak and skips undated hunts', () => {
    const multiCounty = entry(
      {
        id: 50,
        location_name: 'Two Weeks WMA',
        counties: ['Early', 'Late'],
        start_date: '2026-11-07',
        end_date: '2026-11-08',
      },
      {
        parts: [
          { peak_start: '10-20', counties: ['Early'], low_sample: false },
          { peak_start: '11-05', counties: ['Late'], low_sample: true },
        ],
      },
    );
    const undated = entry({
      id: 51,
      location_name: 'Undated WMA',
      start_date: null,
      end_date: null,
      specificationTags: ['Bonus'],
      specifications: ['Bonus'],
    });

    const plan = planSeason({
      season: 2026,
      state: 'georgia',
      animals: ['Deer'],
      days: { ranges: [{ from: '2026-11-07', to: '2026-11-08' }] },
      entries: [multiCounty, undated],
    });

    expect(plan.trips).toHaveLength(1);
    expect(plan.trips[0]?.location_name).toBe('Two Weeks WMA');
    expect(plan.trips[0]?.peak_rut_days).toBe(2);
    expect(plan.trips[0]?.rut_counties).toEqual(['Late']);
    expect(plan.trips[0]?.rut_low_sample).toBe(true);
    expect(plan.trips[0]?.reason).toContain('less certain');
  });

  it('hides quota hunts when the deadline has passed and reports the closed message', () => {
    const quotaHunt = entry({
      id: 60,
      location_name: 'Draw WMA',
      specificationTags: ['Quota', 'Bonus'],
      specifications: ['Quota: 50', 'Bonus'],
      start_date: '2026-11-07',
      end_date: '2026-11-08',
    });
    const closed = quotaDeadlineFor(georgiaProfile, 'Deer', 2026, '2026-09-15');
    const plan = planSeason({
      season: 2026,
      state: 'georgia',
      animals: ['Deer'],
      days: { ranges: [{ from: '2026-11-07', to: '2026-11-08' }] },
      entries: [quotaHunt],
      quotaDeadlines: closed
        ? [
            {
              animal: closed.animal,
              open: closed.open,
              close: closed.close,
              source_url: closed.sourceUrl,
              closed: closed.closed,
              closed_message: closed.closedMessage,
            },
          ]
        : [],
    });

    expect(plan.trips).toHaveLength(0);
    expect(plan.quota.closed).toBe(true);
    expect(plan.quota.closed_message).toBe('Applications closed September 1');
    expect(plan.quota.hunts).toEqual([]);
  });

  it('expands and collapses ranges cleanly', () => {
    const days = expandRanges([
      { from: '2026-12-30', to: '2027-01-01' },
      { from: '2027-01-02', to: '2027-01-02' },
    ]);
    expect(days).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(collapseDays(days)).toEqual([{ from: '2026-12-30', to: '2027-01-02' }]);
  });
});
