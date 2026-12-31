import { IsRestoringProvider, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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

  describe('the location kept in this browser', () => {
    const HOME = { lat: 33.748997, lon: -84.387985, source: 'gps' } as const;
    const nobody = { config: INVITE_CONFIG, user: null };
    const as = (id: string) => ({ config: INVITE_CONFIG, user: meUser({ id }) });
    /** A signed-out search made from it, as the saved copy of public answers has it. */
    const nearKeys = [
      ['hunts', 'anon', { season: ['2026'], lat: 33.75, lon: -84.39 }],
      ['locations', 'anon', { season: ['2026'], lat: 33.75, lon: -84.39 }],
    ];
    const saved = (): string => localStorage.getItem('ga-hunts-ui') ?? '';

    /** Opens the page with a location saved, once the site has said who is signed in. */
    async function open(me: ReturnType<typeof as> | typeof nobody) {
      useUiStore.setState({ userLocation: HOME, shareWithLocation: true });
      expect(saved()).toContain('33.748997');
      server.use(http.get('*/api/me', () => HttpResponse.json(me)));
      const queryClient = setup();
      for (const key of nearKeys) queryClient.setQueryData(key, { total: 4 });
      await waitFor(() => {
        expect(queryClient.getQueryData(meQuery.queryKey)).toBeDefined();
      });
      await delay(20);
      return queryClient;
    }
    const expectGone = (queryClient: ReturnType<typeof setup>): void => {
      expect(useUiStore.getState()).toMatchObject({ userLocation: null, shareWithLocation: false });
      expect(saved()).not.toContain('33.7');
      for (const key of nearKeys) expect(queryClient.getQueryData(key)).toBeUndefined();
      expect(queryClient.getQueryData(anonRecKey)).toEqual({ total: 3 });
    };
    const expectKept = (queryClient: ReturnType<typeof setup>): void => {
      expect(useUiStore.getState()).toMatchObject({ userLocation: HOME, shareWithLocation: true });
      expect(saved()).toContain('33.748997');
      for (const key of nearKeys) expect(queryClient.getQueryData(key)).toEqual({ total: 4 });
    };

    afterEach(() => {
      useUiStore.setState({ userLocation: null, shareWithLocation: false });
    });

    it('goes at once when the sign-in ends, or someone else signs in', async () => {
      for (const next of [nobody, as('u2')]) {
        const queryClient = await open(as('u1'));
        expectKept(queryClient);
        // With the answer itself: a search drawn in between would start from it, and be saved.
        queryClient.setQueryData(meQuery.queryKey, next);
        expectGone(queryClient);
        cleanup();
        useUiStore.setState({ wasSignedIn: false, signedInAs: null });
      }
    });

    it('goes when the sign-in ended, or someone else signed in, since the last visit', async () => {
      for (const now of [nobody, as('u2')]) {
        useUiStore.setState({ wasSignedIn: true, signedInAs: 'u1' });
        expectGone(await open(now));
        cleanup();
      }
    });

    it('goes when the answer was there before the page listened', () => {
      useUiStore.setState({ wasSignedIn: true, signedInAs: 'u1', userLocation: HOME });
      const queryClient = createQueryClient({ retry: false });
      queryClient.setQueryData(meQuery.queryKey, nobody);
      const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      );
      renderHook(useMarksOwner, { wrapper });
      expect(useUiStore.getState().userLocation).toBeNull();
    });

    it('stays for someone who never signs in, when they do sign in, and on their next visit', async () => {
      const queryClient = await open(nobody);
      expectKept(queryClient);
      queryClient.setQueryData(meQuery.queryKey, as('u1'));
      await delay(20);
      expectKept(queryClient);
      cleanup();
      expectKept(await open(as('u1')));
    });

    it('goes from the saved copy too when that is read after the site’s answer', () => {
      useUiStore.setState({ wasSignedIn: true, signedInAs: 'u1' });
      const queryClient = createQueryClient({ retry: false });
      queryClient.setQueryData(meQuery.queryKey, nobody);
      let reading = true;
      const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          <IsRestoringProvider value={reading}>{children}</IsRestoringProvider>
        </QueryClientProvider>
      );
      const { rerender } = renderHook(useMarksOwner, { wrapper });
      // Closed now, the next visit still knows that someone was signed in.
      expect(useUiStore.getState().signedInAs).toBe('u1');
      queryClient.setQueryData(anonRecKey, { total: 3 });
      for (const key of nearKeys) queryClient.setQueryData(key, { total: 4 });
      reading = false;
      rerender();
      expectGone(queryClient);
      expect(useUiStore.getState()).toMatchObject({ wasSignedIn: false, signedInAs: null });
    });

    describe('with another tab open', () => {
      let otherTab: BroadcastChannel;
      const heard: unknown[] = [];
      beforeEach(() => {
        heard.length = 0;
        otherTab = new BroadcastChannel('ga-hunts-last-user');
        otherTab.onmessage = ({ data }: MessageEvent<unknown>) => {
          heard.push(data);
        };
      });
      afterEach(() => {
        otherTab.close();
      });

      it('tells it that the last user is gone and who is in now, and nothing when nobody left', async () => {
        const queryClient = await open(nobody);
        queryClient.setQueryData(meQuery.queryKey, as('u1'));
        await delay(20);
        expect(heard).toEqual([]);
        queryClient.setQueryData(meQuery.queryKey, as('u2'));
        await waitFor(() => {
          expect(new Set(heard)).toEqual(new Set(['u2']));
        });
      });

      it('goes when that tab says so, though this one never heard of the sign-in', async () => {
        const queryClient = await open(nobody);
        expectKept(queryClient);
        otherTab.postMessage('u2');
        await waitFor(() => {
          expectGone(queryClient);
        });
        // Noted for this browser's next visit, and not passed on.
        expect(useUiStore.getState()).toMatchObject({ wasSignedIn: true, signedInAs: 'u2' });
        await delay(20);
        expect(heard).toEqual([]);
      });

      it('goes when someone signed out and in again there, and then signs out here', async () => {
        const queryClient = await open(as('u1'));
        otherTab.postMessage(null);
        await waitFor(() => {
          expect(useUiStore.getState().signedInAs).toBeNull();
        });
        // The page was theirs all the time: for it, the answer is no change.
        await queryClient.refetchQueries({ queryKey: meQuery.queryKey });
        await waitFor(() => {
          expect(useUiStore.getState()).toMatchObject({ wasSignedIn: true, signedInAs: 'u1' });
        });
        useUiStore.setState({ userLocation: HOME, shareWithLocation: true });
        for (const key of nearKeys) queryClient.setQueryData(key, { total: 4 });
        queryClient.setQueryData(meQuery.queryKey, nobody);
        expectGone(queryClient);
      });

      it('doesn’t clear what the next person set, once this tab hears who is signed in', async () => {
        const queryClient = await open(as('u1'));
        otherTab.postMessage(null);
        await waitFor(() => {
          expectGone(queryClient);
        });
        useUiStore.setState({ userLocation: HOME, shareWithLocation: true });
        for (const key of nearKeys) queryClient.setQueryData(key, { total: 4 });
        queryClient.setQueryData(meQuery.queryKey, nobody);
        await delay(20);
        expectKept(queryClient);
        expect(heard).toEqual([]);
      });
    });

    it('stays while the site doesn’t say who is signed in', async () => {
      useUiStore.setState({ wasSignedIn: true, signedInAs: 'u1', userLocation: HOME });
      server.use(http.get('*/api/me', () => HttpResponse.error()));
      const queryClient = setup();
      await waitFor(() => {
        expect(queryClient.getQueryState(meQuery.queryKey)?.status).toBe('error');
      });
      expect(useUiStore.getState().userLocation).toEqual(HOME);
    });
  });
});
