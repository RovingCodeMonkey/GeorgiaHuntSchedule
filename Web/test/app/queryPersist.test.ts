import { onlineManager, type Query, type QueryState } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../src/api/client';
import { createQueryClient } from '../../src/app/providers';
import { SEARCH_MAX_AGE, shouldDehydratePublicQuery } from '../../src/app/queryPersist';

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

  it('keeps public answers fresh until the data changes, and leaves signed-in, admin and account ones short-lived', () => {
    const client = createQueryClient({ keepPublic: true });
    const defaults = (...queryKey: unknown[]): unknown => {
      const { staleTime, gcTime } = client.getQueryDefaults(queryKey);
      return { staleTime, gcTime };
    };
    const search = { season: [2026] };
    const reference = { staleTime: Infinity, gcTime: Infinity };
    const searched = { staleTime: Infinity, gcTime: SEARCH_MAX_AGE };
    expect(defaults('filters', 'all')).toEqual(reference);
    expect(defaults('public-land', 'outlines')).toEqual(reference);
    expect(defaults('hunts', 'anon', search)).toEqual(searched);
    expect(defaults('locations', 'anon', search)).toEqual(searched);
    expect(defaults('hunts', 'quick-filters', 'anon', search)).toEqual(searched);
    expect(defaults('hunts', 'calendar-month', 'anon', search)).toEqual(searched);
    expect(defaults('hunts', 'signed-in', search)).toEqual({});
    expect(defaults('hunts', 'quick-filters', 'signed-in', search)).toEqual({});
    expect(defaults('admin', 'users')).toEqual({});
    expect(defaults('account', 'sessions')).toEqual({});
    // A browser timer holds 31 bits of milliseconds: anything longer goes off at once and drops the answer.
    expect(SEARCH_MAX_AGE).toBeLessThan(2 ** 31);
  });

  describe('when asking again fails', () => {
    const refetch = async (queryKey: unknown[], error: Error): Promise<QueryState | undefined> => {
      const client = createQueryClient({ retry: false });
      client.setQueryData(queryKey, 'old');
      const query = { queryKey, queryFn: () => Promise.reject(error), staleTime: 0 };
      await expect(client.query(query)).rejects.toThrow();
      return client.getQueryState(queryKey);
    };
    const unreachable = new ApiError('Could not reach the server.', 0, 'NETWORK', null);

    it('keeps the answer it has, as out of date, when the server did not answer', async () => {
      for (const key of [['public-land', 7], ['hunts', 'signed-in', {}], ['me']]) {
        const kept = await refetch(key, unreachable);
        expect(kept).toMatchObject({ status: 'success', data: 'old', error: null, isInvalidated: true });
      }
      expect(await refetch(['rut'], new ApiError('Busy', 503, 'BUSY', null))).toMatchObject({ status: 'success' });
    });

    it('shows a refusal, and errors of other queries', async () => {
      expect(await refetch(['public-land', 7], new ApiError('Gone', 404, 'NOT_FOUND', null))).toMatchObject({
        status: 'error',
      });
      expect(await refetch(['trips'], unreachable)).toMatchObject({ status: 'error' });
    });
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
