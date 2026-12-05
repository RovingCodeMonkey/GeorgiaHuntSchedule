import { describe, expect, it } from 'vitest';
import { onceADay } from '../../../src/http/once-a-day.js';
import { memoryStores } from '../../helpers/stores.js';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

describe('LimitStore', () => {
  it('counts hits in a sliding window, per key, and says how long to wait', async () => {
    const { limits } = memoryStores();
    const t = 10 * DAY;
    expect(await limits.hit('k', 2, HOUR, t)).toBe(0);
    expect(await limits.hit('k', 2, HOUR, t + 10 * 60_000)).toBe(0);
    expect(await limits.hit('k', 2, HOUR, t + 20 * 60_000)).toBe(40 * 60_000);
    expect(await limits.hit('other', 2, HOUR, t + 20 * 60_000)).toBe(0);
    // The refused hit wasn't counted: once the first leaves the window, one more fits.
    expect(await limits.hit('k', 2, HOUR, t + HOUR)).toBe(0);
    expect(await limits.hit('k', 2, HOUR, t + HOUR)).toBe(10 * 60_000);
  });

  it('keeps a 30-day count beside a daily one', async () => {
    const { limits } = memoryStores();
    let t = 100 * DAY;
    for (let day = 0; day < 4; day++, t += DAY) {
      expect(await limits.hit('day:u', 5, DAY, t)).toBe(0);
      expect(await limits.hit('month:u', 4, 30 * DAY, t)).toBe(0);
    }
    expect(await limits.hit('day:u', 5, DAY, t)).toBe(0);
    expect(await limits.hit('month:u', 4, 30 * DAY, t)).toBeGreaterThan(25 * DAY);
  });

  it('lets a notice go once a day per key', async () => {
    const stores = memoryStores();
    const t = 50 * DAY;
    expect(await onceADay(stores, 'request:a:b', t)).toBe(true);
    expect(await onceADay(stores, 'request:a:b', t + HOUR)).toBe(false);
    expect(await onceADay(stores, 'request:a:c', t + HOUR)).toBe(true);
    expect(await onceADay(stores, 'request:a:b', t + DAY)).toBe(true);
  });
});
