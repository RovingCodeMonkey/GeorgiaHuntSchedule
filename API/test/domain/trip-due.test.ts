import { describe, expect, it } from 'vitest';
import { linkKeys, newNonce } from '../../src/domain/link-keys.js';
import { dueOf, DUE_STEP, keepsDue, nextStep, retryAt, tellsAt, type DueStep } from '../../src/domain/trip-due.js';
import { HOME_PLACE } from '../../src/domain/trip-due.js';
import {
  countyWords,
  easternMoment,
  nameList,
  phoneWords,
  statusOf,
  tripClock,
  tripMoment,
  type TripEventState,
} from '../../src/domain/trip-events.js';
import { remindsToday, retryNoticeAt } from '../../src/domain/trip-notices.js';
import { movedHomeBy } from '../../src/domain/trips.js';

const HOUR = 60 * 60_000;
const sam = { id: 'sam', name: 'Sam Carter', image: null };
let nextId = 1;
const event = (kind: string, at: string, over: Partial<TripEventState> = {}): TripEventState => ({
  id: nextId++,
  about: sam,
  by: sam,
  follower: null,
  kind,
  byPhone: false,
  place: null,
  note: '',
  backBy: null,
  at,
  createdAt: at,
  rev: 1,
  removed: false,
  ...over,
});

const NOON = '2026-12-27T17:00:00.000Z';
const SIX = '2026-12-27T23:00:00.000Z';
const NINE = '2026-12-28T02:00:00.000Z';

describe('what is watched', () => {
  it('is the earlier of the time to be back and the time to be home, until they are home', () => {
    const arrived = statusOf([event('arrived', NOON, { backBy: SIX })]);
    expect(dueOf(arrived, null)).toEqual({ what: 'back', at: SIX });
    expect(dueOf(arrived, NINE)).toEqual({ what: 'back', at: SIX });
    expect(dueOf(statusOf([event('arrived', NOON, { backBy: NINE })]), SIX)).toEqual({ what: 'home', at: SIX });
    expect(dueOf(null, SIX)).toEqual({ what: 'home', at: SIX });
    expect(dueOf(null, null)).toBeNull();
    for (const kind of ['home', 'not_going']) expect(dueOf(statusOf([event(kind, NOON)]), NINE)).toBeNull();
  });

  it('is for home when they said they were heading home', () => {
    const leaving = statusOf([event('leaving', NOON, { place: HOME_PLACE, backBy: SIX })]);
    expect(dueOf(leaving, null)).toEqual({ what: 'home', at: SIX });
  });

  it('forgets a time to be home that had passed when they were last heard from', () => {
    expect(dueOf(statusOf([event('arrived', NINE)]), SIX)).toBeNull();
  });
});

describe('what a new word does to an alarm', () => {
  const asked = { what: 'back', at: SIX, step: DUE_STEP.asked } as const;
  const now = new Date(Date.parse(SIX) + 30 * 60_000).toISOString();

  const sooner = new Date(Date.parse(SIX) - HOUR).toISOString();
  const word = (at: string, backBy: string | null = null, safe = false) => ({ at, backBy, safe });

  it('goes on when a check-in from before the time arrives late, and gives no later time', () => {
    expect(keepsDue(asked, { what: 'back', at: sooner }, word(sooner, sooner), now)).toBe(true);
    expect(keepsDue(asked, { what: 'back', at: NINE }, word(sooner, NINE), now)).toBe(false);
    // With no time at all, or only the one to be home that was there before.
    expect(keepsDue(asked, null, word(sooner), now)).toBe(true);
    expect(keepsDue(asked, { what: 'home', at: NINE }, word(sooner), now)).toBe(true);
  });

  it('is over with a word from after the time, or one that says they were safe', () => {
    expect(keepsDue(asked, null, word(now), now)).toBe(false);
    expect(keepsDue(asked, null, word(sooner, null, true), now)).toBe(false);
  });

  it('is none before they are asked: a new word simply counts', () => {
    expect(keepsDue({ ...asked, step: DUE_STEP.waiting }, null, word(sooner), sooner)).toBe(false);
  });
});

