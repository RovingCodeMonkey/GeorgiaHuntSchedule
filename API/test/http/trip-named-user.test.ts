/**
 * A page left open by someone who signed out sends whoever's sign-in the browser has now. Every trip route that changes
 * something refuses that, and so does signing out. The routes are read from the routers, so a new one is covered by itself.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { TRIP_USER_HEADER } from '../../src/domain/trip-user.js';
import type { TripChangesResponse, TripResponse } from '../../src/http/rpc.js';
import { tripFollowerRoutes } from '../../src/http/routes/trip-followers.js';
import { tripRoutes } from '../../src/http/routes/trips.js';
import { APP_URL, authApp, cookiesFrom, PASSWORD, signedInUser, type AuthApp } from '../helpers/auth.js';

type Person = Awaited<ReturnType<typeof signedInUser>>;

/** "POST /:tripId/items", once each. `ALL` is middleware. */
const changing = (router: { readonly routes: readonly { readonly method: string; readonly path: string }[] }) => [
  ...new Set(router.routes.filter((r) => r.method !== 'ALL' && r.method !== 'GET').map((r) => `${r.method} ${r.path}`)),
];
const ROUTES = [...changing(tripRoutes), ...changing(tripFollowerRoutes)];

describe('a trip request that changes something names its user', () => {
  let ctx: AuthApp;
  let sam: Person;
  let dale: Person;
  let tripId = 0;

  /** From a page that says it is `named`'s, with Dale's sign-in. */
  const fromPage = (method: string, url: string, named: string | null) =>
    ctx.app.request(url, {
      method,
      headers: {
        Origin: APP_URL,
        Cookie: dale.cookie,
        'Content-Type': 'application/json',
        ...(named === null ? {} : { [TRIP_USER_HEADER]: named }),
      },
      body: '{}',
    });
  const urlOf = (path: string) =>
    `/api/trips${path === '/' ? '' : path}`.replace(':tripId', String(tripId)).replaceAll(/:[a-zA-Z]+/g, '1');
  /** The trip with its whole log, and the list of trips. */
  const everything = async () => {
    const read = async (url: string) => (await ctx.request(url, { cookie: sam.cookie })).json();
    const { trip } = (await read(`/api/trips/${String(tripId)}`)) as TripResponse;
    const log = (await read(`/api/trips/${String(tripId)}/changes?after=0`)) as TripChangesResponse;
    return { trip, log, all: await read('/api/trips') };
  };

  beforeAll(async () => {
    ctx = authApp();
    sam = await signedInUser(ctx, { email: 'sam@example.org', role: 'user' });
    dale = await signedInUser(ctx, { email: 'dale@example.org', role: 'user' });
    await ctx.stores.friends.request(sam.userId, dale.userId);
    await ctx.stores.friends.accept(dale.userId, sam.userId);
    const today = new Date().toISOString().slice(0, 10);
    ({ id: tripId } = await ctx.stores.trips.create(
      sam.userId,
      { name: 'Camp', from: today, to: today, hunts: [], invite: [dale.userId], note: '' },
      today,
    ));
    await ctx.stores.trips.setMe(tripId, dale.userId, { status: 'going' });
  });

  it('finds the routes of both routers', () => {
    expect(ROUTES).toEqual(
      expect.arrayContaining([
        'POST /',
        'DELETE /:tripId',
        'PUT /:tripId/me',
        'PUT /:tripId/seen',
        'POST /:tripId/people/:userId/heard',
        'POST /:tripId/followers',
        'POST /:tripId/following/:followerId/heard',
      ]),
    );
  });

  it.each(ROUTES)('%s: 401 from someone else’s page, 400 from one that doesn’t say', async (route) => {
    const [method = '', path = ''] = route.split(' ');
    const before = await everything();

    const others = await fromPage(method, urlOf(path), sam.userId);
    expect(others.status).toBe(401);
    expect(await others.text()).not.toContain(dale.userId);

    const unnamed = await fromPage(method, urlOf(path), null);
    expect(unnamed.status).toBe(400);
    // Not the 400 for what is in it: it is refused before that is looked at.
    expect(await unnamed.text()).toContain('This page is out of date');

    expect(await everything()).toEqual(before);
  });

  it('gets no further with a made-up name, and the header lets nobody in', async () => {
    const url = `/api/trips/${String(tripId)}/me`;
    expect((await fromPage('PUT', url, 'nobody')).status).toBe(401);
    expect((await fromPage('PUT', url, '')).status).toBe(401);
    const signedOut = await ctx.app.request(url, {
      method: 'PUT',
      headers: { Origin: APP_URL, 'Content-Type': 'application/json', [TRIP_USER_HEADER]: sam.userId },
      body: JSON.stringify({ status: 'left' }),
    });
    expect(signedOut.status).toBe(401);
  });

  it('answers a page that only reads, unless it says it is someone else’s', async () => {
    const url = `/api/trips/${String(tripId)}`;
    const read = (headers: Record<string, string>) => ctx.request(url, { cookie: dale.cookie, headers });
    expect((await read({})).status).toBe(200);
    expect((await read({ [TRIP_USER_HEADER]: dale.userId })).status).toBe(200);
    expect((await read({ [TRIP_USER_HEADER]: sam.userId })).status).toBe(401);
  });

  it('signs out only whom the page names, or whoever is here when it names nobody', async () => {
    const signOut = (named: string | null) => fromPage('POST', '/api/auth/sign-out', named);
    const whoIsIn = async () => (await ctx.request('/api/me', { cookie: dale.cookie })).text();

    const refused = await signOut(sam.userId);
    expect(refused.status).toBe(401);
    expect(refused.headers.get('set-cookie')).toBeNull();
    expect(refused.headers.get('clear-site-data')).toBeNull();
    expect(await whoIsIn()).toContain(dale.userId);

    expect((await signOut(dale.userId)).status).toBe(200);
    expect(await whoIsIn()).not.toContain(dale.userId);
    // Again, as after an answer that got lost.
    expect((await signOut(dale.userId)).status).toBe(200);

    dale = { ...dale, ...(await signInAgain()) };
    expect((await signOut(null)).status).toBe(200);
    expect(await whoIsIn()).not.toContain(dale.userId);
  });

  const signInAgain = async (): Promise<{ cookie: string }> => {
    const res = await ctx.request('/api/auth/sign-in/email', { json: { email: dale.email, password: PASSWORD } });
    expect(res.status).toBe(200);
    return { cookie: cookiesFrom(res) };
  };
});
