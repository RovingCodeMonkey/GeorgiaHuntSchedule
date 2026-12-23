import { onlineManager, type Query } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '../../src/app/providers';
import { PERSIST_MAX_AGE, shouldDehydratePublicQuery } from '../../src/app/queryPersist';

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

  it('excludes viewer-personalized searches (signed-in scope, marks body, or unscoped/signed-in recommended sort)', () => {
    expect(shouldDehydratePublicQuery(fakeQuery(['hunts', 'anon', { season: [2026], sort: ['-recommended'] }]))).toBe(
      true,
    );
    expect(
      shouldDehydratePublicQuery(fakeQuery(['locations', 'anon', { season: [2026], sort: ['recommended'] }])),
    ).toBe(true);
    expect(shouldDehydratePublicQuery(fakeQuery(['hunts', 'quick-filters', 'anon', { season: [2026] }]))).toBe(true);
    // The month grid and rail follow the same rules as the week's bars.
    const month = { season: [2026], from: '2026-08-31', to: '2026-10-11' };
    expect(shouldDehydratePublicQuery(fakeQuery(['hunts', 'calendar-month', 'anon', month]))).toBe(true);
    expect(shouldDehydratePublicQuery(fakeQuery(['hunts', 'calendar-months', 'anon', { season: [2026] }]))).toBe(true);
    expect(shouldDehydratePublicQuery(fakeQuery(['hunts', 'calendar-month', 'signed-in', month]))).toBe(false);
    // Availability's free days and their counts are the user's own, whatever the scope.
    expect(shouldDehydratePublicQuery(fakeQuery(['free-days']))).toBe(false);
    expect(
      shouldDehydratePublicQuery(
        fakeQuery(['hunts', 'calendar-ranges', 'anon', { ranges: [{ from: '2026-12-24', to: '2027-01-03' }] }]),
      ),
    ).toBe(false);
    expect(
      shouldDehydratePublicQuery(fakeQuery(['hunts', 'calendar-months', 'anon', { season: [2026], marks: ['going'] }])),
    ).toBe(false);
    expect(
      shouldDehydratePublicQuery(fakeQuery(['hunts', 'signed-in', { season: [2026], sort: ['start_date'] }])),
    ).toBe(false);
    expect(
      shouldDehydratePublicQuery(fakeQuery(['hunts', 'signed-in', { season: [2026], sort: ['-recommended'] }])),
    ).toBe(false);
    expect(shouldDehydratePublicQuery(fakeQuery(['hunts', 'quick-filters', 'signed-in', { season: [2026] }]))).toBe(
      false,
    );
    expect(shouldDehydratePublicQuery(fakeQuery(['hunts', 'anon', { season: [2026], marks: ['going'] }]))).toBe(false);
    expect(shouldDehydratePublicQuery(fakeQuery(['hunts', { season: [2026], marks: ['going'] }]))).toBe(false);
    expect(shouldDehydratePublicQuery(fakeQuery(['hunts', { season: [2026], sort: ['-recommended'] }]))).toBe(false);
    expect(shouldDehydratePublicQuery(fakeQuery(['locations', { season: [2026], sort: ['recommended'] }]))).toBe(false);
  });

  it('scopes 7-day gcTime defaults to public and anonymous queries, leaving admin and account short-lived', () => {
    const client = createQueryClient({ publicGcTime: PERSIST_MAX_AGE });
    expect(client.getQueryDefaults(['filters', 'all']).gcTime).toBe(PERSIST_MAX_AGE);
    expect(client.getQueryDefaults(['hunts', 'anon', { season: [2026] }]).gcTime).toBe(PERSIST_MAX_AGE);
    expect(client.getQueryDefaults(['locations', 'anon', { season: [2026] }]).gcTime).toBe(PERSIST_MAX_AGE);
    expect(client.getQueryDefaults(['hunts', 'calendar-month', 'anon', {}]).gcTime).toBe(PERSIST_MAX_AGE);
    expect(client.getQueryDefaults(['hunts', 'calendar-months', 'anon', {}]).gcTime).toBe(PERSIST_MAX_AGE);
    expect(client.getQueryDefaults(['hunts', 'signed-in', { season: [2026] }]).gcTime).toBeUndefined();
    expect(client.getQueryDefaults(['admin', 'users']).gcTime).toBeUndefined();
    expect(client.getQueryDefaults(['account', 'sessions']).gcTime).toBeUndefined();
  });

  it('syncs onlineManager to offline when createQueryClient boots with navigator.onLine false', () => {
    const spy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    try {
      onlineManager.setOnline(true);
      createQueryClient();
      expect(onlineManager.isOnline()).toBe(false);
    } finally {
      spy.mockRestore();
      onlineManager.setOnline(true);
    }
  });
});
