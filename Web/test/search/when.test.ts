import { describe, expect, it } from 'vitest';
import { dateWindow, resolveWhen, todayIso, whenChipLabel, windowLabel } from '../../src/search/when';

describe('resolveWhen', () => {
  it('uses the URL choice, else picked dates, else "now" on the latest year and "any" on older ones', () => {
    expect(resolveWhen({ when: 'weekend' }, false)).toBe('weekend');
    expect(resolveWhen({ start_date: '2026-10-01' }, true)).toBe('dates');
    expect(resolveWhen({}, true)).toBe('now');
    expect(resolveWhen({}, false)).toBe('any');
  });

  it('is "any" on the latest year’s public side while no season is open, unless the URL says otherwise', () => {
    expect(resolveWhen({}, true, 'ended')).toBe('any');
    expect(resolveWhen({}, true, 'before')).toBe('any');
    expect(resolveWhen({}, true, 'in')).toBe('now');
    expect(resolveWhen({}, true, null)).toBe('now');
    expect(resolveWhen({ when: 'now' }, true, 'ended')).toBe('now');
    expect(resolveWhen({ scope: 'statewide' }, true, 'ended')).toBe('now');
  });
});

describe('dateWindow', () => {
  it('"this weekend" is the coming Saturday and Sunday, or what is left of it', () => {
    expect(dateWindow('weekend', '2026-12-01')).toEqual({ start: '2026-12-05', end: '2026-12-06' }); // Tue
    expect(dateWindow('weekend', '2026-12-04')).toEqual({ start: '2026-12-05', end: '2026-12-06' }); // Fri
    expect(dateWindow('weekend', '2026-12-05')).toEqual({ start: '2026-12-05', end: '2026-12-06' }); // Sat
    expect(dateWindow('weekend', '2026-12-06')).toEqual({ start: '2026-12-06', end: '2026-12-06' }); // Sun
    expect(dateWindow('weekend', '2026-12-31')).toEqual({ start: '2027-01-02', end: '2027-01-03' }); // over New Year
  });

  it('"now" is today, "open soon" runs 14 days past today, "any" has no dates', () => {
    expect(dateWindow('now', '2026-12-01')).toEqual({ start: '2026-12-01', end: '2026-12-01' });
    expect(dateWindow('soon', '2026-12-28')).toEqual({ start: '2026-12-28', end: '2027-01-11' }); // over New Year
    expect(dateWindow('any', '2026-12-01')).toEqual({});
  });

  it('picked dates may leave either end open', () => {
    expect(dateWindow('dates', '2026-12-01', { start_date: '2026-10-01' })).toEqual({ start: '2026-10-01' });
    expect(dateWindow('dates', '2026-12-01', { end_date: '2026-10-31' })).toEqual({ end: '2026-10-31' });
    expect(dateWindow('dates', '2026-12-01', {})).toEqual({});
  });
});

describe('labels', () => {
  it('describes the dates in plain English', () => {
    expect(windowLabel({ start: '2026-12-01', end: '2026-12-01' })).toBe('Tue, Dec 1');
    expect(windowLabel({ start: '2026-12-05', end: '2026-12-06' })).toBe('Sat, Dec 5 – Sun, Dec 6');
    expect(windowLabel({ start: '2026-10-01' })).toBe('From Oct 1, 2026');
    expect(whenChipLabel('dates', { start: '2026-10-01' })).toBe('Open from Oct 1, 2026');
    expect(whenChipLabel('now', {})).toBe('Open now');
    expect(whenChipLabel('soon', { start: '2026-12-01', end: '2026-12-15' })).toBe('Open in the next 14 days');
    expect(whenChipLabel('any', {})).toBeNull();
  });

  it('uses the local calendar date, not UTC', () => {
    // 11 pm local time is still "today" locally, whatever the UTC date.
    expect(todayIso(new Date(2026, 11, 1, 23, 30))).toBe('2026-12-01');
  });
});
