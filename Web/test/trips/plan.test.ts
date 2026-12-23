import { describe, expect, it } from 'vitest';
import {
  canChangePin,
  circleAcres,
  dayButton,
  namesOf,
  othersOnHunt,
  pinName,
  pinWhat,
  planDays,
  radiusLabel,
  stayDates,
  stayNights,
  stopsOf,
  tripDatesLabel,
  tripLandIds,
  whenLabel,
  whoChanges,
} from '../../src/trips/plan';
import { DALE, huntPlan, person, pinPlan, SAM, samTrip } from '../msw/trips';

describe('stopsOf', () => {
  it('groups days with the same plans: two hunts, then an open day', () => {
    const stops = stopsOf(samTrip(), SAM.id);
    expect(stops.map((s) => [s.from, s.to])).toEqual([
      ['2026-12-26', '2026-12-28'],
      ['2026-12-29', '2026-12-29'],
      ['2026-12-30', '2026-12-30'],
    ]);
    expect(stops[0]?.hunts.map((h) => h.plan.hunt?.location_name)).toEqual(['Lake Seminole WMA']);
    expect(stops[2]?.open).toBe(true);
  });

  it('asks for a place to stay on each night without one, never on the last day', () => {
    const stops = stopsOf(samTrip(), SAM.id);
    expect(stops.map((s) => s.nightsWithoutStay)).toEqual([3, 1, 0]);
  });

  it('a camp for everyone fills its nights, and its pins in a hunt’s area sit under that hunt', () => {
    const trip = samTrip();
    const camp = pinPlan(10, { days: [{ from: '2026-12-26', to: '2026-12-28' }] });
    const gate = pinPlan(11, { kind: 'parking', name: 'Gate 4', note: 'Room for two trucks.' });
    const stops = stopsOf({ ...trip, plans: [...trip.plans, camp, gate] }, SAM.id);
    const first = stops[0];
    expect(first?.stays.map((p) => p.id)).toEqual([10]);
    expect(first?.hunts[0]?.pins.map((p) => p.id)).toEqual([11]);
    expect(first?.pins).toEqual([]);
    expect(stops.map((s) => s.nightsWithoutStay)).toEqual([0, 1, 0]);
  });

  it('a camp this user stays away from leaves the nights unfilled for them', () => {
    const trip = samTrip();
    const camp = pinPlan(10, { people: [] });
    expect(stopsOf({ ...trip, plans: [...trip.plans, camp] }, SAM.id)[0]?.nightsWithoutStay).toBe(3);
  });

  it('own plans stand apart, and a spot on one day splits the stop', () => {
    const trip = samTrip();
    const stand = pinPlan(12, {
      kind: 'spot',
      audience: 'one',
      name: 'Food plot stand',
      days: [{ from: '2026-12-27', to: '2026-12-27' }],
    });
    const stops = stopsOf({ ...trip, plans: [...trip.plans, stand] }, SAM.id);
    expect(stops.map((s) => [s.from, s.to])).toEqual([
      ['2026-12-26', '2026-12-26'],
      ['2026-12-27', '2026-12-27'],
      ['2026-12-28', '2026-12-28'],
      ['2026-12-29', '2026-12-29'],
      ['2026-12-30', '2026-12-30'],
    ]);
    expect(stops[1]?.own.map((p) => p.id)).toEqual([12]);
  });

  it('one day picked gives one stop', () => {
    const stops = stopsOf(samTrip(), SAM.id, '2026-12-27');
    expect(stops).toHaveLength(1);
    expect(stops[0]?.days).toEqual(['2026-12-27']);
  });
});

describe('planDays', () => {
  it('a stay with no nights given covers every night of the trip, never its last day', () => {
    expect([...planDays(samTrip(), pinPlan(1))].sort()).toEqual([
      '2026-12-26',
      '2026-12-27',
      '2026-12-28',
      '2026-12-29',
    ]);
  });

  it('a hunt covers everyone’s days on it', () => {
    const plan = huntPlan(
      1,
      'X',
      1,
      { from: '2026-12-26', to: '2026-12-26' },
      {
        hunt_days: [
          { user_id: SAM.id, days: [{ from: '2026-12-26', to: '2026-12-26' }] },
          { user_id: DALE.id, days: [{ from: '2026-12-28', to: '2026-12-29' }] },
        ],
      },
    );
    expect([...planDays(samTrip(), plan)].sort()).toEqual(['2026-12-26', '2026-12-28', '2026-12-29']);
  });
});

