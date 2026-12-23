import { zValidator } from '@hono/zod-validator';
import { Hono, type TypedResponse } from 'hono';
import { compress } from 'hono/compress';
import { etag } from 'hono/etag';
import { createMiddleware } from 'hono/factory';
import { IdParamSchema, NearQuerySchema } from '../../domain/api.js';
import { LandBookletQuerySchema, type LandBookletDto } from '../../domain/booklet.js';
import { NotFoundError } from '../../domain/errors.js';
import { landBooklet } from '../../services/booklet.js';
import {
  cachedLandOutlinesPayload,
  areaLand,
  type AreaLand,
  type LandOutlinesResponse,
} from '../../services/public-lands.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';

/** One public land as the area page shows it (built by `areaLand`). */
export type PublicLandDto = AreaLand;

function ifNoneMatchMatches(header: string | undefined, currentEtag: string): boolean {
  if (!header) return false;
  const trimmed = header.trim();
  if (trimmed === '*') return true;
  const stripWeak = (tag: string): string => tag.trim().replace(/^W\//i, '');
  const expected = stripWeak(currentEtag);
  return trimmed.split(',').some((part) => stripWeak(part) === expected);
}

/**
 * Sets the outlines' weak ETag and answers a matching `If-None-Match` with 304. A middleware (like
 * `etag()` on the other routes), so the route's RPC type is its 200 body alone.
 */
const revalidateOutlines = createMiddleware<AppEnv>(async (c, next) => {
  const payload = await cachedLandOutlinesPayload(c.var.deps.stores);
  c.header('ETag', payload.etag);
  c.header('Cache-Control', 'no-cache');
  if (ifNoneMatchMatches(c.req.header('If-None-Match'), payload.etag)) return c.body(null, 304);
  await next();
});

/**
 * GET /api/public-lands/near?lat=&lon=&radius_miles=&animal=&limit=
 *   Public lands within the radius, closest first (distance to the nearest of each land's shapes).
 * GET /api/public-lands/outlines
 *   Every drawn outline for the search map (`landOutlines`: published or staff's shapes, no `parent`
 *   guesses), one MultiPolygon per land. The same for everyone (the Web keeps the results' lands);
 *   gzipped (about 2.5 MB raw) and revalidated by a weak ETag, since only staff and seed loads change it.
 * GET /api/public-lands/:id
 *   One land for its area page: name, type, counties, zones, map point and outline. ETag-revalidated:
 *   lands change only with staff edits and imports.
 * GET /api/public-lands/:id/booklet?season=
 *   The booklet listings the land's hunts of that year come from, in booklet order (`LandBookletDto`;
 *   none for a year without excerpts). ETag-revalidated: excerpts change only with a booklet.
 */
export const publicLandRoutes = new Hono<AppEnv>()
  .get('/outlines', compress(), revalidateOutlines, async (c) => {
    // The JSON is serialized once (`cachedLandOutlinesPayload`); typed as `c.json` would type it, so
    // the RPC client knows the body.
    const payload = await cachedLandOutlinesPayload(c.var.deps.stores);
    const response = c.body(payload.json, 200, { 'Content-Type': 'application/json; charset=UTF-8' });
    return response as unknown as Response & TypedResponse<LandOutlinesResponse, 200, 'json'>;
  })
  .get('/near', zValidator('query', NearQuerySchema, rejectInvalid), async (c) => {
    const q = c.req.valid('query');
    const lands = await c.var.deps.stores.publicLands.findNear({
      lat: q.lat,
      lon: q.lon,
      radiusMiles: q.radius_miles,
      animal: q.animal,
      limit: q.limit,
    });
    return c.json({ count: lands.length, lands });
  })
  .get('/:id', etag(), zValidator('param', IdParamSchema, rejectInvalid), async (c) => {
    const { id } = c.req.valid('param');
    const body: PublicLandDto | null = await areaLand(
      c.var.deps.stores,
      id,
      c.var.deps.profile.feralHogs,
      c.var.deps.profile.trophy,
    );
    if (!body) throw new NotFoundError(`No public land ${String(id)}`);
    c.header('Cache-Control', 'no-cache');
    return c.json(body);
  })
  .get(
    '/:id/booklet',
    etag(),
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('query', LandBookletQuerySchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      const { season } = c.req.valid('query');
      const { stores } = c.var.deps;
      if (!(await stores.publicLands.get(id))) throw new NotFoundError(`No public land ${String(id)}`);
      const body: LandBookletDto = await landBooklet(stores, id, season);
      c.header('Cache-Control', 'no-cache');
      return c.json(body);
    },
  );
