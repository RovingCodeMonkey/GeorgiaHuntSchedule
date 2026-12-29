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

  it('drops "Open now", "This weekend" and "Open soon" while no season is open on public land', () => {
    const july = '2027-07-15';
    expect(fromSaved({ animal: ['Deer'], when: 'soon', include_undated: true }, july, true)).toEqual({
      animal: ['Deer'],
    });
    // Nothing left but the view, or "Any time" with it: the front page.
    expect(fromSaved({ when: 'now', view: 'list' }, july, true)).toEqual({ view: 'list' });
    expect(fromSaved({ when: 'any', view: 'list' }, july, true)).toEqual({ view: 'list' });
    expect(fromSaved({ when: 'any', animal: ['Deer'] }, july, true)).toEqual({ when: 'any', animal: ['Deer'] });
    // Statewide seasons run all year.
    expect(fromSaved({ when: 'now', scope: 'statewide' }, july, true)).toEqual({ when: 'now', scope: 'statewide' });
    expect(fromSaved({ when: 'now' }, july, false)).toEqual({ when: 'now' });
  });

  it('restores only on an address without filters of its own', () => {
    expect(hasFilterParams({})).toBe(false);
    expect(hasFilterParams({ view: 'map' })).toBe(false);
    // The link that confirms an email.
    expect(hasFilterParams({ notice: 'verified', error: 'TOKEN_EXPIRED' })).toBe(false);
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
