import type { HuntMarkDto } from '@ga-hunts/api/rpc';
import { describe, expect, it } from 'vitest';
import { areaAt, boxAround, holds, metresPerPixel } from '../../src/trips/core/geo';
import { tripCalendar } from '../../src/trips/ics';
import {
  bookedByGoing,
  datesFrom,
  datesProblem,
  freeSets,
  goingHunts,
  NO_PICKS,
  pickedRanges,
  tripName,
  tripsForHunt,
} from '../../src/trips/core/newTrip';
import { sunLabel, sunTimes } from '../../src/trips/core/sun';
import { tripSummary } from '../msw/trips';

const mark = (id: number, over: Partial<HuntMarkDto> = {}): HuntMarkDto => ({
  hunt_id: id,
  status: 'going',
  days: null,
  updated_at: '2026-12-01T00:00:00Z',
  season_start_year: 2026,
  public_land_id: id,
  location_type: 'WMA',
  location_name: `Area ${String(id)}`,
  animal: 'Deer',
  icon: 'deer',
  weapon_type: 'Firearms',
  start_date: '2026-12-01',
  end_date: '2026-12-31',
  ...over,
});

describe('new trip', () => {
  it('offers Going hunts not yet over, soonest first', () => {
    const marks = [
      mark(1, { days: [{ from: '2026-12-29', to: '2026-12-29' }] }),
      mark(2, { days: [{ from: '2026-12-26', to: '2026-12-28' }] }),
      mark(3, { status: 'interested' }),
      mark(4, { start_date: '2026-11-01', end_date: '2026-11-30' }),
    ];
    expect(goingHunts(marks, '2026-12-22').map((c) => c.mark.hunt_id)).toEqual([2, 1]);
  });

  it('a hunt under way offers its days from today, and an undated one stays', () => {
    const marks = [mark(1), mark(2, { start_date: null, end_date: null })];
    expect(goingHunts(marks, '2026-12-22').map((c) => [c.mark.hunt_id, c.days])).toEqual([
      [1, [{ from: '2026-12-22', to: '2026-12-31' }]],
      [2, []],
    ]);
  });

  it('free days are the saved ones from today, less the days Going hunts book', () => {
    const booked = bookedByGoing([mark(1, { days: [{ from: '2026-12-26', to: '2026-12-29' }] })]);
    const saved = [
      { from: '2026-12-20', to: '2026-12-25' },
      { from: '2026-12-28', to: '2027-01-03' },
    ];
    expect(freeSets(saved, booked, '2026-12-22')).toEqual([
      { from: '2026-12-22', to: '2026-12-25' },
      { from: '2026-12-30', to: '2027-01-03' },
    ]);
  });

  it('dates and name follow what is ticked', () => {
    const hunts = goingHunts(
      [
        mark(1, { days: [{ from: '2026-12-26', to: '2026-12-28' }] }),
        mark(2, { days: [{ from: '2026-12-29', to: '2026-12-29' }] }),
      ],
      '2026-12-22',
    );
    const free = [{ from: '2026-12-30', to: '2027-01-03' }];
    const picks = { hunts: [1, 2], free: { '2026-12-30|2027-01-03': [{ from: '2026-12-30', to: '2026-12-30' }] } };
    expect(datesFrom(pickedRanges(picks, hunts, free))).toEqual({ from: '2026-12-26', to: '2026-12-30' });
    expect(datesFrom(pickedRanges(NO_PICKS, hunts, free))).toBeNull();
    expect(tripName(['Lake Seminole WMA', 'Silver Lake WMA'])).toBe('Lake Seminole WMA and Silver Lake WMA');
  });

  it('a hunt can go on the trips its days fall in without it, or on any when it has no dates', () => {
    const trips = { now: [], coming: [tripSummary()] };
    expect(tripsForHunt(trips, 103, [{ from: '2026-12-30', to: '2027-01-02' }])).toHaveLength(1);
    expect(tripsForHunt(trips, 103, [{ from: '2026-12-31', to: '2027-01-02' }])).toEqual([]);
    expect(tripsForHunt(trips, 101, [{ from: '2026-12-30', to: '2027-01-02' }])).toEqual([]);
    expect(tripsForHunt(trips, 103, [])).toHaveLength(1);
  });

  it('a trip of more than 60 days, or none, says why', () => {
    expect(datesProblem({ from: '2026-12-01', to: '2027-03-01' })).toMatch(/at most 60 days/);
    expect(datesProblem(null)).toMatch(/Pick/);
    expect(datesProblem({ from: '2026-12-26', to: '2026-12-30' })).toBeNull();
  });
});

describe('trip maps', () => {
  const square = {
    type: 'Polygon' as const,
    coordinates: [
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
        [0, 0],
      ],
      [
        [4, 4],
        [6, 4],
        [6, 6],
        [4, 6],
        [4, 4],
      ],
    ],
  };

  it('a hole is outside, the rest inside', () => {
    expect(holds(square, 2, 2)).toBe(true);
    expect(holds(square, 5, 5)).toBe(false);
    expect(holds(square, 12, 2)).toBe(false);
    expect(areaAt([{ name: 'Square WMA', outline: [square] }], 1, 1)).toBe('Square WMA');
    expect(areaAt([{ name: 'Square WMA', outline: [square] }], 20, 1)).toBeNull();
  });

  it('boxes and scale', () => {
    expect(boxAround([[1, 2]], 0)).toEqual([1, 2, 1, 2]);
    expect(boxAround([])).toBeNull();
    expect(metresPerPixel(0, 0)).toBeCloseTo(78271.5, 0);
  });
});

describe('sun', () => {
  it('Lake Seminole on Dec 27: sunrise and sunset in Georgia time', () => {
    expect(sunLabel('2026-12-27', 30.75, -84.85)).toMatch(/^Sunrise 7:3\d AM · Sunset 5:4\d PM$/);
    const times = sunTimes('2026-06-21', 33.75, -84.39);
    expect(times && times.set > times.rise).toBe(true);
  });
});

describe('trip calendar', () => {
  it('holds the name, the dates and the link, and no places', () => {
    const text = tripCalendar(
      { id: 5, name: 'Seminole and Silver Lake', from: '2026-12-26', to: '2026-12-30', rev: 3 },
      'https://example.org',
      new Date('2026-12-22T12:00:00Z'),
    );
    expect(text).toContain('SUMMARY:Seminole and Silver Lake');
    expect(text).toContain('DTSTART;VALUE=DATE:20261226');
    expect(text).toContain('DTEND;VALUE=DATE:20261231');
    expect(text).toContain('https://example.org/trips/5');
    expect(text).not.toContain('LOCATION');
  });
});
