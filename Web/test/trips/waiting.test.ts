/** A check-in that waits on the phone, and a trip opened from the phone's copy: the pure rules. */
import type { TripDto } from '@ga-hunts/api/rpc';
import { describe, expect, it } from 'vitest';
import { noSignalWords } from '../../src/trips/core/checkIn';
import { followNow } from '../../src/trips/core/follow';
import {
  copyIsOver,
  messageKeptUntil,
  poorSignal,
  savedList,
  shownFor,
  shownForAnswer,
  stillExpected,
  tripNowOf,
  waitingFor,
  waitingLine,
  withWaiting,
  type SavedTrip,
} from '../../src/trips/core/waiting';
import { requestFor, secondTry, waitedTooLong, type WaitingCheckIn } from '../../src/trips/core/waitingItem';
import { DALE, followed, follower, MARCUS, person, pinPlan, place, question, SAM, samTrip, status } from '../msw/trips';

/** Sunday, Dec 27, 6:12 PM in Georgia. */
const NOW = new Date('2026-12-27T23:12:00Z');
const TAPPED = '2026-12-27T23:10:00.000Z';

const camp = pinPlan(10);

function trip(over: Partial<TripDto> = {}): TripDto {
  const base = samTrip();
  return { ...base, people: [base.me, person(DALE)], plans: [...base.plans, camp], ...over };
}

function item(over: Partial<WaitingCheckIn> = {}): WaitingCheckIn {
  return {
    client_id: 'tap-00001',
    user_id: SAM.id,
    trip_id: 5,
    at: TAPPED,
    said: { draft: { what: 'arrived', where: { item_id: 10 } } },
    shown: { state: 'arrived', place: place('Camp, site 14', 10), back_by: null },
    phone: null,
    tried: false,
    by_itself: false,
    refused: null,
    ...over,
  };
}

const answer = (said: 'back' | 'later' | 'not_going', home = false): WaitingCheckIn =>
  item({ said: { answer: said, home } });

describe('the request a waiting check-in becomes', () => {
  const phone = { lat: 30.7612, lon: -84.8701, accuracy_m: 12, at: TAPPED };

  it('has the time of the tap, the time it goes, and where the phone was', () => {
    expect(requestFor(item({ phone }), NOW)).toEqual({
      path: 'check-ins',
      body: {
        what: 'arrived',
        where: { item_id: 10 },
        client_id: 'tap-00001',
        at: TAPPED,
        sent_at: '2026-12-27T23:12:00.000Z',
        phone,
      },
    });
  });

  it('never says where the phone was once its person is home, or with an answer', () => {
    expect(requestFor(item({ said: { draft: { what: 'home' } }, phone }), NOW).body).not.toHaveProperty('phone');
    const { path, body } = requestFor({ ...answer('back'), phone }, NOW);
    expect(path).toBe('due');
    expect(body).toEqual({ client_id: 'tap-00001', at: TAPPED, sent_at: '2026-12-27T23:12:00.000Z', answer: 'back' });
  });
});

describe('when the site refuses one that waited', () => {
  it('a pin taken off the trip meanwhile: that they are OK goes all the same, without its name', () => {
    const next = secondTry(item({ said: { draft: { what: 'arrived', where: { item_id: 10 }, note: 'Fine' } } }), 404);
    expect(next?.said).toEqual({
      draft: { what: 'arrived', where: { words: 'a pin no longer on the trip' }, note: 'Fine' },
    });
    expect(next?.client_id).toBe('tap-00001');
  });

  it('a vehicle’s pin that is gone is left out, and the place stays', () => {
    const draft = { what: 'arrived', where: { words: 'The church' }, vehicle: { item_id: 11 } } as const;
    expect(secondTry(item({ said: { draft } }), 404)?.said).toEqual({
      draft: { what: 'arrived', where: { words: 'The church' } },
    });
  });

  it('“I’m back” to a question someone else closed becomes a check-in', () => {
    expect(secondTry(answer('back'), 409)?.said).toEqual({
      draft: { what: 'arrived', where: { words: 'Camp, site 14' } },
    });
    expect(secondTry(answer('back', true), 409)?.said).toEqual({ draft: { what: 'home' } });
  });

  it('nothing else is tried again', () => {
    expect(secondTry(answer('later'), 409)).toBeNull();
    expect(secondTry(answer('back'), 404)).toBeNull();
    expect(secondTry(item(), 400)).toBeNull();
    expect(secondTry(item({ said: { draft: { what: 'home' } } }), 404)).toBeNull();
  });

  it('is given up a month after its tap', () => {
    expect(waitedTooLong(item(), NOW)).toBe(false);
    expect(waitedTooLong(item(), new Date('2027-01-27T23:12:00Z'))).toBe(true);
  });

  it('a message goes with its trip’s copy, a week after the trip; a check-in waits on', () => {
    // The trip's last day is Dec 30.
    const until = messageKeptUntil(trip(), NOW);
    expect(until).toBe('2027-01-07T00:00:00.000Z');
    const message = item({ said: { message: 'At the truck' }, until });
    expect(waitedTooLong(message, new Date('2027-01-06T17:00:00Z'))).toBe(false);
    expect(waitedTooLong(message, new Date('2027-01-07T17:00:00Z'))).toBe(true);
    expect(waitedTooLong(item(), new Date('2027-01-07T17:00:00Z'))).toBe(false);
    // Never more than a month after it was written, however far away the trip is.
    const nextYear = messageKeptUntil(
      trip({ from: '2027-11-01', to: '2027-11-05', me: { ...trip().me, to: null } }),
      NOW,
    );
    expect(nextYear).toBe('2027-11-13T00:00:00.000Z');
    const early = item({ said: { message: 'I bring the stove' }, until: nextYear });
    expect(waitedTooLong(early, new Date('2027-01-20T12:00:00Z'))).toBe(false);
    expect(waitedTooLong(early, new Date('2027-01-27T23:12:00Z'))).toBe(true);
    // Written after that it has a day; a week for someone still out.
    const late = new Date('2027-01-20T12:00:00Z');
    expect(messageKeptUntil(trip(), late)).toBe('2027-01-21T12:00:00.000Z');
    expect(messageKeptUntil(trip({ now: [status(SAM)] }), late)).toBe('2027-01-27T12:00:00.000Z');
  });
});

