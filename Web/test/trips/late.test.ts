import type { TripDto, TripStatusDto } from '@ga-hunts/api/rpc';
import { describe, expect, it } from 'vitest';
import { begun, isOut, isPastTime, personLine, stripLine } from '../../src/trips/core/checkIn';
import {
  answeredWords,
  backWords,
  fromMomentField,
  heardSentence,
  lastPhones,
  questionWords,
  saidWords,
  searchWords,
  toMomentField,
} from '../../src/trips/core/late';
import { DALE, HOME_PLACE, late, person, pinPlan, place, question, SAM, samTrip, SEARCH, status } from '../msw/trips';

const at = (time: string): Date => new Date(`2026-12-${time}:00.000Z`);
/** Dec 27 in Georgia. */
const PM_6_40 = at('27T23:40');
const PM_7_40 = at('28T00:40');
const PM_9_40 = at('28T02:40');
const plans = [pinPlan(10), pinPlan(12, { kind: 'spot', name: 'Food plot stand' })];
const others = ['Dale', 'Marcus'];

/** Sam, at the stand since 2:48 PM. */
const sam = (over: Partial<TripStatusDto> = {}): TripStatusDto =>
  status(SAM, { place: place('Food plot stand', 12), back_by: '2026-12-27T23:30:00.000Z', ...over });

describe('the question', () => {
  it('asks, then says they are overdue, then that the others know', () => {
    expect(questionWords(question(), plans, others, PM_6_40)).toEqual({
      title: 'Are you back at camp?',
      text: 'You said 6:30 PM. At 7:30 PM you’ll show as overdue and we’ll ask again. At 9:30 PM we’ll tell Dale and Marcus.',
      back: 'I’m back at camp',
      later: '1 more hour',
    });
    const again = questionWords(question({ step: 2, next_at: '2026-12-28T02:30:00.000Z' }), plans, others, PM_7_40);
    expect(again.title).toBe('You’re overdue. Are you OK?');
    expect(again.text).toBe(
      'You said 6:30 PM, and the trip now shows you as overdue. At 9:30 PM we’ll tell Dale and Marcus, and show them where you were last.',
    );
    const told = questionWords(question({ step: 3, next_at: null, tells_at: null }), plans, others, PM_9_40);
    expect(told.title).toBe('You’re 3 hours overdue. Are you OK?');
    expect(told.text).toContain('We told Dale and Marcus');
  });

  it('on a trip alone promises to tell nobody', () => {
    for (const step of [1, 2, 3] as const) {
      const { text } = questionWords(question({ step }), plans, [], PM_6_40);
      expect(text).toContain('there is nobody for us to tell');
      expect(text).not.toMatch(/we’ll tell|We told/);
    }
  });

  it('names the place the answer checks them in at', () => {
    expect(backWords(question({ place: place('Food plot stand', 12) }), plans)).toBe('I’m back at Food plot stand');
    // The answer page has no plans to look the place up in.
    expect(backWords(question())).toBe('I’m back at Camp, site 14');
    expect(backWords(question({ place: null }), plans)).toBe('I’m back');
    expect(backWords(question({ what: 'home', place: HOME_PLACE }), plans)).toBe('I’m home safe');
  });

  it('the answer page says the day, for an email read the next morning', () => {
    expect(saidWords(question(), PM_6_40)).toBe('You said Camp, site 14 by 6:30 PM today (Sun, Dec 27).');
    expect(saidWords(question({ what: 'home', place: HOME_PLACE }), at('28T14:00'))).toBe(
      'You said home by 6:30 PM on Sun, Dec 27.',
    );
    expect(answeredWords('later', question(), '2026-12-28T00:40:00.000Z', PM_6_40)).toBe(
      'We’ll ask you again at 7:40 PM.',
    );
    expect(answeredWords('back', question(), null, PM_6_40)).toBe('You’re back at Camp, site 14.');
  });

  it('is on the strip', () => {
    const { from, to, id, name } = samTrip();
    const now = { id, name, from, to, state: 'arrived' as const, place: 'Food plot stand', back_by: null };
    const asks = (step: 1 | 2 | 3, what: 'back' | 'home' = 'back'): string =>
      stripLine({ ...now, question: { what, at: question().at, place: null, step } }, PM_6_40);
    expect(asks(1)).toBe('Are you back? You said 6:30 PM');
    expect(asks(1, 'home')).toBe('Are you home? You said 6:30 PM');
    expect(asks(3)).toBe('You’re overdue. Are you OK?');
  });
});

describe('Right now, for someone overdue', () => {
  it('says where they were last, never that they are there', () => {
    expect(personLine(sam({ late: late() }), PM_7_40)).toMatchObject({
      where: 'Last at Food plot stand, 2:48 PM',
      when: 'Overdue · due at Camp, site 14 by 6:30 PM',
    });
    expect(personLine(sam({ late: late(SEARCH) }), PM_9_40).when).toBe(
      '3 hours overdue · due at Camp, site 14 by 6:30 PM',
    );
    expect(personLine(sam({ late: late(SEARCH) }), at('28T05:00')).when).toMatch(/^5 hours overdue/);
    const heading = sam({ state: 'leaving', place: place('Camp, site 14', 10), late: late() });
    expect(personLine(heading, PM_7_40).where).toBe('Was heading to Camp, site 14, 2:48 PM');
  });

  it('someone who never checked in can be overdue for home', () => {
    const home = late(null, { what: 'home', place: HOME_PLACE });
    const never = status(SAM, { state: null, since: null, late: home });
    expect(personLine(never, PM_7_40)).toMatchObject({
      where: 'Hasn’t checked in yet',
      when: 'Overdue · due home by 6:30 PM',
    });
    const trip = samTrip({ now: [never] });
    expect([isPastTime(never, PM_7_40), isOut(trip, SAM.id), begun(trip)]).toEqual([true, true, true]);
  });

  it('someone who didn’t go isn’t out', () => {
    const stayed = status(SAM, { state: 'not_going', since: '2026-12-27T23:40:00.000Z' });
    expect(personLine(stayed, PM_7_40)).toMatchObject({ where: 'Didn’t go', when: '6:40 PM' });
    expect(isOut(samTrip({ now: [stayed] }), SAM.id)).toBe(false);
  });
});

