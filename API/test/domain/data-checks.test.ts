import { describe, expect, it } from 'vitest';
import { backoffDays, nextCheckTime, sourceBadge, type SourceCheck } from '../../src/domain/data-checks.js';

const check = (over: Partial<SourceCheck> = {}): SourceCheck => ({
  sourceKey: 'cwd',
  probes: {},
  checkedAt: '2026-12-05T08:00:00.000Z',
  changedAt: null,
  lastOkAt: '2026-12-05T08:00:00.000Z',
  failures: 0,
  lastError: null,
  note: null,
  nextCheckAt: '2026-12-06T08:00:00.000Z',
  ...over,
});

describe('sourceBadge', () => {
  it('puts open clashes before loads to review', () => {
    const given = { check: null, expected: null, checked: false };
    expect(sourceBadge({ ...given, staged: 2, openClashes: 3 })).toEqual({
      kind: 'clash',
      label: '3 clashes',
      detail: 'Choose which scores to use',
    });
    expect(sourceBadge({ ...given, staged: 1, openClashes: 1 }).label).toBe('1 clash');
    expect(sourceBadge({ ...given, staged: 1, openClashes: 0 }).kind).toBe('review');
  });

  const base = { staged: 0, check: check(), expected: null, checked: true };

  it('puts loads waiting first, then a failing check, a note, an expected season, up to date', () => {
    expect(sourceBadge({ ...base, staged: 2, check: check({ failures: 5 }) })).toMatchObject({
      kind: 'review',
      label: '2 to review',
    });
    expect(
      sourceBadge({ ...base, check: check({ failures: 3, lastError: 'HTTP 503', note: 'look' }), expected: 'due' }),
    ).toEqual({ kind: 'failing', label: 'Check failing', detail: 'HTTP 503 (last worked 2026-12-05)' });
    expect(sourceBadge({ ...base, check: check({ failures: 2, note: 'look' }) })).toMatchObject({ kind: 'attention' });
    expect(sourceBadge({ ...base, expected: 'The 2025–26 summaries usually appear by June' })).toMatchObject({
      kind: 'expected',
    });
    expect(sourceBadge(base)).toMatchObject({ kind: 'current', label: 'Up to date' });
  });

  it('says whether a source isn’t checked yet or isn’t checked here', () => {
    expect(sourceBadge({ ...base, check: null })).toMatchObject({ kind: 'unchecked', detail: 'Not checked yet' });
    expect(sourceBadge({ ...base, check: null, checked: false }).detail).toMatch(/doesn’t check/);
    expect(sourceBadge({ ...base, check: check({ failures: 3, lastOkAt: null }) }).detail).toMatch(/never worked/);
  });
});

describe('backoffDays', () => {
  it('waits 1, 2, 4, then 7 days', () => {
    expect([1, 2, 3, 4, 9].map(backoffDays)).toEqual([1, 2, 4, 7, 7]);
  });
});

describe('nextCheckTime', () => {
  it('picks a minute between 2 and 5 AM Georgia time, today before the window and tomorrow after it', () => {
    // 1 AM EST on Dec 5 (06:00 UTC): today, 2:00 AM at the window's start.
    expect(nextCheckTime(new Date('2026-12-05T06:00:00Z'), () => 0).toISOString()).toBe('2026-12-05T07:00:00.000Z');
    // 3 AM EST: tomorrow; random 0.5 is 3:30 AM.
    expect(nextCheckTime(new Date('2026-12-05T08:00:00Z'), () => 0.5).toISOString()).toBe('2026-12-06T08:30:00.000Z');
    // Summer (EDT, UTC−4), the last minute of the window: 4:59 AM.
    expect(nextCheckTime(new Date('2026-07-01T12:00:00Z'), () => 0.9999).toISOString()).toBe(
      '2026-07-02T08:59:00.000Z',
    );
  });

  it('keeps Georgia time across the spring DST change', () => {
    // March 8, 2026 is the change (2 AM EST becomes 3 AM EDT); a 4 AM pick on that day is 08:00 UTC.
    expect(nextCheckTime(new Date('2026-03-07T12:00:00Z'), () => 2 / 3).toISOString()).toBe('2026-03-08T08:00:00.000Z');
  });
});
