import { describe, expect, it } from 'vitest';
import {
  huntWeekdays,
  onWeekdays,
  openOnDays,
  peakRut,
  planSeason,
  quotaHunts,
  rutOnDays,
  type PlacedPlanHunt,
  type PlanRequest,
  type SeasonPlan,
} from '../../src/domain/season-plan.js';

let nextId = 1;
/** A hunt from `from` to `to`; an id and a place of its own unless given. */
function hunt(from: string, to: string, rest: Partial<PlacedPlanHunt> = {}): PlacedPlanHunt {
  const id = rest.id ?? nextId++;
  return {
    id,
    place: `land:${String(id)}`,
    publicLandId: id,
    locationName: `Area ${String(id)}`,
    animal: 'Deer',
    weaponType: 'Firearms',
    startDate: from,
    endDate: to,
    weekdays: null,
    tags: [],
    sourcePage: 1,
    rut: null,
    peak: [],
    success: null,
    miles: null,
    ...rest,
  };
}
const days = (from: string, to = from) => ({ from, to });
const plan = (hunts: PlacedPlanHunt[], runs: PlanRequest['runs'], rest: Partial<PlanRequest> = {}): SeasonPlan =>
  planSeason(hunts, { runs, maxTripDays: 7, priorities: [], maxTrips: null, bookedHunts: new Set(), ...rest });
/** Each trip as "id: from..to", its hunts joined by +. */
const short = (p: SeasonPlan): string[] =>
  p.trips.map((t) =>
    t.hunts.map((h) => `${String(h.hunt.id)}: ${h.days.map((d) => `${d.from}..${d.to}`).join(',')}`).join(' + '),
  );

const WEEKEND = days('2026-11-07', '2026-11-08');

describe('choosing a hunt for a weekend', () => {
  it('takes a Bonus hunt open one day in peak rut over an ordinary one open both', () => {
    const peak = [WEEKEND];
    const ordinary = hunt('2026-11-07', '2026-11-08', { id: 1, peak, success: 0.9 });
    const bonus = hunt('2026-11-07', '2026-11-07', { id: 2, peak, tags: ['Bonus'] });
    const p = plan([ordinary, bonus], [WEEKEND]);
    expect(short(p)).toEqual(['2: 2026-11-07..2026-11-07']);
    expect(p.trips[0]?.hunts[0]?.alternatives.map((a) => a.hunt.id)).toEqual([1]);
    expect(p.openDays).toEqual([{ ...days('2026-11-08'), reason: 'one_place' }]);
  });

  it('follows the hunter’s order of priorities', () => {
    const rut = hunt('2026-11-07', '2026-11-08', { id: 1, peak: [WEEKEND], miles: 90, success: 0.1 });
    const bonus = hunt('2026-11-07', '2026-11-08', { id: 2, tags: ['Bonus'], miles: 60, success: 0.2 });
    const near = hunt('2026-11-07', '2026-11-08', { id: 3, miles: 5, success: 0.3 });
    const good = hunt('2026-11-07', '2026-11-08', { id: 4, miles: 200, success: 0.4 });
    const first = (priorities: PlanRequest['priorities']) =>
      plan([good, near, bonus, rut], [WEEKEND], { priorities }).trips[0]?.hunts[0]?.hunt.id;
    expect(first([])).toBe(1);
    expect(first(['bonus'])).toBe(2);
    expect(first(['distance'])).toBe(3);
    expect(first(['success', 'peak_rut'])).toBe(4);
  });

  it('splits level hunts by new, then peak days, success, miles, days and id', () => {
    const at = (rest: Partial<PlacedPlanHunt>, to = '2026-11-08') => hunt('2026-11-07', to, rest);
    const first = (hunts: PlacedPlanHunt[], booked: number[] = []) =>
      plan(hunts, [WEEKEND], { bookedHunts: new Set(booked) }).trips[0]?.hunts[0]?.hunt.id;
    const oneDay = [days('2026-11-07')];
    expect(first([at({ id: 1, peak: [WEEKEND] }), at({ id: 2, peak: oneDay })], [1])).toBe(2);
    expect(first([at({ id: 1, peak: oneDay, success: 0.9 }), at({ id: 2, peak: [WEEKEND] })])).toBe(2);
    expect(first([at({ id: 1, miles: 1 }), at({ id: 2, success: 0, miles: 9 })])).toBe(2);
    expect(first([at({ id: 1 }), at({ id: 2, miles: 9 })])).toBe(2);
    expect(first([at({ id: 1 }, '2026-11-07'), at({ id: 2 })])).toBe(2);
    expect(first([at({ id: 2 }), at({ id: 1 })])).toBe(1);
  });

  it('sends the second weekend somewhere new when it can', () => {
    const a = hunt('2026-11-01', '2026-11-30', { id: 1, success: 0.9 });
    const b = hunt('2026-11-01', '2026-11-30', { id: 2, success: 0.1 });
    const weekends = [WEEKEND, days('2026-11-14', '2026-11-15'), days('2026-11-21', '2026-11-22')];
    expect(short(plan([a, b], weekends)).map((t) => t.slice(0, 1))).toEqual(['1', '2', '1']);
  });

  it('plans a single day that was asked for', () => {
    expect(short(plan([hunt('2026-11-01', '2026-11-30', { id: 1 })], [days('2026-11-08')]))).toEqual([
      '1: 2026-11-08..2026-11-08',
    ]);
  });

  it('covers only the weekdays a hunt is open', () => {
    const wedSat = hunt('2026-11-01', '2026-11-30', { id: 1, weekdays: ['Wed', 'Sat'] });
    const p = plan([wedSat], [WEEKEND, days('2026-11-15')]);
    expect(short(p)).toEqual(['1: 2026-11-07..2026-11-07']);
    expect(p.openDays.map((d) => [d.from, d.reason])).toEqual([
      ['2026-11-08', 'no_hunt'],
      ['2026-11-15', 'no_hunt'],
    ]);
  });
});

