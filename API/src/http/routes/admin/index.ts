import { zValidator } from '@hono/zod-validator';
import { Hono, type MiddlewareHandler } from 'hono';
import { AuditQuerySchema } from '../../../domain/admin.js';
import type { AuditEntry, SeasonStats } from '../../../domain/stores.js';
import { bodyAndTimeout } from '../../middleware/api-defaults.js';
import { allow, requireStaff } from '../../middleware/auth.js';
import { isRead, rateLimit } from '../../middleware/rate-limit.js';
import type { AppEnv } from '../../types.js';
import { rejectInvalid } from '../../validation.js';
import { adminBookletRoutes, BOOKLET_PAGE_CACHE } from './booklets.js';
import { adminDataRoutes } from './data.js';
import { adminHuntRoutes } from './hunts.js';
import { adminImportRoutes, type ImportRunSummary } from './imports.js';
import { adminJobRoutes } from './jobs.js';
import { adminLandChangeRoutes } from './land-changes.js';
import { adminLookupRoutes } from './lookups.js';
import { adminPublicLandRoutes } from './public-lands.js';
import { adminReportRoutes } from './reports.js';
import { adminUserRoutes } from './users.js';

export interface AdminOverview {
  readonly seasons: readonly SeasonStats[];
  readonly publicLands: { readonly total: number; readonly withoutLocation: number };
  readonly latestImport: ImportRunSummary | null;
}

export interface AuditPage {
  readonly total: number;
  readonly limit: number;
  readonly offset: number;
  readonly entries: readonly AuditEntry[];
}

/** Staff changes per user: generous for real work, a brake on a runaway script or stolen session. */
export const ADMIN_WRITE_LIMIT = { max: 120, windowMs: 60_000 } as const;

/** Room for booklet PDFs and area shapes, and time for a throttled fetch from DNR. */
const staffBodyAndTimeout: MiddlewareHandler<AppEnv> = (c, next) => {
  const { maxUploadBytes, requestTimeoutMs } = c.var.deps.config;
  return bodyAndTimeout(maxUploadBytes, requestTimeoutMs)(c, next);
};

/**
 * Everything under /api/admin. `requireStaff` guards the whole router (signed in, admin-area
 * access, MFA, sign-in under 12 hours) and `rateLimit` caps changes per user; each route then names its own permission with `allow`.
 * A test walks every route here to prove both.
 */
export const adminRoutes = new Hono<AppEnv>()
  .use('*', async (c, next) => {
    await next();
    // Booklet page pictures keep their own private day-long cache; every other answer is never stored.
    if (c.res.headers.get('Cache-Control') !== BOOKLET_PAGE_CACHE) c.header('Cache-Control', 'no-store');
  })
  .use('*', requireStaff)
  .use('*', rateLimit({ ...ADMIN_WRITE_LIMIT, skip: isRead }))
  .use('*', staffBodyAndTimeout) // after `requireStaff`: a body sent without its length is read into memory here
  .get('/overview', allow({ hunt: ['read'] }), async (c) => {
    const { stores } = c.var.deps;
    const [seasons, lands, imports] = await Promise.all([
      stores.hunts.seasonStats(),
      stores.publicLands.listDetailed(),
      stores.hunts.listImports(),
    ]);
    const latest = imports[0];
    let latestImport: ImportRunSummary | null = null;
    if (latest) {
      const { warnings, ...run } = latest;
      latestImport = { ...run, warningCount: warnings.length };
    }
    const overview: AdminOverview = {
      seasons,
      publicLands: { total: lands.length, withoutLocation: lands.filter((l) => l.geometries.length === 0).length },
      latestImport,
    };
    return c.json(overview);
  })
  .get('/audit', allow({ audit: ['read'] }), zValidator('query', AuditQuerySchema, rejectInvalid), async (c) => {
    const q = c.req.valid('query');
    const { total, entries } = await c.var.deps.stores.audit.list({
      ...(q.entity === undefined ? {} : { entity: q.entity }),
      ...(q.entity_id === undefined ? {} : { entityId: q.entity_id }),
      ...(q.actor === undefined ? {} : { actorUserId: q.actor }),
      limit: q.limit,
      offset: q.offset,
    });
    const page: AuditPage = { total, limit: q.limit, offset: q.offset, entries };
    return c.json(page);
  })
  .route('/hunts', adminHuntRoutes)
  .route('/lookups', adminLookupRoutes)
  .route('/public-lands', adminPublicLandRoutes)
  .route('/land-changes', adminLandChangeRoutes)
  .route('/imports', adminImportRoutes)
  .route('/booklets', adminBookletRoutes)
  .route('/jobs', adminJobRoutes)
  .route('/data', adminDataRoutes)
  .route('/users', adminUserRoutes)
  .route('/reports', adminReportRoutes);
