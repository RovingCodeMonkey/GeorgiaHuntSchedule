import type { TripDto, TripNowDto } from '@ga-hunts/api/rpc';
import { describe, expect, it } from 'vitest';
import {
  askHome,
  backByLabel,
  begun,
  defaultBackBy,
  firstStep,
  firstVehicle,
  fromField,
  hasBackBy,
  isOut,
  notHome,
  onFor,
  otherPlans,
  parkedVehicles,
  personLine,
  placeChoices,
  readings,
  showsRightNow,
  stripLine,
  toField,
  vehicleChoices,
  youAre,
} from '../../src/trips/core/checkIn';
import { DALE, follower, HOME_PLACE, MARCUS, person, pinPlan, place, SAM, samTrip, status } from '../msw/trips';

/** Georgia is five hours behind UTC in December. */
const SUNDAY_2_PM = new Date('2026-12-27T19:00:00Z');
const SUNDAY_7_AM = new Date('2026-12-27T12:00:00Z');
const LAST_MORNING = new Date('2026-12-30T14:00:00Z');
const LAST_EVENING = new Date('2026-12-30T23:30:00Z');

const camp = pinPlan(10, { people: [SAM.id, DALE.id] });
const gate = pinPlan(11, { kind: 'parking', name: 'Gate 4', people: [SAM.id, DALE.id] });
const stand = pinPlan(12, { kind: 'spot', name: 'Food plot stand', audience: 'one' });

/** Sam's trip with a camp, a gate, a stand of Sam's own, and Dale along. */
function trip(over: Partial<TripDto> = {}): TripDto {
  const base = samTrip();
  return {
    ...base,
    people: [base.me, person(DALE)],
    plans: [...base.plans, camp, gate, stand],
    ...over,
  };
}

const names = (t: TripDto, what: 'leaving' | 'arrived', now: Date): string[] =>
  placeChoices(t, what, now).map((c) => c.name);

describe('what the sheet opens on', () => {
  it('before the first check-in: leaving for the day’s own pin, then where they stay, then home', () => {
    expect(firstStep(trip(), SUNDAY_7_AM)).toBe('leaving');
    // The pin is inside the hunt's area, so the hunt isn't offered beside it.
    expect(names(trip(), 'leaving', SUNDAY_7_AM)).toEqual(['Food plot stand', 'Camp, site 14', 'Home']);
  });

  it('a pin outside every public land is offered as well', () => {
    const plans = trip().plans.map((p) => (p.id === stand.id ? { ...p, public_land: null } : p));
    expect(names(trip({ plans }), 'leaving', SUNDAY_7_AM)[0]).toBe('Food plot stand');
  });

  it('on the way: arrived, at the place they said', () => {
    const t = trip({ now: [status(SAM, { state: 'leaving', place: place('Food plot stand', 12) })] });
    expect(firstStep(t, SUNDAY_2_PM)).toBe('arrived');
    expect(placeChoices(t, 'arrived', SUNDAY_2_PM).map((c) => [c.name, c.about])).toEqual([
      ['Food plot stand', 'Where you said you were heading'],
      ['Camp, site 14', 'Where you’re staying tonight'],
    ]);
  });

  it('a pin taken off the trip since is still where they said, in words', () => {
    const t = trip({ now: [status(SAM, { state: 'leaving', place: place('Old oak', null) })] });
    expect(placeChoices(t, 'arrived', SUNDAY_2_PM)[0]?.where).toEqual({ words: 'Old oak' });
  });

  it('at a stand: leaving, back to camp', () => {
    const t = trip({ now: [status(SAM, { place: place('Food plot stand', 12) })] });
    expect(firstStep(t, SUNDAY_2_PM)).toBe('leaving');
    expect(names(t, 'leaving', SUNDAY_2_PM)).toEqual(['Camp, site 14', 'Home']);
  });

  it('at camp: leaving, for the day’s plan; on the last day, for home', () => {
    const t = trip({ now: [status(SAM, { place: place('Camp, site 14', 10) })] });
    expect(names(t, 'leaving', SUNDAY_7_AM)).toEqual(['Food plot stand', 'Home']);
    expect(firstStep(t, LAST_MORNING)).toBe('leaving');
    expect(names(t, 'leaving', LAST_MORNING)[0]).toBe('Home');
  });

  it('heading home, or after the last day: home safe', () => {
    expect(firstStep(trip({ now: [status(SAM, { state: 'leaving', place: HOME_PLACE })] }), LAST_EVENING)).toBe('home');
    const away = trip({ now: [status(SAM, { place: place('Food plot stand', 12) })] });
    expect(firstStep(away, new Date('2026-12-31T15:00:00Z'))).toBe('home');
  });

  it('someone else’s place to stay comes first when it is their own', () => {
    const own = pinPlan(20, { kind: 'hotel', name: 'Hotel in Bainbridge', audience: 'one' });
    const t = trip({ plans: [camp, own] });
    expect(names(t, 'arrived', SUNDAY_2_PM)).toEqual(['Hotel in Bainbridge']);
  });

  it('after midnight on the last day, camp is still where they slept', () => {
    const t = trip({ now: [status(SAM, { place: place('Food plot stand', 12) })] });
    const small = new Date('2026-12-30T06:00:00Z');
    expect(placeChoices(t, 'leaving', small)[0]).toMatchObject({
      name: 'Camp, site 14',
      about: 'Where you stayed last night',
    });
  });

  it('“Another pin” has the rest of the trip’s plans', () => {
    const offered = placeChoices(trip(), 'leaving', SUNDAY_7_AM);
    expect(otherPlans(trip(), offered).map((c) => c.name)).toEqual(['Lake Seminole WMA', 'Silver Lake WMA', 'Gate 4']);
  });
});