describe('longer runs', () => {
  it('gives the best hunt its days and plans the rest again, across the new year', () => {
    const peak = hunt('2026-12-24', '2026-12-27', { id: 1, peak: [days('2026-12-20', '2026-12-26')] });
    const long = hunt('2026-12-01', '2027-01-31', { id: 2 });
    const p = plan([long, peak], [days('2026-12-22', '2027-01-02')]);
    expect(short(p)).toEqual(['2: 2026-12-22..2026-12-23', '1: 2026-12-24..2026-12-27', '2: 2026-12-28..2027-01-02']);
    expect(p.openDays).toEqual([]);
  });

  it('stays at one place for the longest stay at most, on its best days', () => {
    const only = hunt('2026-11-01', '2026-11-30', { id: 1, peak: [days('2026-11-10', '2026-11-12')] });
    const p = plan([only], [days('2026-11-02', '2026-11-20')], { maxTripDays: 5 });
    expect(short(p)).toEqual(['1: 2026-11-08..2026-11-12']);
    expect(p.openDays).toEqual([
      { ...days('2026-11-02', '2026-11-07'), reason: 'stay_limit' },
      { ...days('2026-11-13', '2026-11-20'), reason: 'stay_limit' },
    ]);
  });

  it('leaves a single day over open', () => {
    const a = hunt('2026-11-02', '2026-11-05', { id: 1, tags: ['Bonus'] });
    const b = hunt('2026-11-01', '2026-11-30', { id: 2 });
    const p = plan([a, b], [days('2026-11-02', '2026-11-06')]);
    expect(short(p)).toEqual(['1: 2026-11-02..2026-11-05']);
    expect(p.openDays).toEqual([{ ...days('2026-11-06'), reason: 'single_day' }]);
  });

  it('hunts a single day over when it is at the same place', () => {
    const archery = hunt('2026-11-02', '2026-11-05', { id: 1, place: 'land:9' });
    const firearms = hunt('2026-11-06', '2026-11-30', { id: 2, place: 'land:9' });
    const p = plan([archery, firearms], [days('2026-11-02', '2026-11-06')]);
    expect(short(p)).toEqual(['1: 2026-11-02..2026-11-05 + 2: 2026-11-06..2026-11-06']);
    expect(p.openDays).toEqual([]);
  });

  it('plans the rest elsewhere when the longest stay cuts a short run', () => {
    const first = hunt('2026-11-02', '2026-11-07', { id: 1, place: 'land:9', tags: ['Bonus'] });
    const next = hunt('2026-11-08', '2026-11-30', { id: 2, place: 'land:9', tags: ['Bonus'] });
    const elsewhere = hunt('2026-11-08', '2026-11-30', { id: 3 });
    const p = plan([first, next, elsewhere], [days('2026-11-02', '2026-11-10')]);
    expect(short(p)).toEqual(['1: 2026-11-02..2026-11-07 + 2: 2026-11-08..2026-11-08', '3: 2026-11-09..2026-11-10']);
  });

  it('moves every day for a hunter who asks for one-day stays', () => {
    const hunts = [1, 2, 3].map((id) => hunt('2026-11-01', '2026-11-30', { id }));
    expect(short(plan(hunts, [days('2026-11-02', '2026-11-04')], { maxTripDays: 1 }))).toEqual([
      '1: 2026-11-02..2026-11-02',
      '2: 2026-11-03..2026-11-03',
      '3: 2026-11-04..2026-11-04',
    ]);
  });

  it('joins two stays in a row at the same place, a hunt after another included', () => {
    const archery = hunt('2026-11-02', '2026-11-04', { id: 1, place: 'land:9', tags: ['Bonus'] });
    const firearms = hunt('2026-11-05', '2026-11-30', { id: 2, place: 'land:9' });
    const p = plan([archery, firearms], [days('2026-11-02', '2026-11-20')]);
    expect(short(p)).toEqual(['1: 2026-11-02..2026-11-04 + 2: 2026-11-05..2026-11-08']);
    expect(p.trips[0]).toMatchObject(days('2026-11-02', '2026-11-08'));
    expect(p.openDays).toEqual([{ ...days('2026-11-09', '2026-11-20'), reason: 'stay_limit' }]);
  });

  it('takes the days in a row of a hunt open on certain weekdays', () => {
    const friSat = hunt('2026-11-01', '2026-11-30', { id: 1, weekdays: ['Fri', 'Sat'], tags: ['Bonus'] });
    const rest = hunt('2026-11-01', '2026-11-30', { id: 2 });
    expect(short(plan([friSat, rest], [days('2026-11-02', '2026-11-08')]))).toEqual([
      '2: 2026-11-02..2026-11-05',
      '1: 2026-11-06..2026-11-07',
    ]);
  });
});

