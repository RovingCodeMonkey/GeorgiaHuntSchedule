import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import {
  bookedDays,
  bookedOn,
  dayCount,
  dayPickName,
  freeBars,
  freeByMonth,
  freeListSearch,
  freeSetLabel,
  huntsLabel,
  openFreeDays,
  pickDay,
  pickable,
  savedAnnouncement,
  shownRun,
  weekendRuns,
  wholeHuntCosts,
  wholeHuntText,
} from '../../src/calendar/free';
import { weekOf } from '../../src/calendar/window';
import { FREE_DAYS_KEY } from '../../src/marks/useFreeDays';
import { dropPersonalQueries } from '../../src/marks/useMarks';
import { searchSchema } from '../../src/search/schema';
import { huntMark } from '../msw/auth';

// The owner's example: free Dec 24 – Jan 3 (eleven days), seen on Dec 20, 2026.
const TODAY = '2026-12-20';
const set = { from: '2026-12-24', to: '2027-01-03' };
const holiday = [set];

describe('picking free days', () => {
  it('waits for the last day after the first, then adds every day between, in either order', () => {
    const first = pickDay(null, '2026-12-24', []);
    expect(first).toEqual({ first: '2026-12-24', change: null });
    expect(pickDay('2026-12-24', '2027-01-03', [])).toEqual({
      first: null,
      change: { add: [{ from: '2026-12-24', to: '2027-01-03' }] },
    });
    expect(pickDay('2027-01-03', '2026-12-24', [])).toEqual({
      first: null,
      change: { add: [{ from: '2026-12-24', to: '2027-01-03' }] },
    });
  });

  it('adds one day when the same day is picked twice', () => {
    expect(pickDay('2026-12-26', '2026-12-26', [])).toEqual({
      first: null,
      change: { add: [{ from: '2026-12-26', to: '2026-12-26' }] },
    });
  });

  it('takes a free day off with one tap', () => {
    expect(pickDay(null, '2026-12-28', holiday)).toEqual({
      first: null,
      change: { remove: [{ from: '2026-12-28', to: '2026-12-28' }] },
    });
  });

  it('lets only days from today inside the hunt year be picked', () => {
    expect(pickable('2026-12-19', 2026, TODAY)).toBe(false);
    expect(pickable(TODAY, 2026, TODAY)).toBe(true);
    expect(pickable('2027-06-30', 2026, TODAY)).toBe(true);
    expect(pickable('2027-07-01', 2026, TODAY)).toBe(false);
  });

  it('marks every weekend day shown from today on, and Clear takes the days shown', () => {
    const weeks = [weekOf('2026-12-14'), weekOf('2026-12-21')];
    expect(weekendRuns(weeks, 2026, TODAY)).toEqual([
      { from: '2026-12-20', to: '2026-12-20' },
      { from: '2026-12-26', to: '2026-12-27' },
    ]);
    expect(shownRun(weeks)).toEqual({ from: '2026-12-14', to: '2026-12-27' });
    expect(shownRun([])).toBeNull();
  });
});

