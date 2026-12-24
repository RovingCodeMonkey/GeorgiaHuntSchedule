import { Hono } from 'hono';
import type { AppEnv } from '../types.js';

/**
 * Liveness for load balancers and uptime checks: 200 only when the database answers a query and people overdue on
 * trips are being looked for, 503 otherwise (no error detail leaves the server; the cause is logged).
 */
export const healthRoutes = new Hono<AppEnv>().get('/', async (c) => {
  const { llm, stores, config, logger, dueTimer } = c.var.deps;
  const version = config.appVersion;
  try {
    const db = await stores.health();
    if (dueTimer && !dueTimer.healthy()) {
      logger.error('health check: nobody overdue on a trip has been looked for in 5 minutes');
      return c.json(
        { status: 'error' as const, version, db: { ok: true as const }, trips: { ok: false as const } },
        503,
      );
    }
    return c.json({
      status: 'ok' as const,
      version,
      uptimeSeconds: Math.round(process.uptime()),
      llm: llm ? llm.name : 'disabled',
      db: { ok: true as const, latestMigrationAt: db.latestMigrationAt },
    });
  } catch (err) {
    logger.error('health check: database unavailable', { err });
    return c.json({ status: 'error' as const, version, db: { ok: false as const } }, 503);
  }
});
