import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { IdParamSchema, NearQuerySchema } from '../../domain/api.js';
import { LandBookletQuerySchema, type LandBookletDto } from '../../domain/booklet.js';
import { NotFoundError } from '../../domain/errors.js';
import type { Stores } from '../../domain/stores.js';
import { landBooklet } from '../../services/booklet.js';
import {
  cachedLandOutlinesPayload,
  areaLand,
  type AreaLand,
  type CachedLandOutlinesPayload,
  type LandOutlinesResponse,
} from '../../services/public-lands.js';
import { EncodedJson } from '../encoded-json.js';
import { cachedJson } from '../response-cache.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';

/** One public land as the area page shows it (built by `areaLand`). */
export type PublicLandDto = AreaLand;

/**
 * The outlines' compressed copies. They have their own check instead of the public data's token: the payload stays the
 * same object until a shape changes, so a hunt edit doesn't repeat the compression.
 */
const encodedOutlines = new WeakMap<CachedLandOutlinesPayload, EncodedJson>();
/** The newest copies. A write by another process makes a new payload, most often with the same shapes. */
const latestOutlines = new WeakMap<Stores, EncodedJson>();

function encodeOutlines(stores: Stores, payload: CachedLandOutlinesPayload): EncodedJson {
  const fresh = EncodedJson.ofText(payload.json);
  const latest = latestOutlines.get(stores);
  const body = latest?.etag === fresh.etag ? latest : fresh;
  latestOutlines.set(stores, body);
  encodedOutlines.set(payload, body);
  return body;
}

/**
 * GET /api/public-lands/near?lat=&lon=&radius_miles=&animal=&limit=
 *   Public lands within the radius, closest first (distance to the nearest of each land's shapes).
 * GET /api/public-lands/outlines
 *   Every drawn outline for the search map (`landOutlines`: published or staff's shapes, no `parent`
 *   guesses), one MultiPolygon per land. The same for everyone (the Web keeps the results' lands);
 *   compressed once (about 2.5 MB raw; gzip, then Brotli when it is ready) and revalidated by a weak ETag, since only
 *   staff and seed loads change it.
 * GET /api/public-lands/:id
 *   One land for its area page: name, type, counties, zones, map point and outline. ETag-revalidated:
 *   lands change only with staff edits and imports.
 * GET /api/public-lands/:id/booklet?season=
 *   The booklet listings the land's hunts of that year come from, in booklet order (`LandBookletDto`;
 *   none for a year without excerpts). ETag-revalidated: excerpts change only with a booklet.
 */
export const publicLandRoutes = new Hono<AppEnv>()
  .get('/outlines', async (c) => {
    const { logger, stores } = c.var.deps;
    const payload = await cachedLandOutlinesPayload(stores);
    const known = encodedOutlines.get(payload);
    c.set('cacheState', known ? 'hit' : 'miss');
    const body = known ?? encodeOutlines(stores, payload);
    body.prepareBrotli((err) => {
      logger.warn('outlines not compressed with Brotli', { err });
    });
    return body.send<LandOutlinesResponse>(c, { revalidate: true });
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
  .get('/:id', zValidator('param', IdParamSchema, rejectInvalid), (c) => {
    const { id } = c.req.valid('param');
    const { stores, profile } = c.var.deps;
    const build = async (): Promise<PublicLandDto> => {
      const body = await areaLand(stores, id, profile.feralHogs, profile.trophy);
      if (!body) throw new NotFoundError(`No public land ${String(id)}`);
      return body;
    };
    // Kept from the first visit: there are only so many lands, and building one reads a dozen tables.
    const entry = { part: 'searches', key: `land:${String(id)}`, keepFirst: true } as const;
    return cachedJson(c, entry, build, { revalidate: true });
  })
  .get(
    '/:id/booklet',
    zValidator('param', IdParamSchema, rejectInvalid),
    zValidator('query', LandBookletQuerySchema, rejectInvalid),
    (c) => {
      const { id } = c.req.valid('param');
      const { season } = c.req.valid('query');
      const { stores } = c.var.deps;
      const build = async (): Promise<LandBookletDto> => {
        if (!(await stores.publicLands.get(id))) throw new NotFoundError(`No public land ${String(id)}`);
        return landBooklet(stores, id, season);
      };
      const key = `land-booklet:${String(id)}:${String(season)}`;
      return cachedJson(c, { part: 'searches', key }, build, { revalidate: true });
    },
  );
