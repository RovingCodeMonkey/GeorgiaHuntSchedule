import { Hono } from 'hono';
import type { AppEnv } from '../types.js';

export const healthRoutes = new Hono<AppEnv>().get('/', (c) => {
  const { llm } = c.var.deps;
  return c.json({
    status: 'ok',
    uptimeSeconds: Math.round(process.uptime()),
    llm: llm ? llm.name : 'disabled',
  });
});