describe('free days less booked days', () => {
  const going = huntMark({
    hunt_id: 1,
    status: 'going',
    season_start_year: 2026,
    start_date: '2026-12-26',
    end_date: '2026-12-31',
    days: [{ from: '2026-12-28', to: '2026-12-28' }],
  });
  const interested = huntMark({ hunt_id: 2, status: 'interested', season_start_year: 2026 });

  it("takes a Going hunt's days off the sets, and gives them back once it is dropped", () => {
    const booked = bookedDays([going, interested], 2026);
    expect(booked).toEqual([{ from: '2026-12-28', to: '2026-12-28' }]);
    const open = openFreeDays(holiday, booked, 2026, TODAY);
    expect(open).toEqual([
      { from: '2026-12-24', to: '2026-12-27' },
      { from: '2026-12-29', to: '2027-01-03' },
    ]);
    expect(dayCount(open)).toBe(10);
    expect(openFreeDays(holiday, bookedDays([interested], 2026), 2026, TODAY)).toEqual(holiday);
  });

  it('starts a set that has begun today, and ends every set with the hunt year', () => {
    expect(openFreeDays(holiday, [], 2026, '2026-12-30')).toEqual([{ from: '2026-12-30', to: '2027-01-03' }]);
    expect(openFreeDays([{ from: '2027-06-28', to: '2027-07-04' }], [], 2026, TODAY)).toEqual([
      { from: '2027-06-28', to: '2027-06-30' },
    ]);
    expect(openFreeDays(holiday, [], 2025, TODAY)).toEqual([]);
  });

  it('counts free days per month for the rail', () => {
    const counts = freeByMonth(holiday, ['2026-11-01', '2026-12-01', '2027-01-01']);
    expect([...counts]).toEqual([
      ['2026-11', 0],
      ['2026-12', 8],
      ['2027-01', 3],
    ]);
  });

  it('cuts each set to the week, rounding only the ends inside it', () => {
    expect(freeBars(holiday, weekOf('2026-12-28'))).toEqual([
      { range: set, from: '2026-12-28', to: '2027-01-03', opens: false, closes: true },
    ]);
    expect(freeBars(holiday, weekOf('2026-12-21'))).toEqual([
      { range: set, from: '2026-12-24', to: '2026-12-27', opens: true, closes: false },
    ]);
    expect(freeBars(holiday, weekOf('2027-01-04'))).toEqual([]);
  });

  it('names the booked days and the Going hunts on them', () => {
    expect(bookedOn([going], 2026, '2026-12-28')).toEqual([going.location_name]);
    expect(bookedOn([going], 2026, '2026-12-27')).toEqual([]);
    expect(dayPickName('2026-12-28', { free: false, booked: [going.location_name], first: false })).toBe(
      `Mon 28 Dec: booked, ${going.location_name}`,
    );
    expect(dayPickName('2026-12-24', { free: true, booked: [], first: false })).toBe('Thu 24 Dec: free');
    expect(dayPickName('2026-12-24', { free: false, booked: [], first: true })).toBe(
      'Thu 24 Dec: first free day, pick your last',
    );
    expect(dayPickName('2026-12-22', { free: false, booked: [], first: false })).toBe('Tue 22 Dec: not marked');
  });
});

describe('whole-hunt Going marks', () => {
  it('flags a whole hunt longer than a week that takes free days, and leaves short or picked ones', () => {
    const long = huntMark({
      hunt_id: 1,
      status: 'going',
      season_start_year: 2026,
      start_date: '2026-10-17',
      end_date: '2027-01-01',
      days: null,
    });
    const short = huntMark({
      hunt_id: 2,
      status: 'going',
      season_start_year: 2026,
      start_date: '2026-12-24',
      end_date: '2026-12-26',
      days: null,
    });
    const picked = huntMark({ ...long, hunt_id: 3, days: [{ from: '2026-12-24', to: '2026-12-24' }] });
    const costs = wholeHuntCosts([long, short, picked], holiday, 2026, TODAY);
    expect(costs.map((c) => [c.mark.hunt_id, c.days])).toEqual([[1, 9]]);
    expect(wholeHuntText(long)).toMatch(/^You’re Going on the whole hunt: .+, Oct 17 – Jan 1\.$/);
  });
});

describe("a set's labels and List", () => {
  it('labels the set, its count and what is announced after the second tap', () => {
    expect(freeSetLabel(set)).toBe('Dec 24 – Jan 3 · 11 days');
    expect(huntsLabel(undefined)).toBeNull();
    expect(huntsLabel(0)).toBe('No hunts');
    expect(huntsLabel(129)).toBe('129 hunts');
    expect(savedAnnouncement(set, 129)).toBe('Free December 24 to January 3, 129 hunts');
    expect(savedAnnouncement({ from: '2026-12-26', to: '2026-12-26' }, undefined)).toBe('Free December 26');
  });

  it("opens the List on the set's dates with the search's filters and none of the calendar's keys", () => {
    const search = searchSchema.parse({
      view: 'calendar',
      cal: 'availability',
      period: 'month',
      on: '2026-12-24',
      animal: ['Deer'],
      weapon: ['Archery'],
      page: 2,
    });
    expect(freeListSearch(search, set, TODAY)).toEqual({
      view: 'list',
      when: 'dates',
      start_date: '2026-12-24',
      end_date: '2027-01-03',
      animal: ['Deer'],
      weapon: ['Archery'],
    });
    expect(freeListSearch(search, set, '2026-12-30')).toMatchObject({ start_date: '2026-12-30' });
  });
});

describe('signing out', () => {
  it("drops the user's free days with the other personal data", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(FREE_DAYS_KEY, holiday);
    dropPersonalQueries(queryClient);
    expect(queryClient.getQueryData(FREE_DAYS_KEY)).toBeUndefined();
  });
});
