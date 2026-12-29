/**
 * A trip's page left open while someone else signs in, in another tab: what is tapped there names whose page it is, the site
 * refuses it, and the page becomes the new user's. And every trip request of the API client names its user.
 */
import type { MeResponse, MeUser, TripDto } from '@ga-hunts/api/rpc';
import { PAGE_USER_HEADER } from '@ga-hunts/api/page-user';
import { notifications } from '@mantine/notifications';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../../src/api/client';
import { PHONE_USER_KEY } from '../../src/api/pageUser';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { useCreateTrip, useTripChange } from '../../src/trips/useTrips';
import {
  freeDaysHandlers,
  friendsHandler,
  INVITE_CONFIG,
  invitesHandlers,
  marksHandlers,
  meHandler,
  meUser,
} from '../msw/auth';
import { DALE, logLine, person, SAM, samTrip, tripHandlers, type Sent } from '../msw/trips';

vi.mock('../../src/components/trips/TripMap', () => ({ default: () => <div>Trip map</div> }));

const server = setupServer();
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  act(() => {
    notifications.clean();
  });
  server.resetHandlers();
});
afterAll(() => {
  server.close();
});

const user = (who: typeof SAM): MeUser => meUser({ id: who.id, role: 'user', staff: false, name: who.name });
const me = (who: typeof SAM | null): MeResponse => ({ config: INVITE_CONFIG, user: who && user(who) });

describe('the API client', () => {
  let asked: { readonly url: string; readonly named: string | null }[] = [];
  beforeEach(() => {
    asked = [];
    server.use(
      http.all('*/api/*', ({ request }) => {
        const { pathname } = new URL(request.url);
        asked.push({ url: `${request.method} ${pathname}`, named: request.headers.get(PAGE_USER_HEADER) });
        return HttpResponse.json({});
      }),
    );
  });
  const param = { tripId: '5' };
  const trips = async (): Promise<void> => {
    await api.trips.$get();
    await api.trips[':tripId'].$delete({ param });
    await api.trips[':tripId'].me.$put({ param, json: { status: 'left' } });
    await api.trips[':tripId'].following[':followerId'].$delete({ param: { ...param, followerId: '3' } });
  };
  const named = (who: string | null): object[] =>
    ['GET /api/trips', 'DELETE /api/trips/5', 'PUT /api/trips/5/me', 'DELETE /api/trips/5/following/3'].map((url) => ({
      url,
      named: who,
    }));

  it('names the signed-in user on every request, but the one that asks who is signed in', async () => {
    createQueryClient().setQueryData(['me'], me(SAM));
    await trips();
    await api['auth-config'].$get();
    await api.me.$get();
    await api.me.friends.$get();
    await api.admin.audit.$get({ query: {} });
    expect(asked).toEqual([
      ...named(SAM.id),
      { url: 'GET /api/auth-config', named: SAM.id },
      { url: 'GET /api/me', named: null },
      { url: 'GET /api/me/friends', named: SAM.id },
      { url: 'GET /api/admin/audit', named: SAM.id },
    ]);
  });

  it('names whose copies the phone has while the site hasn’t said who is signed in, and nobody once it said nobody', async () => {
    const queryClient = createQueryClient();
    queryClient.setQueryData(PHONE_USER_KEY, { id: SAM.id, name: SAM.name });
    await trips();
    expect(asked).toEqual(named(SAM.id));
    asked = [];
    queryClient.setQueryData(['me'], me(null));
    await trips();
    expect(asked).toEqual(named(null));
  });

  it('leaves the name a request has: what was kept for a user is theirs', async () => {
    createQueryClient().setQueryData(['me'], me(DALE));
    await api.trips[':tripId'].$delete({ param }, { headers: { [PAGE_USER_HEADER]: SAM.id } });
    expect(asked).toEqual([{ url: 'DELETE /api/trips/5', named: SAM.id }]);
  });
});