describe('words', () => {
  const people = [person(SAM, { role: 'maker' }), person(DALE), person({ id: 'u3', name: 'Marcus Reed', image: null })];

  it('names people, this user first, by first name', () => {
    expect(namesOf(['u1'], people, 'u1')).toBe('You');
    expect(namesOf(['u2', 'u3'], people, 'u1')).toBe('Dale and Marcus');
    expect(namesOf(['u3', 'u1', 'u2'], people, 'u1')).toBe('You, Marcus and Dale');
  });

  it('says what a pin is', () => {
    expect(pinWhat(pinPlan(1, { kind: 'spot' }))).toBe('Hunting spot');
    expect(pinWhat(pinPlan(1, { kind: 'spot', spot: { lat: 1, lon: 1, radius_m: 805 } }))).toBe(
      'Hunting within ½ mile',
    );
    expect(pinWhat(pinPlan(1, { kind: 'hike', spot: { lat: 1, lon: 1, radius_m: 1609 } }))).toBe('Hike, within 1 mile');
    expect(pinName(pinPlan(1, { kind: 'parking', name: ' ' }))).toBe('Parking');
  });

  it('says a stay’s nights and dates', () => {
    const camp = pinPlan(1, { days: [{ from: '2026-12-26', to: '2026-12-28' }] });
    expect(stayNights(samTrip(), camp)).toBe('3 nights');
    expect(stayNights(samTrip(), camp, '2026-12-27')).toBe('night 2 of 3');
    expect(stayDates(samTrip(), camp)).toBe('Sat, Dec 26 – Tue, Dec 29');
  });

  it('says the trip’s dates and when it starts', () => {
    expect(tripDatesLabel(samTrip())).toBe('Sat, Dec 26 – Wed, Dec 30 · 5 days');
    expect(tripDatesLabel(samTrip(), true)).toBe('Sat, Dec 26 – Wed, Dec 30, 2026 · 5 days');
    expect(whenLabel(samTrip(), '2026-12-22')).toBe('Starts in 4 days');
    expect(whenLabel(samTrip(), '2026-12-25')).toBe('Starts tomorrow');
    expect(whenLabel(samTrip(), '2026-12-27')).toBe('On now · day 2 of 5');
    expect(whenLabel(samTrip(), '2027-01-02')).toBeNull();
  });

  it('names others whose days on a hunt differ', () => {
    const plan = huntPlan(
      1,
      'X',
      1,
      { from: '2026-12-26', to: '2026-12-28' },
      {
        hunt_days: [
          { user_id: 'u1', days: [{ from: '2026-12-26', to: '2026-12-28' }] },
          { user_id: 'u2', days: [{ from: '2026-12-26', to: '2026-12-28' }] },
          { user_id: 'u3', days: [{ from: '2026-12-27', to: '2026-12-28' }] },
        ],
      },
    );
    expect(othersOnHunt(plan, people, 'u1')).toBe('Marcus Dec 27–28');
  });

  it('sizes and acres of a general area', () => {
    expect(radiusLabel(402)).toBe('¼ mile');
    expect(radiusLabel(3219)).toBe('2 miles');
    expect(circleAcres(805)).toBe(500);
  });

  it('a day button’s name starts with what it shows', () => {
    expect(dayButton('2026-12-26')).toEqual({ text: 'Sat 26', name: 'Sat 26, Saturday, December 26' });
  });

  it('lists the trip’s areas once, hunts first', () => {
    const trip = samTrip();
    expect(tripLandIds({ plans: [...trip.plans, pinPlan(9, { public_land: { id: 7, name: 'x' } })] })).toEqual([7, 8]);
  });

  it('who may change a pin', () => {
    const trip = { ...samTrip(), people };
    const camp = pinPlan(1);
    expect(whoChanges(camp, trip, 'u1')).toBe('You can change it.');
    const dales = pinPlan(2, { audience: 'one', added_by: 'u2' });
    expect(whoChanges(dales, trip, 'u1')).toBe('Only Dale can change it.');
    expect(canChangePin(dales, trip, 'u1')).toBe(false);
    expect(canChangePin(camp, trip, 'u1')).toBe(true);
  });
});