it('keeps the best trips with a limit, not the earliest', () => {
  const plain = hunt('2026-11-07', '2026-11-08', { id: 1 });
  const bonus = hunt('2026-11-14', '2026-11-15', { id: 2, tags: ['Bonus'] });
  const rut = hunt('2026-11-21', '2026-11-22', { id: 3, peak: [days('2026-11-21')] });
  const runs = [WEEKEND, days('2026-11-14', '2026-11-15'), days('2026-11-21', '2026-11-22')];
  const p = plan([plain, bonus, rut], runs, { maxTrips: 2 });
  expect(p.trips.map((t) => t.hunts[0]?.hunt.id)).toEqual([2, 3]);
  expect(p.openDays).toEqual([{ ...WEEKEND, reason: 'max_trips' }]);
});

it('finds as many peak rut and Bonus weekends as trying every combination', () => {
  let state = 7;
  const random = (n: number): number => {
    state = (state * 48271) % 2147483647;
    return state % n;
  };
  const weekends = ['2026-11-07', '2026-11-14', '2026-11-21', '2026-11-28'].map((sat) => ({
    sat,
    sun: `${sat.slice(0, 8)}${String(Number(sat.slice(8)) + 1).padStart(2, '0')}`,
  }));
  for (let season = 0; season < 60; season += 1) {
    const hunts = Array.from({ length: 6 }, (_, id) => {
      const a = random(4);
      const b = Math.min(3, a + random(3));
      const from = random(2) ? weekends[a]?.sat : weekends[a]?.sun;
      const peakAt = weekends[random(4)];
      return hunt(from ?? '', weekends[b]?.sun ?? '', {
        id: id + 1,
        tags: random(3) === 0 ? ['Bonus'] : [],
        peak: peakAt ? [days(peakAt.sat, random(2) ? peakAt.sat : peakAt.sun)] : [],
      });
    });
    // Every way to spend the weekends, scored as the planner compares: peak rut weekends, then Bonus ones.
    const score = (h: PlacedPlanHunt | null, w: (typeof weekends)[number]): number => {
      const open = [w.sat, w.sun].filter((d) => h && h.startDate <= d && d <= h.endDate);
      const peak = open.some((d) => h?.peak.some((r) => r.from <= d && d <= r.to));
      return (peak ? 100 : 0) + (open.length > 0 && h?.tags.includes('Bonus') ? 1 : 0);
    };
    let best = 0;
    for (let mix = 0; mix < 7 ** 4; mix += 1) {
      const total = weekends.reduce((sum, w, i) => sum + score(hunts[Math.floor(mix / 7 ** i) % 7] ?? null, w), 0);
      best = Math.max(best, total);
    }
    const p = plan(
      hunts,
      weekends.map((w) => days(w.sat, w.sun)),
    );
    const planned = p.trips
      .flatMap((t) => t.hunts)
      .reduce((sum, h) => sum + (h.peakDays > 0 ? 100 : 0) + (h.hunt.tags.includes('Bonus') ? 1 : 0), 0);
    expect(planned, `season ${String(season)}`).toBe(best);
  }
});