describe('the time', () => {
  const choice = (t: TripDto, what: 'leaving' | 'arrived', now: Date, name: string) =>
    placeChoices(t, what, now).find((c) => c.name === name) ?? null;

  it('starts an hour after sunset, to the quarter', () => {
    // Sunset at Lake Seminole on Dec 27 is about 5:45 PM.
    const at = defaultBackBy(trip(), choice(trip(), 'leaving', SUNDAY_7_AM, 'Food plot stand'), SUNDAY_7_AM);
    expect(toField(at)).toBe('18:45');
  });

  it('after dark: an hour from now', () => {
    const late = new Date('2026-12-28T01:05:00Z');
    expect(toField(defaultBackBy(trip(), null, late))).toBe('21:15');
  });

  it('going home on the last day: 8 PM, or the home-by time they gave; days before it, in three hours', () => {
    const home = choice(trip(), 'leaving', LAST_MORNING, 'Home');
    expect(toField(defaultBackBy(trip(), home, LAST_MORNING))).toBe('20:00');
    const early = trip({ home_by: '2026-12-30T22:00:00.000Z' });
    expect(toField(defaultBackBy(early, home, LAST_MORNING))).toBe('17:00');
    expect(toField(defaultBackBy(trip(), home, SUNDAY_2_PM))).toBe('17:00');
  });

  it('a time in the field is the next one on Georgia’s clock; an empty field is none', () => {
    expect(fromField('18:30', SUNDAY_2_PM)?.toISOString()).toBe('2026-12-27T23:30:00.000Z');
    expect(fromField('01:00', SUNDAY_2_PM)?.toISOString()).toBe('2026-12-28T06:00:00.000Z');
    expect(fromField('', SUNDAY_2_PM)).toBeNull();
  });

  it('isn’t asked at home, or on arriving where they sleep', () => {
    expect(hasBackBy('home', null)).toBe(false);
    expect(hasBackBy('arrived', choice(trip(), 'arrived', SUNDAY_2_PM, 'Camp, site 14'))).toBe(false);
    expect(hasBackBy('leaving', choice(trip(), 'leaving', SUNDAY_7_AM, 'Camp, site 14'))).toBe(true);
  });

  it('is named after where they stay', () => {
    expect(backByLabel(trip(), null, SUNDAY_2_PM)).toBe('Back at camp by');
    expect(backByLabel(trip({ plans: [] }), null, SUNDAY_2_PM)).toBe('Back by');
    expect(backByLabel(trip(), choice(trip(), 'leaving', SUNDAY_7_AM, 'Home'), SUNDAY_2_PM)).toBe('Home by');
  });
});

