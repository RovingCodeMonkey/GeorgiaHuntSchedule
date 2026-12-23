import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { nextDay, previousDay } from '../../src/domain/mark-days.js';
import type { FreeDaysResponse } from '../../src/http/rpc.js';
import { georgiaToday } from '../../src/lib/georgia-today.js';
import { createLogger } from '../../src/lib/logger.js';
import { authApp, signedInUser, type AuthApp } from '../helpers/auth.js';
import { memoryStores } from '../helpers/stores.js';

const PATH = '/api/me/free-days';
const TODAY = georgiaToday();
/** The day `n` days from today. */
const ahead = (n: number): string => {
  let day = TODAY;
  for (let i = 0; i < n; i++) day = nextDay(day);
  return day;
};
const r = (from: string, to: string) => ({ from, to });

describe('/api/me/free-days with sign-in off', () => {
  const app = createApp({
    config: loadConfig({ LLM_PROVIDER: 'none' }),
    logger: createLogger('error'),
    profile: georgiaProfile,
    llm: null,
    stores: memoryStores(),
  });

  it('has no free-days routes (404)', async () => {
    expect((await app.request(PATH)).status).toBe(404);
    expect((await app.request(PATH, { method: 'PATCH' })).status).toBe(404);
  });
});

describe('/api/me/free-days', () => {
  let ctx: AuthApp;
  let ann: string;
  let annId: string;
  let bob: string;
  beforeAll(async () => {
    ctx = authApp();
    ({ cookie: ann, userId: annId } = await signedInUser(ctx, { email: 'ann@example.org', role: 'user' }));
    bob = (await signedInUser(ctx, { email: 'bob@example.org', role: 'user' })).cookie;
  });

  const list = async (cookie: string) =>
    ((await (await ctx.request(PATH, { cookie })).json()) as FreeDaysResponse).days;
  const patch = (cookie: string, json: unknown) => ctx.request(PATH, { method: 'PATCH', json, cookie });

  it('starts empty, never cached', async () => {
    const res = await ctx.request(PATH, { cookie: ann });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(((await res.json()) as FreeDaysResponse).days).toEqual([]);
  });

  it('adds and takes off days, merged, and returns the new list', async () => {
    const add = await patch(ann, { add: [r(ahead(2), ahead(4)), r(ahead(5), ahead(12))] });
    expect(add.status).toBe(200);
    expect(((await add.json()) as FreeDaysResponse).days).toEqual([r(ahead(2), ahead(12))]);

    const off = await patch(ann, { remove: [r(ahead(4), ahead(6))] });
    expect(((await off.json()) as FreeDaysResponse).days).toEqual([r(ahead(2), ahead(3)), r(ahead(7), ahead(12))]);
    expect(await list(ann)).toEqual([r(ahead(2), ahead(3)), r(ahead(7), ahead(12))]);
  });

  it('keeps each user’s days their own', async () => {
    await patch(bob, { add: [r(ahead(20), ahead(21))] });
    expect(await list(bob)).toEqual([r(ahead(20), ahead(21))]);
    expect(await list(ann)).not.toContainEqual(r(ahead(20), ahead(21)));
  });

  it('drops days before today', async () => {
    const res = await patch(bob, { add: [r(previousDay(previousDay(TODAY)), TODAY)] });
    expect(((await res.json()) as FreeDaysResponse).days).toEqual([r(TODAY, TODAY), r(ahead(20), ahead(21))]);
  });

  it('refuses a day too far ahead, a bad body and too many runs, changing nothing (400)', async () => {
    const before = await list(ann);
    expect((await patch(ann, { add: [r(ahead(800), ahead(800))] })).status).toBe(400);
    expect((await patch(ann, {})).status).toBe(400);
    expect((await patch(ann, { add: [r(ahead(3), ahead(2))] })).status).toBe(400);
    expect((await patch(ann, { days: [r(ahead(2), ahead(2))] })).status).toBe(400);
    const many = Array.from({ length: 201 }, (_, i) => r(ahead(30 + 2 * i), ahead(30 + 2 * i)));
    expect((await patch(ann, { add: many })).status).toBe(400);
    expect(await list(ann)).toEqual(before);
  });

  it('needs a sign-in (401)', async () => {
    expect((await ctx.request(PATH)).status).toBe(401);
    expect((await ctx.request(PATH, { method: 'PATCH', json: { add: [r(ahead(2), ahead(2))] } })).status).toBe(401);
  });

  it('goes with the account when the user is deleted', async () => {
    await patch(ann, { add: [r(ahead(2), ahead(2))] });
    const adapter = ctx.database.authDatabase({});
    await adapter.delete({ model: 'user', where: [{ field: 'id', value: annId }] });
    expect(await ctx.stores.freeDays.list(annId)).toEqual([]);
  });
});
