import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createQueryClient } from '../../src/app/providers';
import { meQuery } from '../../src/auth/session';
import { useMarksOwner } from '../../src/marks/useMarks';
import { useUiStore } from '../../src/state/ui';
import { INVITE_CONFIG, meUser } from '../msw/auth';
import { addServiceWorker } from '../serviceWorker';

const server = setupServer();
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  server.resetHandlers();
});
afterAll(() => {
  server.close();
});

const markedKey = ['hunts', 'signed-in', { season: ['2026'], marks: ['going'] }];
const signedInRecKey = ['hunts', 'signed-in', { season: ['2026'], sort: ['-recommended'] }];
const anonRecKey = ['hunts', 'anon', { season: ['2026'], sort: ['-recommended'] }];
const adminKey = ['admin', 'users'];
const accountKey = ['account', 'sessions'];
/** The list, a trip, its messages, who follows it, and whose copies the phone has. */
const tripKeys = [['trips'], ['trip', 5], ['trip', 5, 'messages', 3], ['trip', 5, 'following'], ['trip', 'phone']];

function setup() {
  const queryClient = createQueryClient({ retry: false });
  queryClient.setQueryData(['marks'], []);
  queryClient.setQueryData(markedKey, { total: 1 });
  queryClient.setQueryData(signedInRecKey, { total: 2 });
  queryClient.setQueryData(anonRecKey, { total: 3 });
  queryClient.setQueryData(adminKey, [{ id: 'a1' }]);
  queryClient.setQueryData(accountKey, [{ id: 's1' }]);
  for (const key of tripKeys) queryClient.setQueryData(key, { personal: true });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  renderHook(
    () => {
      useMarksOwner();
    },
    { wrapper },
  );
  return queryClient;
}

describe('useMarksOwner', () => {
  it("keeps the user's marked queries when /api/me first answers (loading is not signed out)", async () => {
    server.use(
      http.get('*/api/me', async () => {
        await delay(20);
        return HttpResponse.json({ config: INVITE_CONFIG, user: meUser() });
      }),
    );
    const queryClient = setup();
    await waitFor(() => {
      expect(queryClient.getQueryData(meQuery.queryKey)).toBeDefined();
    });
    // Give the effect a chance to run after the answer.
    await delay(20);
    expect(queryClient.getQueryData(markedKey)).toEqual({ total: 1 });
    expect(queryClient.getQueryData(['marks'])).toEqual([]);
  });

  it('drops them when the signed-in user changes', async () => {
    let user = meUser({ id: 'u1' });
    server.use(http.get('*/api/me', () => HttpResponse.json({ config: INVITE_CONFIG, user })));
    const queryClient = setup();
    await waitFor(() => {
      expect(queryClient.getQueryData(meQuery.queryKey)).toBeDefined();
    });
    user = meUser({ id: 'u2' });
    await queryClient.refetchQueries({ queryKey: meQuery.queryKey });
    await waitFor(() => {
      expect(queryClient.getQueryData(markedKey)).toBeUndefined();
    });
    expect(queryClient.getQueryData(['marks'])).toBeUndefined();
    expect(queryClient.getQueryData(signedInRecKey)).toBeUndefined();
    expect(queryClient.getQueryData(adminKey)).toBeUndefined();
    expect(queryClient.getQueryData(accountKey)).toBeUndefined();
    for (const key of tripKeys) expect(queryClient.getQueryData(key)).toBeUndefined();
    expect(queryClient.getQueryData(anonRecKey)).toEqual({ total: 3 });
  });

  it('has the browser forget the trips’ photos when the user changed, or is signed out since the last visit', async () => {
    const worker = addServiceWorker();
    const nobody = { config: INVITE_CONFIG, user: null };
    server.use(http.get('*/api/me', () => HttpResponse.json(nobody)));
    // Nobody was signed in here before: nothing to forget.
    const queryClient = setup();
    await waitFor(() => {
      expect(queryClient.getQueryData(meQuery.queryKey)).toBeDefined();
    });
    await delay(20);
    expect(worker.told).toEqual([]);
    cleanup();

    useUiStore.setState({ wasSignedIn: true });
    setup();
    await waitFor(() => {
      expect(worker.told).toEqual([{ type: 'drop-trip-photos' }]);
    });
    cleanup();
    expect(useUiStore.getState()).toMatchObject({ wasSignedIn: false, signedInAs: null });

    // Someone else signed in since: the browser was never open in between, so nothing else noticed.
    const seenBy = async (id: string) => {
      worker.told.length = 0;
      server.use(http.get('*/api/me', () => HttpResponse.json({ config: INVITE_CONFIG, user: meUser({ id }) })));
      setup();
      await waitFor(() => {
        expect(useUiStore.getState().signedInAs).toBe(id);
      });
      await delay(20);
      cleanup();
      return worker.told;
    };
    expect(await seenBy('u1')).toEqual([]);
    expect(await seenBy('u1')).toEqual([]);
    expect(await seenBy('u2')).toEqual([{ type: 'drop-trip-photos' }]);
    // From a release that didn't note who.
    useUiStore.setState({ wasSignedIn: true, signedInAs: null });
    expect(await seenBy('u2')).toEqual([{ type: 'drop-trip-photos' }]);
    worker.remove();
  });
});