describe('what a check-in makes of the user’s status', () => {
  it('names a pin, words or home, with the time to be back', () => {
    const back = '2026-12-28T01:00:00.000Z';
    expect(shownFor(trip(), { what: 'leaving', where: { item_id: 10 }, back_by: back })).toEqual({
      state: 'leaving',
      place: { kind: 'plan', item_id: 10, name: 'Camp, site 14', area: camp.public_land?.name ?? null },
      back_by: back,
    });
    expect(shownFor(trip(), { what: 'arrived', where: { words: 'The church' } }).place?.name).toBe('The church');
    expect(shownFor(trip(), { what: 'home' })).toEqual({ state: 'home', place: null, back_by: null });
  });

  it('an answer: back where they said, home, an hour more, or not going', () => {
    const asked = trip({ question: question({ place: place('Camp, site 14', 10) }), now: [status(SAM)] });
    expect(shownForAnswer(asked, 'back', TAPPED)).toMatchObject({ state: 'arrived', place: { item_id: 10 } });
    expect(shownForAnswer(trip({ question: question({ what: 'home' }) }), 'back', TAPPED).state).toBe('home');
    expect(shownForAnswer(asked, 'later', TAPPED).back_by).toBe('2026-12-28T00:10:00.000Z');
    expect(shownForAnswer(asked, 'not_going', TAPPED).state).toBe('not_going');
  });
});

describe('the page while one waits', () => {
  it('has only this user’s own for this trip, the first tapped first', () => {
    const later = item({ client_id: 'b', at: '2026-12-27T23:11:00.000Z' });
    const others = [item({ client_id: 'c', trip_id: 6 }), item({ client_id: 'd', user_id: DALE.id })];
    expect(waitingFor([later, ...others, item()], trip()).map((w) => w.client_id)).toEqual(['tap-00001', 'b']);
  });

  it('shows this user where they last said, the question gone, and the others as the site has them', () => {
    const dale = status(DALE);
    const shown = withWaiting(trip({ question: question(), now: [status(SAM, { state: 'leaving' }), dale] }), [item()]);
    expect(shown.question).toBeNull();
    expect(shown.now).toHaveLength(2);
    expect(shown.now).toContainEqual(dale);
    expect(shown.now.find((s) => s.user_id === SAM.id)).toMatchObject({
      state: 'arrived',
      since: TAPPED,
      place: { name: 'Camp, site 14' },
    });
  });

  it('leaves the trip alone for one the site refused, and for a newer word the site has', () => {
    const site = trip({ now: [status(SAM, { since: '2026-12-27T23:11:00.000Z' })] });
    expect(withWaiting(site, [item()])).toBe(site);
    const before = trip({ now: [status(SAM)] });
    expect(withWaiting(before, [item({ refused: 'No.' })])).toBe(before);
    expect(withWaiting(before, [])).toBe(before);
  });

  it('an hour more leaves them there since the time they arrived', () => {
    const since = '2026-12-27T19:48:00.000Z';
    const more = { ...answer('later'), shown: { state: 'arrived', place: null, back_by: TAPPED } as const };
    const shown = withWaiting(trip({ now: [status(SAM, { since })] }), [more]);
    expect(shown.now[0]).toMatchObject({ since, back_by: TAPPED });
  });

  it('is one line with the time of the tap', () => {
    expect(waitingLine(item(), NOW)).toBe('At Camp, site 14, tapped 6:10 PM');
    expect(waitingLine(answer('later'), NOW)).toBe('1 more hour, tapped 6:10 PM');
  });
});

