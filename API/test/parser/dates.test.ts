import { describe, expect, it } from 'vitest';
import { parseDateList } from '../../src/parser/dates.js';

const fmt = (text: string) =>
  parseDateList(text).ranges.map((r) => `${r.start.month}/${r.start.day}-${r.end.month}/${r.end.day}`);

describe('parseDateList', () => {
  it.each([
    ['Sept. 12-Oct. 18', ['9/12-10/18']],
    ['Sept. 12, 2026 - Oct. 9, 2026', ['9/12-10/9']],
    ['Mar. 20-21, 2027', ['3/20-3/21']],
    [
      'Sept. 5-27, Oct 10-25, Nov. 14-15, Nov. 21 - Dec. 6, Dec 12 - Jan 31',
      ['9/5-9/27', '10/10-10/25', '11/14-11/15', '11/21-12/6', '12/12-1/31'],
    ],
    ['Oct. 24-25, Nov. 25-29, Dec. 15-20', ['10/24-10/25', '11/25-11/29', '12/15-12/20']],
    ['Nov. 5-7, 19-21', ['11/5-11/7', '11/19-11/21']],
    ['Dec. 19-Jan. 31', ['12/19-1/31']],
    ['Sept. 5', ['9/5-9/5']],
    ['Jan. 2, 6, 9', ['1/2-1/2', '1/6-1/6', '1/9-1/9']],
    ['May 16 - 31', ['5/16-5/31']],
    ['Nov. 15–20, 22–27', ['11/15-11/20', '11/22-11/27']],
    ['Sept. 12-17, 21-30, Oct.4-9, Dec. 13-Jan. 10', ['9/12-9/17', '9/21-9/30', '10/4-10/9', '12/13-1/10']],
    ['Sept. 12-23 Sept. 27-Oct. 12', ['9/12-9/23', '9/27-10/12']],
    ['April 10-May 15', ['4/10-5/15']],
    ['Nov. 21-Nov. 29', ['11/21-11/29']],
  ])('%s', (input, expected) => {
    expect(fmt(input)).toEqual(expected);
  });

  it('reads a month whose point stands before the day ("Jan .12")', () => {
    expect(fmt('Sept. 14-Jan .12; archery only.')).toEqual(['9/14-1/12']);
  });

  it('ignores numbers that are not part of a month-led list', () => {
    expect(fmt('Bag limit 2/person or 5/party Dog/Bear: Oct. 3-11')).toEqual(['10/3-10/11']);
    expect(fmt('Hunt is 12:00 p.m. -7:00 p.m.')).toEqual([]);
  });

  it('returns the non-date remainder as notes', () => {
    expect(parseDateList('May 16-31. Feral hogs may be hunted with dogs.').remainder).toBe(
      'Feral hogs may be hunted with dogs.',
    );
    expect(parseDateList('State Seasons').remainder).toBe('State Seasons');
  });

  it('treats a month word without a day as text (no infinite loop)', () => {
    expect(fmt('Feral hogs may be hunted. Mar. 1-May 31')).toEqual(['3/1-5/31']);
  });

  it('drops impossible calendar dates', () => {
    expect(fmt('Feb. 30')).toEqual([]);
  });
});
