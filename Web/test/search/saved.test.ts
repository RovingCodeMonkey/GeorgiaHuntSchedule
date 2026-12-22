import { describe, expect, it } from 'vitest';
import { fromSaved, hasFilterParams, SAVED_KEYS, sameSearch, toSaved } from '../../src/search/saved';

describe('saved search', () => {
  it('never saves the hunt year, the page, the calendar day or a shared location', () => {
    expect(SAVED_KEYS).not.toContain('season');
    expect(SAVED_KEYS).not.toContain('page');
    expect(SAVED_KEYS).not.toContain('on');
    expect(SAVED_KEYS).not.toContain('near');
    expect(
      toSaved({
        season: 2025,
        page: 3,
        on: '2026-12-01',
        near: '33.75,-84.39',
        animal: ['Bear'],
        weapon: [],
        when: 'any',
        view: 'map',
      }),
    ).toEqual({ animal: ['Bear'], when: 'any', view: 'map' });
  });

  it('saves "Only these" with its specialty kinds', () => {
    expect(toSaved({ specialty: ['Quota'], specialty_only: true })).toEqual({
      specialty: ['Quota'],
      specialty_only: true,
    });
  });

  it('drops picked dates that have fully passed, and keeps the rest', () => {
    const today = '2026-12-18';
    expect(
      fromSaved({ animal: ['Deer'], when: 'dates', start_date: '2026-10-01', end_date: '2026-11-30' }, today),
    ).toEqual({ animal: ['Deer'] });
    expect(fromSaved({ when: 'dates', start_date: '2026-10-01', end_date: '2026-12-18' }, today)).toEqual({
      when: 'dates',
      start_date: '2026-10-01',
      end_date: '2026-12-18',
    });
    expect(fromSaved({ when: 'dates', start_date: '2026-10-01' }, today)).toEqual({
      when: 'dates',
      start_date: '2026-10-01',
    });
  });

  it('restores only on an address without filters of its own', () => {
    expect(hasFilterParams({})).toBe(false);
    expect(hasFilterParams({ view: 'map' })).toBe(false);
    expect(hasFilterParams({ animal: [] })).toBe(false);
    expect(hasFilterParams({ animal: ['Turkey'] })).toBe(true);
    expect(hasFilterParams({ season: 2025 })).toBe(true);
    expect(hasFilterParams({ when: 'any' })).toBe(true);
  });

  it('compares searches whatever the key order', () => {
    expect(sameSearch({ animal: ['Bear'], when: 'any' }, { when: 'any', animal: ['Bear'] })).toBe(true);
    expect(sameSearch({ animal: ['Bear'] }, { animal: ['Deer'] })).toBe(false);
    expect(sameSearch(null, {})).toBe(false);
    expect(sameSearch(null, undefined)).toBe(true);
  });
});
