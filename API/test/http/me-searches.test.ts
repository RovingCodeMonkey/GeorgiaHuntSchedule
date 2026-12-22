import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { MeResponse, MySettingsResponse, SavedSearch, SavedSearchResponse } from '../../src/http/rpc.js';
import { createLogger } from '../../src/lib/logger.js';
import { authApp, signedInUser, type AuthApp } from '../helpers/auth.js';
import { memoryStores } from '../helpers/stores.js';

const SEARCH = '/api/me/searches/search';
const BEAR: SavedSearch = { animal: ['Bear'], when: 'any', view: 'map', sort: ['-start_date'] };

describe('/api/me/searches with sign-in off', () => {
  const app = createApp({
    config: loadConfig({ LLM_PROVIDER: 'none' }),
    logger: createLogger('error'),
    profile: georgiaProfile,
    llm: null,
    stores: memoryStores(),
  });

  it('has no saved-search routes (404)', async () => {
    expect((await app.request(SEARCH, { method: 'PUT' })).status).toBe(404);
    expect((await app.request(SEARCH, { method: 'DELETE' })).status).toBe(404);
  });
});

describe('/api/me/searches', () => {
  let ctx: AuthApp;
  let ann: string;
  let annId: string;
  let bob: string;
  beforeAll(async () => {
    ctx = authApp();
    ({ cookie: ann, userId: annId } = await signedInUser(ctx, { email: 'ann@example.org', role: 'user' }));
    bob = (await signedInUser(ctx, { email: 'bob@example.org', role: 'user' })).cookie;
  });

  const me = async (cookie: string) => ((await (await ctx.request('/api/me', { cookie })).json()) as MeResponse).user;
  const save = (cookie: string, search: unknown, path = SEARCH) =>
    ctx.request(path, { method: 'PUT', json: { search }, cookie });
  const settings = (cookie: string, json: unknown) => ctx.request('/api/me/settings', { method: 'PUT', json, cookie });

  it('starts with nothing saved and remembering on', async () => {
    expect(await me(ann)).toMatchObject({ remember_search: true, saved_search: null });
  });

  it('saves the search, returns it in /api/me to its owner only, and replaces it', async () => {
    const res = await save(ann, BEAR);
    expect(res.status).toBe(200);
    expect((await res.json()) as SavedSearchResponse).toEqual({ saved: true });
    expect((await me(ann))?.saved_search).toEqual(BEAR);
    expect((await me(bob))?.saved_search).toBeNull();

    await save(ann, { animal: ['Turkey'] });
    expect((await me(ann))?.saved_search).toEqual({ animal: ['Turkey'] });

    // "Only these" specialty kinds are kept with the search.
    const onlyQuota = { animal: ['Deer'], specialty: ['Quota'], specialty_only: true };
    expect((await save(ann, onlyQuota)).status).toBe(200);
    expect((await me(ann))?.saved_search).toEqual(onlyQuota);
  });

  it('forgets it', async () => {
    await save(ann, BEAR);
    const res = await ctx.request(SEARCH, { method: 'DELETE', cookie: ann });
    expect(res.status).toBe(200);
    expect((await me(ann))?.saved_search).toBeNull();
  });

  it.each([
    ['a shared location', { near: '33.75,-84.39' }],
    ['the hunt year', { season: 2025 }],
    ['the page number', { page: 2 }],
    ['the calendar day', { on: '2026-12-01' }],
    ['an unknown key', { colour: 'red' }],
    ['a bad date', { start_date: '12/01/2026' }],
  ])('refuses %s (400)', async (_what, search) => {
    expect((await save(ann, search)).status).toBe(400);
  });

  it('refuses a search over 4 KB and an unknown page', async () => {
    const big = { location_name: Array.from({ length: 30 }, (_, i) => `${'x'.repeat(190)} ${String(i)}`) };
    expect((await save(ann, big)).status).toBe(400);
    expect((await save(ann, BEAR, '/api/me/searches/harvest')).status).toBe(400);
  });

  it('needs a sign-in (401)', async () => {
    expect((await ctx.request(SEARCH, { method: 'PUT', json: { search: BEAR } })).status).toBe(401);
    expect((await ctx.request(SEARCH, { method: 'DELETE' })).status).toBe(401);
  });

  it('turning remembering off forgets the search and stores nothing until it is back on', async () => {
    await save(ann, BEAR);
    const off = await settings(ann, { remember_search: false });
    expect((await off.json()) as MySettingsResponse).toMatchObject({ remember_search: false });
    expect(await me(ann)).toMatchObject({ remember_search: false, saved_search: null });

    expect((await (await save(ann, BEAR)).json()) as SavedSearchResponse).toEqual({ saved: false });
    expect((await me(ann))?.saved_search).toBeNull();

    await settings(ann, { remember_search: true });
    await save(ann, BEAR);
    expect(await me(ann)).toMatchObject({ remember_search: true, saved_search: BEAR });
  });

  it('goes with the account when the user is deleted', async () => {
    await save(ann, BEAR);
    const adapter = ctx.database.authDatabase({});
    await adapter.delete({ model: 'user', where: [{ field: 'id', value: annId }] });
    expect(await ctx.stores.savedSearches.get(annId, 'search')).toBeNull();
    expect(await ctx.stores.savedSearches.getRemember(annId)).toBe(true);
  });
});