describe('a trip’s page, with someone else signed in here since', () => {
  const NAME = 'Seminole and Silver Lake';
  const tripOf = (who: typeof SAM): TripDto => {
    const mine = person(who, { role: 'maker' });
    const other = person(who === SAM ? DALE : SAM);
    return samTrip({ rev: 3, me: mine, people: [mine, other], name: `${NAME}, as ${who.name} sees it` });
  };
  const sent: Sent[] = [];
  let refused: (string | null)[] = [];

  /** The site, with `who` signed in: it refuses what names someone else, and says nothing about who is here. */
  const signIn = (who: typeof SAM): void => {
    server.use(
      http.all(/[/]api[/]trips([/?]|$)/, ({ request }) => {
        const named = request.headers.get(PAGE_USER_HEADER);
        if (named === null || named === who.id) return undefined;
        refused.push(`${request.method} ${named}`);
        const error = { code: 'UNAUTHORIZED', message: 'Someone else is signed in here now. Sign in again to go on.' };
        return HttpResponse.json({ error }, { status: 401 });
      }),
      meHandler(me(who)),
      ...tripHandlers(() => tripOf(who), sent, { log: () => [logLine(41, 'message', { by: DALE, note: 'Hi' })] }),
      http.get('*/api/public-lands/:id', () => HttpResponse.json(null)),
      ...marksHandlers().handlers,
      ...freeDaysHandlers().handlers,
      ...invitesHandlers().handlers,
      friendsHandler(),
    );
  };

  beforeEach(() => {
    sent.length = 0;
    refused = [];
  });

  it('changes nothing in the new user’s name, says why, and shows the trip as they see it', async () => {
    signIn(SAM);
    const taps = userEvent.setup();
    render(<App router={createAppRouter('/trips/5')} queryClient={createQueryClient({ retry: false })} />);
    await screen.findByRole('heading', { name: `${NAME}, as ${SAM.name} sees it`, level: 2 });
    await taps.click(screen.getByRole('button', { name: 'More for this trip' }));
    await taps.click(await screen.findByRole('menuitem', { name: 'Leave this trip', hidden: true }));
    const leave = await screen.findByRole('button', { name: /^Leave/ });

    signIn(DALE);
    await taps.click(leave);
    expect(await screen.findByText(/^Someone else is signed in here now/)).toBeInTheDocument();
    expect(refused).toContain(`PUT ${SAM.id}`);
    expect(
      await screen.findByRole('heading', { name: `${NAME}, as ${DALE.name} sees it`, level: 2 }),
    ).toBeInTheDocument();
    // What Sam had open went with Sam's trip.
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^Leave/ })).not.toBeInTheDocument();
    });
    expect(sent).toEqual([]);
  });

  it('gives way as soon as the page hears who is signed in: nothing tapped goes out for them', async () => {
    signIn(SAM);
    const queryClient = createQueryClient({ retry: false });
    render(<App router={createAppRouter('/trips/5')} queryClient={queryClient} />);
    await screen.findByRole('heading', { name: `${NAME}, as ${SAM.name} sees it`, level: 2 });
    signIn(DALE);
    // With the answer itself: not a moment is left in which the page shows Sam's trip and names Dale.
    queryClient.setQueryData(['me'], me(DALE));
    expect(queryClient.getQueryData(['trip', 5])).toBeUndefined();
    expect(
      await screen.findByRole('heading', { name: `${NAME}, as ${DALE.name} sees it`, level: 2 }),
    ).toBeInTheDocument();
  });

  describe('an answer to Sam that comes once the page is Dale’s', () => {
    /** Runs what Sam tapped, with Dale signed in by the time the answer comes. */
    const late = <T,>(use: () => T): { readonly now: T; readonly dale: () => void; readonly cached: () => unknown } => {
      const queryClient = createQueryClient({ retry: false });
      queryClient.setQueryData(['me'], me(SAM));
      const { result } = renderHook(use, {
        wrapper: ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>,
      });
      return {
        now: result.current,
        dale: () => queryClient.setQueryData(['me'], me(DALE)),
        cached: () => queryClient.getQueryData(['trip', 5]),
      };
    };

    beforeEach(() => {
      signIn(SAM);
    });

    it('doesn’t bring Sam’s trip back', async () => {
      const { now: change, dale, cached } = late(() => useTripChange(5));
      expect(await change(() => Promise.resolve({ trip: tripOf(SAM) }))).toBeDefined();
      expect(cached()).toEqual(tripOf(SAM));

      const other = late(() => useTripChange(5));
      const answer = other.now(() => {
        other.dale();
        return Promise.resolve({ trip: tripOf(SAM) });
      });
      expect(await answer).toBeUndefined();
      expect(other.cached()).toBeUndefined();
      dale();
    });

    it('nor with a change that someone else beat', async () => {
      const { now: change, dale, cached } = late(() => useTripChange(5));
      const onStale = vi.fn();
      const answer = change(
        () => {
          dale();
          return Promise.reject(new ApiError('Changed', 409, 'STALE', null, { trip: tripOf(SAM) }));
        },
        { onStale },
      );
      expect(await answer).toBeUndefined();
      expect(cached()).toBeUndefined();
      expect(onStale).not.toHaveBeenCalled();
    });

    it('nor with a new trip, which it doesn’t open', async () => {
      const { now, dale, cached } = late(useCreateTrip);
      server.use(
        http.post('*/api/trips', () => {
          dale();
          return HttpResponse.json({ trip: tripOf(SAM) });
        }),
      );
      let id: number | null = 0;
      await act(async () => {
        id = await now.create({ name: 'Lake', from: '2026-12-26', to: '2026-12-29', hunts: [] });
      });
      expect(id).toBeNull();
      expect(cached()).toBeUndefined();
    });
  });

  it('starts New trip afresh: what Sam typed and ticked isn’t Dale’s to send', async () => {
    signIn(SAM);
    const taps = userEvent.setup();
    const queryClient = createQueryClient({ retry: false });
    render(<App router={createAppRouter('/trips/new')} queryClient={queryClient} />);
    await taps.click(await screen.findByRole('checkbox', { name: /Add a place/ }));
    const name = screen.getByRole('textbox', { name: 'Name' });
    await taps.clear(name);
    await taps.type(name, 'Secret honey hole');
    signIn(DALE);
    act(() => {
      queryClient.setQueryData(['me'], me(DALE));
    });
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: 'Name' })).not.toHaveValue('Secret honey hole');
    });
    expect(await screen.findByRole('checkbox', { name: /Add a place/ })).not.toBeChecked();
  });
});
