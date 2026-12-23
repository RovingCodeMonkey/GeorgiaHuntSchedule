import { describe, expect, it } from 'vitest';
import {
  campChoice,
  canBeIn,
  canChangePin,
  circleAcres,
  dayButton,
  everyDayLabel,
  huntChoiceLabel,
  huntInDates,
  isExtraDay,
  namesOf,
  nextMaker,
  othersOnHunt,
  pageDays,
  partBody,
  personDatesLabel,
  pinName,
  pinWhat,
  planDays,
  radiusLabel,
  stayDates,
  stayNights,
  stopsOf,
  tripDatesLabel,
  tripLandIds,
  waitingLabel,
  whenLabel,
  whoChanges,
} from '../../src/trips/core/plan';
import { DALE, huntPlan, KAYLA, MARCUS, person, pinPlan, SAM, samTrip } from '../msw/trips';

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

describe('own dates', () => {
  const later = person(MARCUS, { from: '2026-12-27', to: '2026-12-28' });
  const longer = person(DALE, { from: '2026-12-28', to: '2027-01-01' });

  it('the page shows the trip’s days, and this user’s own outside them', () => {
    expect(pageDays({ from: '2026-12-26', to: '2026-12-30', me: later })).toHaveLength(5);
    const days = pageDays({ from: '2026-12-26', to: '2026-12-30', me: longer });
    expect(days.at(-1)).toBe('2027-01-01');
    expect(days.filter((d) => isExtraDay(samTrip(), d))).toEqual(['2026-12-31', '2027-01-01']);
  });

  it('a stop has the people there on its days, and who drives home', () => {
    const maker = person(SAM, { role: 'maker' });
    const stops = stopsOf(samTrip({ people: [maker, later] }), SAM.id);
    expect(stops.map((s) => s.there)).toEqual([[SAM.id, MARCUS.id], [SAM.id], [SAM.id]]);
    expect(stops[0]?.leaving).toEqual([{ day: '2026-12-28', people: [MARCUS.id] }]);
  });

  it('asks for a place to stay only on my own nights, and not when I am not staying', () => {
    const trip = samTrip({ me: later, people: [person(SAM, { role: 'maker' }), later] });
    expect(stopsOf(trip, MARCUS.id).map((s) => s.nightsWithoutStay)).toEqual([1, 0, 0, 0]);
    const home = { ...later, stay: 'none' as const };
    expect(stopsOf({ ...trip, me: home }, MARCUS.id).every((s) => s.nightsWithoutStay === 0)).toBe(true);
  });

  it('a pin of someone’s own with no days covers the days they are there', () => {
    const trip = samTrip({ people: [person(SAM, { role: 'maker' }), longer] });
    const rv = pinPlan(1, { kind: 'rv', audience: 'one', people: [DALE.id] });
    expect([...planDays(trip, rv)].sort()).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31']);
  });

  it('says which days a pin with none given is on', () => {
    const trip = samTrip({ people: [person(SAM, { role: 'maker' }), later] });
    const stand = pinPlan(1, { kind: 'spot', audience: 'one', people: [MARCUS.id] });
    expect(everyDayLabel(trip, stand)).toBe('Dec 27–28');
    expect(everyDayLabel(trip, { ...stand, people: [SAM.id] })).toBe('Every day of the trip');
    expect(everyDayLabel(trip, { ...stand, audience: 'everyone' })).toBe('Every day of the trip');
  });

  it('a one-day visit has no night to stay; on a one-day trip the choice is kept for when it grows', () => {
    const day = { from: '2026-12-26', to: '2026-12-26' };
    expect(partBody(samTrip(), { ...day, stay: 'camp' }).stay).toBe('none');
    expect(partBody(day, { ...day, stay: 'camp' }).stay).toBe('camp');
    expect(partBody(samTrip(), { from: '2026-12-26', to: '2026-12-27', stay: 'camp' }).stay).toBe('camp');
  });

  it('“I’m in” needs only that the hunt runs on my days', () => {
    const [seminole] = samTrip().plans;
    if (!seminole?.hunt) throw new Error('no plan');
    expect(canBeIn(seminole, { from: '2026-12-29', to: '2026-12-30' })).toBe(true);
    expect(canBeIn(seminole, { from: '2027-01-16', to: '2027-01-18' })).toBe(false);
    const undated = { ...seminole, hunt: { ...seminole.hunt, start_date: null, end_date: null } };
    expect(canBeIn(undated, { from: '2027-01-16', to: '2027-01-18' })).toBe(true);
  });

  it('says how someone’s dates differ from the trip’s', () => {
    expect(personDatesLabel(samTrip(), person(SAM))).toBe('Dec 26–30');
    expect(personDatesLabel(samTrip(), later)).toBe('Dec 27–28, part of the trip');
    expect(personDatesLabel(samTrip(), longer)).toBe('Dec 28 – Jan 1, staying longer');
    expect(personDatesLabel(samTrip(), person(DALE, { from: '2026-12-25', to: '2026-12-30' }))).toBe(
      'Dec 25–30, coming early',
    );
  });

  it('a hunt on the invite: its days, and mine when they differ', () => {
    const [seminole] = samTrip().plans;
    if (!seminole) throw new Error('no plan');
    const label = (from: string, to: string): string => huntChoiceLabel(samTrip(), seminole, KAYLA.id, { from, to });
    expect(label('2026-12-26', '2026-12-30')).toBe('Dec 26–28');
    expect(label('2026-12-27', '2027-01-01')).toBe('Dec 26–28, for you from Dec 27');
    expect(label('2026-12-26', '2026-12-27')).toBe('Dec 26–28, for you until Dec 27');
    expect(label('2026-12-27', '2026-12-27')).toBe('Dec 26–28, for you Dec 27');
    expect(label('2026-12-29', '2026-12-30')).toBe('Dec 26–28, outside your dates');
    expect(huntInDates(seminole, KAYLA.id, { from: '2026-12-29', to: '2026-12-30' })).toBe(false);
  });

  it('names the trip’s camp as a choice of where to stay', () => {
    expect(campChoice(samTrip())).toEqual({
      name: 'With the others',
      about: 'The trip’s camp isn’t on the map yet',
    });
    const camp = pinPlan(10, { days: [{ from: '2026-12-26', to: '2026-12-28' }] });
    expect(campChoice(samTrip({ plans: [camp] }))).toEqual({
      name: 'Camp, site 14',
      about: 'The trip’s camp, Dec 26–29',
    });
    const hotel = pinPlan(11, { kind: 'hotel', name: 'Hotel in Bainbridge' });
    expect(campChoice(samTrip({ plans: [camp, hotel] })).name).toBe('Camp, site 14 and Hotel in Bainbridge');
  });

  it('says who hasn’t answered, and who has the trip after its maker', () => {
    expect(waitingLabel([])).toBeNull();
    expect(waitingLabel([KAYLA])).toBe('Kayla hasn’t answered');
    expect(waitingLabel([KAYLA, DALE])).toBe('Kayla and Dale haven’t answered');
    const maker = person(SAM, { role: 'maker' });
    expect(nextMaker({ me: maker, people: [maker, person(KAYLA, { status: 'invited', joined_at: null })] })).toBeNull();
    const first = person(MARCUS, { joined_at: '2026-12-02T10:00:00.000Z' });
    const second = person(DALE, { joined_at: '2026-12-03T10:00:00.000Z' });
    expect(nextMaker({ me: maker, people: [maker, second, first] })?.user.id).toBe(MARCUS.id);
  });
});
