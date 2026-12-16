import type { Query } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { shouldDehydratePublicQuery } from '../../src/app/queryPersist';

function fakeQuery(queryKey: readonly unknown[], status: 'success' | 'error' | 'pending' = 'success'): Query {
  return {
    queryKey,
    state: { status },
  } as unknown as Query;
}

describe('shouldDehydratePublicQuery', () => {
  it('allows successful public, non-personal queries', () => {
    expect(shouldDehydratePublicQuery(fakeQuery(['filters', 'all']))).toBe(true);
    expect(shouldDehydratePublicQuery(fakeQuery(['hunts', { season: [2026], sort: ['start_date'] }]))).toBe(true);
    expect(shouldDehydratePublicQuery(fakeQuery(['locations', { season: [2026] }]))).toBe(true);
    expect(shouldDehydratePublicQuery(fakeQuery(['names', { season: [2026] }]))).toBe(true);
    expect(shouldDehydratePublicQuery(fakeQuery(['public-land', 7]))).toBe(true);
    expect(shouldDehydratePublicQuery(fakeQuery(['public-land', 7, 'booklet', 2026]))).toBe(true);
    expect(shouldDehydratePublicQuery(fakeQuery(['hunt-booklet', 42]))).toBe(true);
    expect(shouldDehydratePublicQuery(fakeQuery(['harvest-stats', 'latest']))).toBe(true);
    expect(shouldDehydratePublicQuery(fakeQuery(['zone-map', 2026]))).toBe(true);
    expect(shouldDehydratePublicQuery(fakeQuery(['rut']))).toBe(true);
    expect(shouldDehydratePublicQuery(fakeQuery(['county-notices']))).toBe(true);
    expect(shouldDehydratePublicQuery(fakeQuery(['county-harvest', 'Bear']))).toBe(true);
  });

  it('never persists auth, marks, friends, invites, admin, or failed/pending queries', () => {
    expect(shouldDehydratePublicQuery(fakeQuery(['me']))).toBe(false);
    expect(shouldDehydratePublicQuery(fakeQuery(['marks']))).toBe(false);
    expect(shouldDehydratePublicQuery(fakeQuery(['friends']))).toBe(false);
    expect(shouldDehydratePublicQuery(fakeQuery(['friend-profile', 'u1']))).toBe(false);
    expect(shouldDehydratePublicQuery(fakeQuery(['friend-marks', 'u1', 2026]))).toBe(false);
    expect(shouldDehydratePublicQuery(fakeQuery(['hunt-invites']))).toBe(false);
    expect(shouldDehydratePublicQuery(fakeQuery(['admin', 'users']))).toBe(false);
    expect(shouldDehydratePublicQuery(fakeQuery(['filters', 'all'], 'pending'))).toBe(false);
    expect(shouldDehydratePublicQuery(fakeQuery(['filters', 'all'], 'error'))).toBe(false);
  });

  it('excludes viewer-personalized searches (marks body or recommended sort)', () => {
    expect(shouldDehydratePublicQuery(fakeQuery(['hunts', { season: [2026], marks: ['going'] }]))).toBe(false);
    expect(shouldDehydratePublicQuery(fakeQuery(['hunts', { season: [2026], sort: ['-recommended'] }]))).toBe(false);
    expect(shouldDehydratePublicQuery(fakeQuery(['locations', { season: [2026], sort: ['recommended'] }]))).toBe(
      false,
    );
  });
});
