import { seasonPhase } from '@ga-hunts/api/season-phase';
import { describe, expect, it } from 'vitest';
import {
  barMeaning,
  countdown,
  narrowsCalendar,
  openingLine,
  opensLabel,
  overviewOrder,
} from '../../src/search/seasonOverview';
import { OVERVIEW_2026 } from '../msw/season';

const { dates, rows } = OVERVIEW_2026;
const [deer, turkey, small] = rows;
if (!deer || !turkey || !small) throw new Error('three rows expected');

describe('seasonPhase', () => {
  it('is in season from the first opening to the last closing, both included', () => {
    expect(seasonPhase(dates, '2026-08-13')).toBe('before');
    expect(seasonPhase(dates, '2026-08-14')).toBe('in');
    expect(seasonPhase(dates, '2027-05-31')).toBe('in');
    expect(seasonPhase(dates, '2027-06-01')).toBe('ended');
    expect(seasonPhase(null, '2027-06-01')).toBe('in');
  });
});

describe('the season overview’s rows', () => {
  it('keep the buttons’ order after the season, and start with the earliest opening before it', () => {
    expect(overviewOrder(rows, 'ended')).toEqual([deer, turkey, small]);
    expect(overviewOrder(rows, 'before')).toEqual([small, deer, turkey]);
    const alsoEarly = { ...small, key: 'more', opening: { names: [], areas: 200 } };
    expect(overviewOrder([small, alsoEarly], 'before')).toEqual([alsoEarly, small]);
  });

  it('name the opening day, and the wait only while it is under 60 days', () => {
    expect(opensLabel('2026-09-12', '2026-08-10')).toBe('Opens Sat, Sep 12');
    expect(opensLabel('2027-04-03', '2026-08-10')).toBe('Opens Apr 3, 2027');
    expect(countdown('2026-09-12', '2026-08-10')).toBe('in 33 days');
    expect(countdown('2026-09-12', '2026-09-11')).toBe('tomorrow');
    expect(countdown('2027-04-03', '2026-08-10')).toBeNull();
  });

  it('say what opens and where', () => {
    expect(openingLine(small.opening)).toBe('Squirrel, raccoon, opossum · 137 areas');
    expect(openingLine(turkey.opening)).toBe('93 areas');
  });

  it('have a full accessible name in the calendar', () => {
    expect(barMeaning(deer, 'ended')).toBe('last season');
    expect(barMeaning(deer, 'before')).toBe('until Jan 31');
  });
});

describe('narrowsCalendar', () => {
  it('counts filters, not the view, the days or the sort', () => {
    expect(narrowsCalendar({ view: 'calendar', on: '2026-07-01', events: 'open', when: 'any', sort: ['date'] })).toBe(
      false,
    );
    expect(narrowsCalendar({ view: 'calendar', animal: ['Deer'] })).toBe(true);
    expect(narrowsCalendar({ radius_miles: 25 })).toBe(true);
  });
});