describe('the vehicle', () => {
  const at = (t: TripDto, name: string) => placeChoices(t, 'arrived', SUNDAY_2_PM).find((c) => c.name === name) ?? null;

  it('offers the parking nearby, right here and elsewhere, and starts on the only parking', () => {
    const stood = at(trip(), 'Food plot stand');
    const choices = vehicleChoices(trip(), stood);
    expect(choices.map((c) => c.name)).toEqual(['Gate 4', 'Right here', 'Elsewhere']);
    expect(firstVehicle(trip(), stood, choices)).toBe('pin-11');
  });

  it('at camp it starts right here; with two gates and nothing known, on neither', () => {
    const gate5 = pinPlan(13, { kind: 'parking', name: 'Gate 5' });
    const two = trip({ plans: [camp, gate, gate5, stand] });
    expect(firstVehicle(two, at(two, 'Camp, site 14'), vehicleChoices(two, at(two, 'Camp, site 14')))).toBe('here');
    const stood = at(two, 'Food plot stand');
    expect(firstVehicle(two, stood, vehicleChoices(two, stood))).toBeNull();
    const parked = trip({
      plans: two.plans,
      now: [
        status(SAM, {
          vehicle: { place: place('Gate 5', 13), spot: null, note: '', since: '2026-12-27T12:00:00.000Z' },
        }),
      ],
    });
    expect(firstVehicle(parked, stood, vehicleChoices(parked, stood))).toBe('pin-13');
  });

  it('those at one gate share a badge on the map; one whose spot isn’t known has none', () => {
    const parkedAt = (spot: { lat: number; lon: number } | null) => ({
      place: place('Gate 4', 11),
      spot,
      note: '',
      since: '2026-12-27T12:00:00.000Z',
    });
    const t = trip({
      now: [
        status(SAM, { vehicle: parkedAt({ lat: 30.7, lon: -84.8 }) }),
        status(DALE, { vehicle: parkedAt({ lat: 30.7, lon: -84.8 }) }),
        status(MARCUS, { vehicle: parkedAt(null) }),
      ],
    });
    expect(parkedVehicles(t, SAM.id)).toEqual([
      { key: 'plan-11', lat: 30.7, lon: -84.8, planId: 11, parking: true, label: 'Vehicles: You and Dale' },
    ]);
  });
});