describe('a trip that moves', () => {
  // 8 PM on Sunday, Dec 27.
  const home = '2026-12-28T01:00:00.000Z';
  const friday = new Date('2026-12-25T17:00:00Z');

  it('takes a time to be home along, at the same hour', () => {
    const next = { from: '2027-01-02', to: '2027-01-03' };
    expect(movedHomeBy(home, '2026-12-27', next, friday)).toBe('2027-01-04T01:00:00.000Z');
    const sooner = { from: '2026-12-26', to: '2026-12-26' };
    expect(movedHomeBy(home, '2026-12-27', sooner, friday)).toBe('2026-12-27T01:00:00.000Z');
    // Over the night the clock changes (Mar 14, 2027) it is still 8 PM.
    const march = { from: '2027-03-13', to: '2027-03-14' };
    expect(movedHomeBy(home, '2026-12-27', march, friday)).toBe('2027-03-15T00:00:00.000Z');
  });

  it('leaves it alone once the trip is under way: nothing puts off a time by the way', () => {
    expect(movedHomeBy(home, '2026-12-27', { from: '2026-12-25', to: '2026-12-29' }, friday)).toBe(home);
  });
});

describe('the steps', () => {
  const at = (ms: number) => new Date(Date.parse(SIX) + ms);
  const due = (step: DueStep, nextAt: string | null, setAt = NOON) => ({ at: SIX, step, nextAt, setAt });

  it('asks at the time, again after an hour, and tells the others 2 hours later', () => {
    expect(nextStep(due(DUE_STEP.waiting, SIX), at(-1))).toBeNull();
    const first = nextStep(due(DUE_STEP.waiting, SIX), at(0));
    expect(first).toEqual({ step: DUE_STEP.asked, nextAt: at(HOUR).toISOString(), late: false });
    const second = nextStep(due(DUE_STEP.asked, at(HOUR).toISOString()), at(HOUR));
    expect(second).toEqual({ step: DUE_STEP.overdue, nextAt: at(3 * HOUR).toISOString(), late: false });
    const third = nextStep(due(DUE_STEP.overdue, at(3 * HOUR).toISOString()), at(3 * HOUR));
    expect(third).toEqual({ step: DUE_STEP.told, nextAt: null, late: false });
    expect(nextStep(due(DUE_STEP.told, null), at(9 * HOUR))).toBeNull();
  });

  it('after an outage skips no question: the next one counts from when this one really went', () => {
    const back = at(5 * HOUR);
    expect(nextStep(due(DUE_STEP.waiting, SIX), back)).toEqual({
      step: DUE_STEP.asked,
      nextAt: at(6 * HOUR).toISOString(),
      late: true,
    });
    // A time that arrived late itself (no signal) is no outage.
    expect(nextStep(due(DUE_STEP.waiting, SIX, back.toISOString()), back)?.late).toBe(false);
  });

  it('knows when the others are told', () => {
    expect(tellsAt(due(DUE_STEP.waiting, SIX))).toBe(at(3 * HOUR).toISOString());
    expect(tellsAt(due(DUE_STEP.asked, at(HOUR).toISOString()))).toBe(at(3 * HOUR).toISOString());
    expect(tellsAt(due(DUE_STEP.overdue, at(3 * HOUR).toISOString()))).toBe(at(3 * HOUR).toISOString());
    expect(tellsAt(due(DUE_STEP.told, null))).toBeNull();
  });

  it('keeps three real hours through a night the clock changes', () => {
    // Nov 1, 2026: 1:30 AM comes twice. Due at 11:30 PM the evening before.
    const late = easternMoment('2026-10-31', 23 * 60 + 30);
    const told = tellsAt({ step: DUE_STEP.waiting, nextAt: late.toISOString() }) ?? '';
    expect(Date.parse(told) - late.getTime()).toBe(3 * HOUR);
    expect(tripClock(told, new Date(told))).toBe('1:30 AM');
  });

  it('tries a row that fails again after 1 to 15 minutes', () => {
    expect([0, 1, 2, 3, 4, 9].map((n) => (Date.parse(retryAt(n, at(0))) - at(0).getTime()) / 60_000)).toEqual([
      1, 2, 4, 8, 15, 15,
    ]);
  });
});

