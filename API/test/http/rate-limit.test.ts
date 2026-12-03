import { Hono } from 'hono';
import { requestId } from 'hono/request-id';
import { describe, expect, it } from 'vitest';
import { errorHandler } from '../../src/http/middleware/error-handler.js';
import { isRead, rateLimit } from '../../src/http/middleware/rate-limit.js';
import type { AppDeps, AppEnv } from '../../src/http/types.js';
import { createLogger } from '../../src/lib/logger.js';

/** A tiny app: the user comes from an `x-user` header, the clock from `clock.now`. */
function limitedApp(clock: { now: number }) {
  const deps = {
    config: { auth: null, clientAddress: { header: 'x-forwarded-for', trustedProxies: [] } },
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
    .use(rateLimit({ max: 2, windowMs: 60_000, skip: isRead, now: () => clock.now }))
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
});