describe('the sentence', () => {
  it('says what the others will read, from where to where and by when', () => {
    const t = trip({ now: [status(SAM, { place: place('Food plot stand', 12) })] });
    const [toCamp] = placeChoices(t, 'leaving', SUNDAY_2_PM);
    expect(readings(t, 'leaving', toCamp ?? null, new Date('2026-12-27T23:30:00Z'), SUNDAY_2_PM)).toEqual([
      { who: 'Dale', text: 'Sam is leaving Food plot stand, heading to Camp, site 14. Back by 6:30 PM.' },
    ]);
  });

  it('a place some may not see reads as a private spot for them', () => {
    const secret = pinPlan(12, {
      kind: 'spot',
      name: 'Food plot stand',
      audience: 'some',
      seen_by: 'me',
      people: [SAM.id, DALE.id],
    });
    const t = trip({ people: [samTrip().me, person(DALE), person(MARCUS)], plans: [camp, secret] });
    const [stood] = placeChoices(t, 'arrived', SUNDAY_2_PM);
    expect(readings(t, 'arrived', stood ?? null, null, SUNDAY_2_PM)).toEqual([
      { who: 'Dale', text: 'Sam has arrived at Food plot stand.' },
      { who: 'Marcus', text: 'Sam has arrived at a private spot in Lake Seminole WMA.' },
    ]);
  });

  it('names those following from home, who see a pin unless this user keeps it to themself', () => {
    const own = pinPlan(12, { kind: 'spot', name: 'Food plot stand', audience: 'one', seen_by: 'followers' });
    const said = (over: Partial<typeof own>) => {
      const t = trip({ plans: [camp, { ...own, ...over }], followers: [follower()] });
      return readings(t, 'arrived', placeChoices(t, 'arrived', SUNDAY_2_PM)[0] ?? null, null, SUNDAY_2_PM);
    };
    const hidden = 'Sam has arrived at a private spot in Lake Seminole WMA.';
    expect(said({})).toEqual([
      { who: 'Dale', text: hidden },
      { who: 'Mom', text: 'Sam has arrived at Food plot stand.' },
    ]);
    expect(said({ seen_by: 'me' })).toEqual([{ who: 'Dale and Mom', text: hidden }]);
    expect(readings(samTrip({ followers: [follower()] }), 'home', null, null, LAST_EVENING)).toEqual([
      { who: 'Mom', text: 'Sam is home safe.' },
    ]);
  });

  it('on a trip alone, only they see it', () => {
    expect(readings(samTrip(), 'home', null, null, LAST_EVENING)).toEqual([
      { who: 'Only you', text: 'Sam is home safe.' },
    ]);
  });
});

describe('Right now', () => {
  it('says where, since when, back by when, and where the vehicle is', () => {
    const line = personLine(
      status(DALE, {
        place: place('Creek side', 14),
        back_by: '2026-12-27T23:30:00.000Z',
        vehicle: { place: place('Gate 4', 11), spot: null, note: '', since: '2026-12-27T12:00:00.000Z' },
      }),
      new Date('2026-12-27T21:00:00Z'),
    );
    expect(line).toEqual({
      where: 'At Creek side',
      when: 'Since 2:48 PM · back by 6:30 PM',
      vehicle: 'Vehicle at Gate 4',
    });
  });

  it('once their time has passed, says only what is known', () => {
    const late = status(DALE, { place: place('Creek side', 14), back_by: '2026-12-27T23:30:00.000Z' });
    expect(personLine(late, new Date('2026-12-28T00:00:00Z'))).toMatchObject({
      where: 'Last at Creek side',
      when: 'Last heard from 2:48 PM · was due back by 6:30 PM',
    });
  });

  it('says who marked them home, and who heard from them', () => {
    const heard = { by: DALE, name: 'Dale', at: '2026-12-27T21:10:00.000Z' };
    const now = new Date('2026-12-27T22:00:00Z');
    expect(personLine(status(SAM, { state: 'home', since: heard.at, heard }), now)).toMatchObject({
      where: 'Home safe',
      when: '4:10 PM · marked by Dale',
    });
    expect(personLine(status(SAM, { place: place('Creek side', 14), heard }), now).when).toBe(
      'Since 2:48 PM · Dale says they’re OK, 4:10 PM',
    );
    // Someone following from home has no account to name them by.
    const mom = { by: null, name: 'Mom', at: heard.at };
    expect(personLine(status(SAM, { state: 'home', since: heard.at, heard: mom }), now).when).toBe(
      '4:10 PM · marked by Mom',
    );
    expect(personLine(null, now).where).toBe('Hasn’t checked in yet');
  });

  it('a private spot stays one', () => {
    const hidden = status(DALE, { place: place('', null, { kind: 'private', name: null }) });
    expect(personLine(hidden, SUNDAY_2_PM).where).toBe('At a private spot in Lake Seminole WMA');
  });

  it('is on from noon the day before until everyone is home, and a day longer', () => {
    const t = trip();
    expect(onFor(t, t.me, new Date('2026-12-25T16:59:00Z'))).toBe(false);
    expect(onFor(t, t.me, new Date('2026-12-25T17:00:00Z'))).toBe(true);
    expect(onFor(trip({ now: [status(SAM, { state: 'home' })] }), t.me, SUNDAY_2_PM)).toBe(false);
    expect(showsRightNow(t, new Date('2026-12-20T17:00:00Z'))).toBe(false);
    const over = trip({ now: [status(SAM, { state: 'home' })], ended_at: '2026-12-30T22:00:00.000Z' });
    expect(showsRightNow(over, LAST_EVENING)).toBe(true);
    expect(showsRightNow(over, new Date('2027-01-02T00:00:00Z'))).toBe(false);
  });

  it('asks who is home from the evening of each one’s own last day', () => {
    const t = trip({ people: [samTrip().me, person(DALE), person(MARCUS, { to: '2026-12-28' })] });
    const evening = new Date('2026-12-28T23:30:00Z');
    expect(notHome(t, SAM.id, evening).map((p) => p.user.name)).toEqual(['Marcus Reed']);
    expect(notHome(t, SAM.id, LAST_EVENING).map((p) => p.user.name)).toEqual(['Dale Hughes', 'Marcus Reed']);
    expect(askHome(t, LAST_MORNING)).toBe(false);
    expect(askHome(t, LAST_EVENING)).toBe(true);
  });

  it('someone checked in is out until they are home; the trip has begun until it ends', () => {
    const t = trip({ now: [status(SAM)] });
    expect([isOut(t, SAM.id), isOut(t, DALE.id), begun(t)]).toEqual([true, false, true]);
    expect(isOut(trip({ now: [status(SAM, { state: 'home' })] }), SAM.id)).toBe(false);
    expect(begun(trip())).toBe(false);
  });

  it('the sheet’s first line says where they are', () => {
    expect(youAre(status(SAM, { place: place('Food plot stand', 12) }), SUNDAY_2_PM)).toBe(
      'You’re at Food plot stand since 2:48 PM.',
    );
    expect(youAre(null, SUNDAY_2_PM)).toBeNull();
  });
});