describe('what the site still goes by', () => {
  const backBy = '2026-12-27T23:30:00.000Z';

  it('is the time it expects them, and when it tells the others', () => {
    expect(stillExpected(trip({ now: [status(SAM, { back_by: backBy })] }), NOW)).toBe(
      'Until then, the site still expects you by 6:30 PM, and tells the others at 9:30 PM.',
    );
  });

  it('has nobody to tell on a trip alone that nobody follows', () => {
    const alone = { ...trip({ now: [status(SAM, { back_by: backBy })] }), people: [samTrip().me], followers: [] };
    expect(stillExpected(alone, NOW)).toBe('Until then, the site still expects you by 6:30 PM.');
    expect(stillExpected({ ...alone, followers: [follower()] }, NOW)).toContain('tells the others at 9:30 PM');
  });

  it('says the others may know already, 3 hours after the time', () => {
    const late = trip({ now: [status(SAM, { back_by: '2026-12-27T19:00:00.000Z' })] });
    expect(stillExpected(late, NOW)).toBe(
      'Until then, the others may be told that you’re overdue: the site expected you by 2:00 PM.',
    );
  });

  it('is nothing for someone home, or with no time at all', () => {
    expect(stillExpected(trip({ now: [status(SAM, { state: 'home', back_by: backBy })] }), NOW)).toBeNull();
    expect(stillExpected(trip({ now: [status(SAM)], home_by: null }), NOW)).toBeNull();
  });

  it('signal is weak where one waits, or anyone’s came late', () => {
    expect(poorSignal(trip({ now: [status(DALE)] }), [])).toBe(false);
    expect(poorSignal(trip(), [item()])).toBe(true);
    expect(poorSignal(trip({ now: [status(DALE, { received_at: TAPPED })] }), [])).toBe(true);
  });
});

describe('the copy on the phone', () => {
  const saved = (t: TripDto): SavedTrip => ({
    user: { id: SAM.id, name: SAM.name },
    trip: t,
    log: [],
    lands: [],
    at: TAPPED,
  });

  it('lasts until a week after the last day, and as long as its person is out', () => {
    // The last day is Dec 30.
    expect(copyIsOver(trip(), new Date('2027-01-06T17:00:00Z'))).toBe(false);
    expect(copyIsOver(trip(), new Date('2027-01-07T17:00:00Z'))).toBe(true);
    const out = trip({ now: [status(SAM)] });
    expect(copyIsOver(out, new Date('2027-01-20T17:00:00Z'))).toBe(false);
    expect(copyIsOver({ ...out, ended_at: '2026-12-31T00:00:00.000Z' }, new Date('2027-01-20T17:00:00Z'))).toBe(true);
  });

  it('makes the list of trips, by whether they are on', () => {
    const next = trip({ id: 6, name: 'Next week', from: '2027-01-02', to: '2027-01-03' });
    const list = savedList([saved(next), saved(trip({ people: [samTrip().me, person(MARCUS)] }))], NOW);
    expect(list.now.map((t) => t.id)).toEqual([5]);
    expect(list.now[0]).toMatchObject({ people: [SAM, MARCUS], areas: ['Lake Seminole WMA', 'Silver Lake WMA'] });
    expect(list.coming.map((t) => t.name)).toEqual(['Next week']);
    expect([list.past, list.invites, list.following]).toEqual([[], [], []]);
  });

  it('makes the strip while the trip is on, and not once they are home', () => {
    const out = trip({ now: [status(SAM, { place: place('Camp, site 14', 10), back_by: TAPPED })] });
    expect(tripNowOf(out, NOW)).toMatchObject({ id: 5, state: 'arrived', place: 'Camp, site 14', back_by: TAPPED });
    expect(tripNowOf(trip({ now: [status(SAM, { state: 'home' })] }), NOW)).toBeNull();
    expect(tripNowOf(trip(), new Date('2026-12-20T17:00:00Z'))).toBeNull();
  });
});

describe('a word that came late', () => {
  it('says the phone had no signal, by name or as the reader’s own', () => {
    expect(noSignalWords('Dale Hughes', TAPPED, NOW)).toBe('Dale’s phone had no signal until 6:10 PM.');
    expect(noSignalWords(null, TAPPED, NOW)).toBe('Your phone had no signal until 6:10 PM.');
  });

  it('tells the one at home too', () => {
    const { status: now } = followed();
    if (!now) throw new Error('the fixture has a status');
    const late = 'Sam’s phone had no signal until 6:10 PM.';
    expect(followNow(followed({ status: { ...now, received_at: TAPPED } }), NOW).lines).toContain(late);
    expect(followNow(followed({ status: { ...now, state: 'home', received_at: TAPPED } }), NOW).lines).toContain(late);
    expect(followNow(followed(), NOW).lines).not.toContain(late);
  });
});
