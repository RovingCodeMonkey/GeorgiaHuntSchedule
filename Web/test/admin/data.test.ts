import type { RowChange } from '@ga-hunts/api/rpc';
import { describe, expect, it } from 'vitest';
import {
  cellChanged,
  cellText,
  changeColumns,
  checkResultText,
  countsLabel,
  latestCompletedSeason,
  originLabel,
  seasonLabel,
  seasonsHeld,
  sourcesToReview,
} from '../../src/admin/data';

describe('data source wording', () => {
  it('names seasons and what a source holds', () => {
    expect(seasonLabel(2025)).toBe('2025–26');
    expect(seasonLabel(2099)).toBe('2099–00');
    expect(seasonLabel(null)).toBe('All');
    expect(seasonsHeld([])).toBe('None yet');
    expect(seasonsHeld([2025])).toBe('2025–26');
    expect(seasonsHeld([2019, 2020, 2025])).toBe('2019–26 (3 seasons)');
  });

  it('names a spring source’s seasons by their spring', () => {
    expect(seasonLabel(2025, 'spring')).toBe('Spring 2026');
    expect(seasonsHeld([2025], 'spring')).toBe('Spring 2026');
    expect(seasonsHeld([2021, 2022, 2023, 2024, 2025], 'spring')).toBe('Springs 2022–26 (5)');
  });

  it('defaults a fetch to the last season DNR has summed up', () => {
    expect(latestCompletedSeason(new Date(2026, 11, 5))).toBe(2025);
    expect(latestCompletedSeason(new Date(2027, 1, 10))).toBe(2026);
    expect(latestCompletedSeason(new Date(2027, 0, 10))).toBe(2025);
    // Springs are final from June: spring 2026 (hunt year 2025) until June 2027.
    expect(latestCompletedSeason(new Date(2026, 11, 5), 'spring')).toBe(2025);
    expect(latestCompletedSeason(new Date(2027, 4, 31), 'spring')).toBe(2025);
    expect(latestCompletedSeason(new Date(2027, 5, 1), 'spring')).toBe(2026);
  });

  it('says how a load came in and what it changes', () => {
    expect(originLabel({ origin: 'fetch', createdByLabel: 'staff@example.org' })).toBe('Fetched by staff@example.org');
    expect(originLabel({ origin: 'seed', createdByLabel: 'seed' })).toBe('Seed file');
    expect(countsLabel({ added: 3, changed: 2, removed: 1, unchanged: 40 })).toBe('+3 · ~2 · −1 · 40 same');
  });

  it('lays out changed rows cell by cell', () => {
    const added: RowChange = { kind: 'added', key: 'a', label: 'A', before: null, after: { Place: 'X', Hunters: 1 } };
    const changed: RowChange = {
      kind: 'changed',
      key: 'b',
      label: 'B',
      before: { Place: 'Y', Hunters: 2 },
      after: { Place: 'Y', Hunters: 3, Bucks: null },
    };
    expect(changeColumns([added, changed])).toEqual(['Place', 'Hunters', 'Bucks']);
    expect(cellChanged(changed, 'Hunters')).toBe(true);
    expect(cellChanged(changed, 'Place')).toBe(false);
    expect(cellChanged(added, 'Hunters')).toBe(false);
    expect(cellText(null)).toBe('—');
    expect(cellText(true)).toBe('Yes');
    expect(cellText(4)).toBe('4');
  });

  it('counts sources waiting for review, and words a check’s result', () => {
    const badge = (kind: 'clash' | 'review' | 'failing' | 'current') => ({ badge: { kind, label: '', detail: null } });
    expect(
      sourcesToReview([badge('review'), badge('failing'), badge('review'), badge('current'), badge('clash')]),
    ).toBe(3);
    expect(checkResultText({ outcome: 'failed', message: 'HTTP 503' })).toBe('The check failed: HTTP 503');
    expect(checkResultText({ outcome: 'unchanged', message: 'The page hasn’t changed' })).toBe(
      'The page hasn’t changed',
    );
  });
});