describe('a notice that failed', () => {
  it('is tried after 1, 5 and 15 minutes, then hourly, and given up after a day', () => {
    const minutes = (failures: number, now = new Date(NOON)) => {
      const next = retryNoticeAt(failures, NOON, now);
      return next && (Date.parse(next) - now.getTime()) / 60_000;
    };
    expect([1, 2, 3, 4, 20].map((n) => minutes(n))).toEqual([1, 5, 15, 60, 60]);
    expect(minutes(24, new Date(Date.parse(NOON) + 24 * HOUR))).toBeNull();
  });
});

describe('reminders that someone isn’t marked home', () => {
  it('go for three days, then weekly for two months', () => {
    const days: string[] = [];
    for (let n = 0; n < 90; n++) {
      const day = new Date(Date.UTC(2026, 11, 27 + n)).toISOString().slice(0, 10);
      if (remindsToday('2026-12-27', day)) days.push(day);
    }
    expect(days.slice(0, 5)).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2027-01-06', '2027-01-13']);
    expect(days).toHaveLength(3 + 8);
    expect(days.at(-1)).toBe('2027-02-24');
  });
});

describe('link keys', () => {
  const old = { secret: 'old-secret-old-secret-old-secret-1234', secrets: [] };
  const keys = linkKeys(old);

  it('hold for one row and one question only', () => {
    const nonce = newNonce();
    const key = keys.sign('answer', 12, nonce);
    expect(keys.idOf(key)).toBe(12);
    expect(keys.verify('answer', key, nonce)).toBe(true);
    expect(keys.verify('answer', key, newNonce())).toBe(false);
    expect(keys.verify('answer', key.replace('12.', '13.'), nonce)).toBe(false);
    for (const bad of ['', '12', '12.', `12.${'a'.repeat(43)}`, `x.${key}`, `${key}a`]) {
      expect(keys.verify('answer', bad, nonce), bad).toBe(false);
    }
  });

  it('go on working after the secret changes, and not with another one', () => {
    const nonce = newNonce();
    const key = keys.sign('answer', 1, nonce);
    const added = { secret: old.secret, secrets: [{ value: 'new-secret-new-secret-new-secret-1234' }] };
    expect(linkKeys(added).verify('answer', key, nonce)).toBe(true);
    expect(keys.verify('answer', linkKeys(added).sign('answer', 1, nonce), nonce)).toBe(false);
  });
});

describe('words', () => {
  it('names people, phones and counties', () => {
    expect([nameList(['Dale']), nameList(['Dale', 'Marcus']), nameList(['Dale', 'Marcus', 'Ivy'])]).toEqual([
      'Dale',
      'Dale and Marcus',
      'Dale, Marcus and Ivy',
    ]);
    expect(nameList(['Dale', 'Marcus', 'Ivy', 'Ned'])).toBe('Dale, Marcus and 2 others');
    expect(phoneWords('+14045550142')).toBe('(404) 555-0142');
    expect(phoneWords('+4915112345678')).toBe('+4915112345678');
    expect([countyWords([]), countyWords(['Seminole']), countyWords(['Decatur', 'Seminole'])]).toEqual([
      '',
      'Seminole County',
      'Decatur or Seminole County',
    ]);
  });

  it('gives the day beside every time in an email', () => {
    expect(tripMoment(SIX, new Date(NOON))).toBe('6:00 PM today (Sun, Dec 27)');
    expect(tripMoment(SIX, new Date(Date.parse(NINE) + 24 * HOUR))).toBe('6:00 PM on Sun, Dec 27');
  });
});