describe('what the others need', () => {
  const words = (over: Partial<TripStatusDto> = {}, search = SEARCH) =>
    searchWords(person(SAM), sam({ late: late(search), ...over }), plans, PM_9_40);

  it('the last word, the vehicle, and the county for 911', () => {
    const vehicle = { place: place('Gate 4', 11), spot: null, note: '', since: '2026-12-27T19:31:00.000Z' };
    expect(words({ vehicle })).toEqual({
      said: 'Sam said back at Camp, site 14 by 6:30 PM. We asked at 6:30 PM and 7:30 PM and got no answer.',
      last: {
        title: 'Last check-in: Food plot stand',
        about: '2:48 PM · in Lake Seminole WMA · Sam’s phone at 2:48 PM is the red dot on the map',
      },
      vehicle: { title: 'Vehicle: Gate 4', about: 'White Ford F-150, tag ABC 1234 · since 2:31 PM' },
      where: 'Seminole County, Georgia',
    });
  });

  it('outside Georgia: coordinates, from the phone, else the pin; nothing is made up without either', () => {
    expect(words({}, { ...SEARCH, counties: [] })?.where).toBe('30.76120, -84.87010');
    expect(words({}, { ...SEARCH, counties: [], phone: null })?.where).toBe('30.75000, -84.85000');
    expect(words({ place: place('The church', null) }, { ...SEARCH, counties: [], phone: null })?.where).toBeNull();
  });

  it('says when nobody knows where they are', () => {
    const none = { ...SEARCH, phone: null, contact: { phone: '', vehicle: '', tag: '' } };
    expect(words({ state: null, since: null, place: null }, none)).toMatchObject({
      last: { title: 'Sam hasn’t checked in on this trip', about: null },
      vehicle: null,
    });
    const heard = { by: DALE, name: 'Dale', at: '2026-12-27T21:00:00.000Z' };
    expect(words({ state: 'out', place: null, since: heard.at, heard }, none)?.last).toEqual({
      title: 'Dale heard from Sam at 4:00 PM',
      about: 'Sam never said where',
    });
  });

  it('a private spot stays one', () => {
    const hidden = place('', null, { kind: 'private', name: null });
    expect(words({ place: hidden })?.last.title).toBe('Last check-in: a private spot in Lake Seminole WMA');
  });

  it('there is nothing before the others are told', () => {
    expect(searchWords(person(SAM), sam({ late: late() }), plans, PM_7_40)).toBeNull();
    const trip = (now: TripStatusDto[]): TripDto => samTrip({ now });
    expect(lastPhones(trip([sam({ late: late() })]), PM_7_40)).toEqual([]);
    expect(lastPhones(trip([sam({ late: late(SEARCH) })]), PM_9_40)).toEqual([
      { id: SAM.id, lat: 30.7612, lon: -84.8701, label: 'Sam’s phone, 2:48 PM' },
    ]);
  });

  it('includes Last online when present at 3 hours overdue', () => {
    const withOnline = { ...SEARCH, last_online_at: '2026-12-27T20:26:00.000Z' };
    expect(searchWords(person(SAM), sam({ late: late(withOnline) }), plans, PM_9_40)?.last.about).toContain(
      'Last online 3:26 PM',
    );
  });
});

describe('hearing from someone', () => {
  it('shows the sentence everyone will read', () => {
    const from = { name: SAM.name, toHome: false, by: { member: DALE.name } };
    const by = at('28T03:30');
    expect(heardSentence(from, 'out', by, PM_9_40)).toBe('Dale says Sam is OK. Back by 10:30 PM.');
    expect(heardSentence(from, 'home', null, PM_9_40)).toBe('Dale says Sam is home safe.');
    expect(heardSentence({ ...from, toHome: true }, 'out', by, PM_9_40)).toBe('Dale says Sam is OK. Home by 10:30 PM.');
    // Whoever follows from home is called what Sam called them, whole.
    const aunt = { ...from, by: { follower: 'Aunt Jo' } };
    expect(heardSentence(aunt, 'home', null, PM_9_40)).toBe('Aunt Jo says Sam is home safe.');
  });
});

describe('the home-by field', () => {
  it('is Georgia’s time, whatever the phone thinks', () => {
    const home = at('31T01:00');
    expect(toMomentField(home)).toBe('2026-12-30T20:00');
    expect(fromMomentField('2026-12-30T20:00')).toEqual(home);
    // Summer time.
    expect(fromMomentField('2026-10-30T20:00')?.toISOString()).toBe('2026-10-31T00:00:00.000Z');
    expect(fromMomentField('')).toBeNull();
  });
});
