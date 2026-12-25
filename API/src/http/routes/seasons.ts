import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { z } from 'zod';
import { NotFoundError } from '../../domain/errors.js';
import type { SeasonPage } from '../../domain/season-pages.js';
import { listedAreas } from '../../services/public-pages.js';
import { seasonAnimal, seasonPage } from '../../services/season-pages.js';
import { cachedJson } from '../response-cache.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';

export interface SeasonAreasResponse {
  /** Every area with a hunt in the latest hunt year, A to Z. */
  readonly areas: readonly { readonly id: number; readonly name: string }[];
}

export interface SeasonPageResponse {
  /** null before any booklet is imported. */
  readonly page: SeasonPage | null;
}

const SeasonQuerySchema = z.object({ season: z.coerce.number().int().optional() });

/**
 * GET /api/seasons                   the areas the list of seasons links to
 * GET /api/seasons/:animal?season=   one animal's season page: 404 for an animal without one. A hunt year we don't hold
 *                                    answers with the latest
 */
export const seasonRoutes = new Hono<AppEnv>()
  .get('/', async (c) => {
    const build = async (): Promise<SeasonAreasResponse> => ({ areas: await listedAreas(c.var.deps.stores) });
    return cachedJson(c, { part: 'long', key: 'season-areas' }, build, { revalidate: true });
  })
  .get('/:animal', zValidator('query', SeasonQuerySchema, rejectInvalid), async (c) => {
    const { stores, profile } = c.var.deps;
    const animal = seasonAnimal(profile, c.req.param('animal'));
    if (!animal) throw new NotFoundError('No season page for that animal');
    const asked = c.req.valid('query').season;
    const held = await stores.hunts.seasons();
    const season = asked !== undefined && held.includes(asked) ? asked : (held.at(-1) ?? null);
    const build = async (): Promise<SeasonPageResponse> => {
      if (season === null) return { page: null };
      const { short: _short, ...page } = await seasonPage(stores, profile, animal, season);
      return { page };
    };
    // Few animals and few years, so a fixed list of answers.
    return cachedJson(c, { part: 'long', key: `season-page:${animal.key}:${String(season)}` }, build, {
      revalidate: true,
    });
  });
