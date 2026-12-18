import { Hono } from 'hono';
import type { AppEnv } from '../types.js';

/**
 * Liveness for load balancers and uptime checks: 200 only when the database answers a query,
 * 503 otherwise (no error detail leaves the server; the cause is logged).
 */
export const healthRoutes = new Hono<AppEnv>().get('/', async (c) => {
  const { llm, stores, config, logger } = c.var.deps;
  const version = config.appVersion;
  try {
    const db = await stores.health();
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