describe('days and rut', () => {
  it('reads the weekdays of a hunt and finds them in runs of days', () => {
    expect(huntWeekdays(['Quota', 'Days: Wed, Sat'])).toEqual(['Wed', 'Sat']);
    expect(huntWeekdays(['Quota: 30'])).toBeNull();
    expect(onWeekdays([days('2026-11-01', '2026-11-08')], ['Sat', 'Sun'])).toEqual([days('2026-11-01'), WEEKEND]);
  });

  it('checks that a hunt is open on every day', () => {
    const wedSat = { startDate: '2026-11-01', endDate: '2026-11-30', weekdays: ['Wed', 'Sat'] as const };
    expect(openOnDays(wedSat, [days('2026-11-04'), days('2026-11-07')])).toBe(true);
    expect(openOnDays(wedSat, [WEEKEND])).toBe(false);
    expect(openOnDays({ ...wedSat, weekdays: null }, [days('2026-11-30', '2026-12-01')])).toBe(false);
  });

  it('counts peak rut in any county of an area and names the counties', () => {
    const rut = {
      parts: [
        { peak_start: '10-27', counties: ['Early'], low_sample: false },
        { peak_start: '11-10', counties: ['Late'], low_sample: true },
      ],
    };
    // Two weeks each, one after the other.
    expect(peakRut(rut, 2026)).toEqual([days('2026-10-27', '2026-11-23')]);
    expect(rutOnDays(rut, 2026, [days('2026-11-09', '2026-11-10')])).toMatchObject([
      { stage: 'peak', counties: ['Early'], days: [days('2026-11-09')] },
      { stage: 'chasing', counties: ['Late'], lowSample: true, days: [days('2026-11-09')] },
      { stage: 'post', counties: ['Early'], days: [days('2026-11-10')] },
      { stage: 'peak', counties: ['Late'], days: [days('2026-11-10')] },
    ]);
  });
});

it('ranks quota hunts with all of the days they cover', () => {
  const plain = hunt('2026-11-01', '2026-11-30', { id: 1 });
  const bonus = hunt('2026-11-14', '2026-11-14', { id: 2, tags: ['Bonus'] });
  const closed = hunt('2026-12-01', '2026-12-02', { id: 3 });
  const found = quotaHunts([plain, bonus, closed], {
    runs: [WEEKEND, days('2026-11-14', '2026-11-15')],
    priorities: [],
    bookedHunts: new Set(),
  });
  expect(found.map((h) => [h.hunt.id, h.dayCount])).toEqual([
    [2, 1],
    [1, 4],
  ]);
});