describe('the strip', () => {
  const on: TripNowDto = {
    id: 5,
    name: 'Seminole',
    from: '2026-12-26',
    to: '2026-12-30',
    state: null,
    place: null,
    back_by: null,
    question: null,
  };
  it('says the day and where they are', () => {
    expect(stripLine(on, new Date('2026-12-25T20:00:00Z'))).toBe('Starts tomorrow');
    expect(stripLine(on, SUNDAY_2_PM)).toBe('Day 2 of 5');
    expect(stripLine({ ...on, state: 'arrived', place: 'Food plot stand' }, SUNDAY_2_PM)).toBe(
      'Day 2 of 5 · at Food plot stand',
    );
    expect(stripLine({ ...on, state: 'leaving', place: 'home' }, SUNDAY_2_PM)).toBe('Day 2 of 5 · heading home');
  });
  it('names the first day when someone checked in long before it', () => {
    const heading = { ...on, state: 'leaving' as const, place: 'Camp' };
    expect(stripLine(on, new Date('2026-12-25T18:00:00Z'))).toBe('Starts tomorrow');
    expect(stripLine(heading, new Date('2026-12-23T18:00:00Z'))).toBe('Starts Sat 26 · heading to Camp');
  });
  it('asks once a time has passed, and after the last day', () => {
    const back_by = '2026-12-27T18:00:00.000Z';
    expect(stripLine({ ...on, state: 'arrived', place: 'Camp', back_by }, SUNDAY_2_PM)).toBe(
      'You said back by 1:00 PM',
    );
    expect(stripLine({ ...on, state: 'arrived', place: 'Camp' }, new Date('2026-12-31T15:00:00Z'))).toBe(
      'Are you home safe?',
    );
  });
});
