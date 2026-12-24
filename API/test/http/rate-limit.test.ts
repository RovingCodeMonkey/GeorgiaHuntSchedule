import { Hono } from 'hono';
import { requestId } from 'hono/request-id';
import { describe, expect, it } from 'vitest';
import { errorHandler } from '../../src/http/middleware/error-handler.js';
import { isRead, rateLimit } from '../../src/http/middleware/rate-limit.js';
import type { AppDeps, AppEnv } from '../../src/http/types.js';
import type { Stores } from '../../src/domain/stores.js';
import { createLogger } from '../../src/lib/logger.js';
import { memoryStores } from '../helpers/stores.js';

const HOUR = 60 * 60_000;

/** A tiny app: the user comes from an `x-user` header, the clock from `clock.now`. */
function limitedApp(
  clock: { now: number },
  limit: Parameters<typeof rateLimit>[0] = { max: 2, windowMs: 60_000 },
  stores: Stores = memoryStores(),
) {
  const deps = {
    config: { auth: null, clientAddress: { header: 'x-forwarded-for', trustedProxies: [] } },
    stores,
  } as unknown as AppDeps;
  return new Hono<AppEnv>()
    .use(requestId())
    .use(async (c, next) => {
      c.set('deps', deps);
      c.set('log', createLogger('error'));
      const user = c.req.header('x-user');
      if (user) c.set('session', { user: { id: user } } as never);
      await next();
    })
    .use(rateLimit({ ...limit, skip: isRead, now: () => clock.now }))
    .get('/thing', (c) => c.json({ ok: true }))
    .post('/thing', (c) => c.json({ ok: true }))
    .post('/thing/search', (c) => c.json({ ok: true }))
    .onError(errorHandler);
}

const post = (app: ReturnType<typeof limitedApp>, user: string, path = '/thing') =>
  app.request(path, { method: 'POST', headers: { 'x-user': user } });

describe('rateLimit', () => {
  it('refuses writes over the limit with 429 and Retry-After, per user, until the window passes', async () => {
    const clock = { now: 1_000_000 };
    const app = limitedApp(clock);
    expect((await post(app, 'a')).status).toBe(200);
    clock.now += 10_000;
    expect((await post(app, 'a')).status).toBe(200);

    const refused = await post(app, 'a');
    expect(refused.status).toBe(429);
    expect(refused.headers.get('Retry-After')).toBe('50');
    expect(await refused.json()).toMatchObject({ error: { code: 'RATE_LIMITED' } });

    expect((await post(app, 'b')).status).toBe(200); // someone else is counted separately

    clock.now += 50_001; // the first write has left the window
    expect((await post(app, 'a')).status).toBe(200);
  });

  it('never counts reads or searches', async () => {
    const app = limitedApp({ now: 0 });
    for (let i = 0; i < 5; i++) {
      expect((await app.request('/thing', { headers: { 'x-user': 'a' } })).status).toBe(200);
      expect((await post(app, 'a', '/thing/search')).status).toBe(200);
    }
    expect((await post(app, 'a')).status).toBe(200);
  });

  it('keeps separate counts for separate apps', async () => {
    const clock = { now: 0 };
    const first = limitedApp(clock);
    const second = limitedApp(clock);
    await post(first, 'a');
    await post(first, 'a');
    expect((await post(first, 'a')).status).toBe(429);
    expect((await post(second, 'a')).status).toBe(200);
  });

  it('keeps limits of an hour or more in the database, so a restart does not reset them', async () => {
    const clock = { now: 1_000_000 };
    const stores = memoryStores();
    const daily = { name: 'test-daily', max: 2, windowMs: 24 * HOUR };
    const before = limitedApp(clock, daily, stores);
    expect((await post(before, 'a')).status).toBe(200);
    expect((await post(before, 'a')).status).toBe(200);

    const restarted = limitedApp(clock, daily, stores); // same database, fresh process
    const refused = await post(restarted, 'a');
    expect(refused.status).toBe(429);
    expect(refused.headers.get('Retry-After')).toBe(String(24 * 60 * 60));
    expect((await post(restarted, 'b')).status).toBe(200);

    // Another limit with the same numbers keeps its own count.
    expect((await post(limitedApp(clock, { ...daily, name: 'test-other' }, stores), 'a')).status).toBe(200);

    clock.now += 24 * HOUR; // both hits have left the window
    expect((await post(restarted, 'a')).status).toBe(200);
  });

  it('forgets the caller seen longest ago when too many are counted', async () => {
    const app = limitedApp({ now: 0 }, { max: 1, windowMs: 60_000, maxKeys: 2 });
    expect((await post(app, 'a')).status).toBe(200);
    expect((await post(app, 'b')).status).toBe(200);
    expect((await post(app, 'a')).status).toBe(429); // seen again, so b is now the oldest
    expect((await post(app, 'c')).status).toBe(200);
    expect((await post(app, 'a')).status).toBe(429);
    expect((await post(app, 'b')).status).toBe(200); // forgotten, so counted from nothing
  });

  it('refuses to build a long limit without a name', () => {
    expect(() => rateLimit({ max: 5, windowMs: HOUR })).toThrow(/needs a name/);
  });
});
