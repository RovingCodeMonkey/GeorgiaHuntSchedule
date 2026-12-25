import { describe, expect, it } from 'vitest';
import {
  homeTokenHash,
  homeTokenOf,
  newHomeToken,
  phoneHomeMove,
  PHONE_SURE_AFTER_MS,
} from '../../src/domain/home-shortcut.js';
import { DUE_STEP, HOME_PLACE, type DueStep, type TripDueState } from '../../src/domain/trip-due.js';
import { tripSentence, type TripEventState } from '../../src/domain/trip-events.js';

const HOUR = 60 * 60_000;
const START = Date.parse('2026-12-27T12:00:00Z');
const NOW = new Date(START + 10 * HOUR);
const sam = { id: 'sam', name: 'Sam Carter', image: null };
let nextId = 1;
/** `hours` after the start of the day; it is 10 now. */
const event = (kind: string, hours: number, over: Partial<TripEventState> = {}): TripEventState => {
  const at = new Date(START + hours * HOUR).toISOString();
  return {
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
  };
};
const due = (step: DueStep, over: Partial<TripDueState> = {}): TripDueState => ({
  id: 1,
  userId: 'sam',
  what: 'back',
  at: new Date(START + 9 * HOUR).toISOString(),
  setAt: new Date(START).toISOString(),
  step,
  nextAt: null,
  nonce: 'nonce',
  askedAt: null,
  overdueAt: null,
  toldAt: null,
  ...over,
});

describe('the key a phone calls with', () => {
  it('is random, and read back from the header it comes in', () => {
    const token = newHomeToken();
    expect(token).toMatch(/^gahome_[\w-]{43}$/);
    expect(newHomeToken()).not.toBe(token);
    expect(homeTokenOf(`Bearer ${token}`)).toBe(token);
    // Typed on a phone: another case, and a space at the end.
    expect(homeTokenOf(`bearer  ${token} `)).toBe(token);
    expect(homeTokenHash(token)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('is nothing else', () => {
    const token = newHomeToken();
    for (const header of [
      undefined,
      '',
      token,
      `Basic ${token}`,
      `Bearer ${token}x`,
      'Bearer gahome_',
      `Bearer x${token}`,
    ]) {
      expect(homeTokenOf(header), String(header)).toBeNull();
    }
  });
});

describe('phoneHomeMove', () => {
  it('means nothing for someone who isn’t out', () => {
    // They never checked in: a phone at home the evening before says nothing.
    expect(phoneHomeMove([], null, NOW)).toBeNull();
    expect(phoneHomeMove([event('arrived', 1), event('home', 9)], null, NOW)).toBeNull();
    expect(phoneHomeMove([event('not_going', 1)], null, NOW)).toBeNull();
    // Their only check-in was taken back.
    expect(phoneHomeMove([event('arrived', 1, { removed: true })], null, NOW)).toBeNull();
  });

  it('is home safe for someone who has been somewhere, or said they were heading home', () => {
    expect(phoneHomeMove([event('leaving', 9.5), event('arrived', 9.9)], null, NOW)).toBe('home');
    expect(phoneHomeMove([event('leaving', 9.9, { place: HOME_PLACE })], null, NOW)).toBe('home');
    expect(phoneHomeMove([event('out', 2)], null, NOW)).toBe('home');
  });

  it('asks when they only just left, until that was 2 hours ago', () => {
    const left = event('leaving', 10 - PHONE_SURE_AFTER_MS / HOUR + 0.1);
    expect(phoneHomeMove([left], null, NOW)).toBe('ask');
    expect(phoneHomeMove([left], null, new Date(NOW.getTime() + 0.1 * HOUR))).toBe('home');
    // An arrival before they were last home isn't one of this time out.
    expect(phoneHomeMove([event('arrived', 1), event('home', 5), left], null, NOW)).toBe('ask');
    // "Leaving" said again doesn't start the 2 hours again.
    expect(phoneHomeMove([event('leaving', 6), event('leaving', 9.9)], null, NOW)).toBe('home');
  });

  it('answers for them once their time has passed, also when the others were told', () => {
    for (const step of [DUE_STEP.asked, DUE_STEP.overdue, DUE_STEP.told] as const) {
      expect(phoneHomeMove([event('arrived', 2)], due(step), NOW)).toBe('home');
      // Gone for less than 2 hours, but they said that they would be back by now.
      expect(phoneHomeMove([event('leaving', 9)], due(step), NOW)).toBe('home');
      // They never checked in, but said when they would be home.
      expect(phoneHomeMove([], due(step, { what: 'home' }), NOW)).toBe('home');
    }
    expect(phoneHomeMove([event('leaving', 9)], due(DUE_STEP.waiting), NOW)).toBe('ask');
    expect(phoneHomeMove([], due(DUE_STEP.waiting, { what: 'home' }), NOW)).toBeNull();
  });
});

describe('the lines a phone writes', () => {
  const line = (kind: string, byPhone = false) => ({
    about: sam,
    by: sam,
    follower: null,
    kind,
    place: null,
    from: null,
    backBy: null,
    byPhone,
  });
  const clock = (iso: string) => iso;

  it('say that nobody tapped', () => {
    expect(tripSentence(line('home', true), clock)).toBe('Sam is home safe, noticed by Sam’s phone.');
    expect(tripSentence(line('home'), clock)).toBe('Sam is home safe.');
    expect(tripSentence(line('phone_wrong'), clock)).toBe('Sam isn’t home yet. Sam’s phone said so too early.');
  });
});
