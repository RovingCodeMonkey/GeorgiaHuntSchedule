/** When a page left open asks again: only when the public data has another version, or a new day begins. */
import type { QueryClient } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeUser } from '@ga-hunts/api/rpc';
import { forgetVersion } from '../../src/api/dataVersion';
import type { FilterOptions } from '../../src/api/client';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { friendsHandler, huntMark, INVITE_CONFIG, marksHandlers, meUser } from '../msw/auth';
import { animalGroupsOf, ANY_SEARCH, huntDto, huntPage, searchAnswer } from '../msw/hunts';
import { quickFiltersHandler } from '../msw/quickFilters';
import { IN_SEASON } from '../msw/season';

const OPTIONS: FilterOptions = {
  seasons: [2026],
  locationTypes: ['WMA'],
  locationNames: ['Allatoona WMA'],
  animals: ['Deer'],
  weaponTypes: ['Archery'],
  specifications: [],
  dateRange: { min: '2026-08-15', max: '2027-06-30' },
  weaponOrder: ['Archery'],
  recommendAnimals: ['Deer'],
  trophyAnimals: ['Deer'],
  landChanges: [],
  quickFilters: [],
  publicLands: [{ id: 1, name: 'Allatoona WMA' }],
  animalGroups: animalGroupsOf(['Deer']),
  statsUrl: null,
  assistantUrl: null,
  contactEmail: null,
  ...IN_SEASON,
};

/** The server as this test has it. */
let version = 'v1';
let area = 'Allatoona WMA';
let user: MeUser | null = null;
let reachable = true;
/** Paths asked for, and the dates of the searches, since the last `asked.length = 0`. */
const asked: string[] = [];
const days: unknown[] = [];

const server = setupServer(
  http.all('*/api/*', ({ request }) => {
    asked.push(new URL(request.url).pathname);
    return reachable || request.url.endsWith('/api/me') ? undefined : HttpResponse.error();
  }),
  http.get('*/api/me', () => answer({ config: INVITE_CONFIG, user })),
  http.get('*/api/hunts/filters', () => answer(OPTIONS)),
  http.post(ANY_SEARCH, async ({ request }) => {
    days.push(((await request.json()) as { start_date?: string }).start_date);
    return answer(searchAnswer(request, huntPage([huntDto({ id: 1, location_name: area })])));
  }),
  quickFiltersHandler(),
  friendsHandler(),
);
const answer = (body: object) => HttpResponse.json(body, { headers: { 'X-Data-Version': version } });

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
beforeEach(() => {
  forgetVersion();
  version = 'v1';
  area = 'Allatoona WMA';
  user = null;
  reachable = true;
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-20T21:00:00') });
});
afterEach(() => {
  vi.useRealTimers();
  server.resetHandlers();
  forgetVersion();
});
afterAll(() => {
  server.close();
});

async function open(): Promise<QueryClient> {
  const queryClient = createQueryClient({ retry: false });
  render(<App router={createAppRouter('/hunt/georgia')} queryClient={queryClient} />);
  expect((await screen.findAllByText('Allatoona WMA')).length).toBeGreaterThan(0);
  await waitFor(() => {
    expect(queryClient.isFetching()).toBe(0);
  });
  asked.length = 0;
  days.length = 0;
  return queryClient;
}

/** The page is put away and looked at again later. */
async function lookAgainAfter(minutes: number): Promise<void> {
  vi.setSystemTime(Date.now() + minutes * 60_000);
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    await Promise.resolve();
  });
}

describe('a page looked at again', () => {
  it('asks only who is signed in when the data is the same', async () => {
    const queryClient = await open();
    await lookAgainAfter(60);
    await waitFor(() => {
      expect(asked).toEqual(['/api/me']);
    });
    // Long enough for a second round, had there been one.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(queryClient.isFetching()).toBe(0);
    expect(asked).toEqual(['/api/me']);
  });

  it('asks again for the public answers on screen when the data changed, once, and not for marks', async () => {
    user = meUser({ role: 'user', staff: false });
    server.use(...marksHandlers([huntMark({ hunt_id: 1 })]).handlers);
    const queryClient = await open();
    // Marks are read again after a minute anyway: only look at what the new version does.
    queryClient.setQueryDefaults(['marks'], { staleTime: Infinity });
    version = 'v2';
    area = 'Renamed WMA';
    await lookAgainAfter(5);
    expect((await screen.findAllByText('Renamed WMA')).length).toBeGreaterThan(0);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(asked.filter((path) => path === '/api/hunts/areas/search')).toHaveLength(1);
    expect(asked).not.toContain('/api/me/marks');
  });

  it('keeps the old answers when the server is gone right after saying the data changed', async () => {
    const queryClient = await open();
    version = 'v2';
    reachable = false;
    await lookAgainAfter(5);
    await waitFor(() => {
      expect(asked).toContain('/api/hunts/areas/search');
    });
    await waitFor(() => {
      expect(queryClient.isFetching()).toBe(0);
    });
    expect(screen.getAllByText('Allatoona WMA').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Could not/)).not.toBeInTheDocument();
    const kept = queryClient.getQueryCache().findAll({ queryKey: ['hunts', 'areas', 'anon'] });
    expect(kept.map((q) => [q.state.status, q.state.isInvalidated])).toEqual([['success', true]]);

    // The same version is heard from now on, so what was missed has to be asked for by itself.
    reachable = true;
    area = 'Renamed WMA';
    await lookAgainAfter(5);
    expect((await screen.findAllByText('Renamed WMA')).length).toBeGreaterThan(0);
  });

  it('keeps the old answers when the connection is lost halfway through the new ones', async () => {
    const queryClient = await open();
    let halves = 0;
    version = 'v2';
    server.use(
      http.post(ANY_SEARCH, () => {
        halves++;
        return new HttpResponse('{"areas":[{"id":', { headers: { 'Content-Type': 'application/json' } });
      }),
    );
    await lookAgainAfter(5);
    await waitFor(() => {
      expect(halves).toBe(1);
    });
    await waitFor(() => {
      expect(queryClient.isFetching()).toBe(0);
    });
    expect(screen.getAllByText('Allatoona WMA').length).toBeGreaterThan(0);
    const kept = queryClient.getQueryCache().findAll({ queryKey: ['hunts', 'areas', 'anon'] });
    expect(kept.map((q) => [q.state.status, q.state.isInvalidated])).toEqual([['success', true]]);
  });
});

describe('a page left open past midnight', () => {
  it('searches for the new day although the data is the same', async () => {
    await open();
    await lookAgainAfter(4 * 60);
    await waitFor(() => {
      expect(days).toEqual(['2026-10-21']);
    });
  });

  it('stays on the old day without a connection: the new one could not be fetched', async () => {
    await open();
    const offline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    try {
      await lookAgainAfter(4 * 60);
      expect(screen.getAllByText('Allatoona WMA').length).toBeGreaterThan(0);
      expect(days).toEqual([]);
    } finally {
      offline.mockRestore();
    }
  });
});
