import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { PlanBuildSchema, PlanResolveSchema } from '../../domain/season-plan-request.js';
import { georgiaToday } from '../../lib/georgia-today.js';
import { whileUnchanged } from '../../services/hunt-lists.js';
import { buildSeasonPlan, resolvePlanItems, type SeasonPlanResult } from '../../services/season-plan.js';
import {
  toPlanBuildResponse,
  type PlanBuildResponse,
  type PlanItemDto,
  type PlanResolveResponse,
} from '../dto/plans.js';
import { huntCards } from '../hunt-cards.js';
import { cachedJson } from '../response-cache.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';
import { huntDtos } from './hunts.js';

/**
 * POST /api/plans/build     a season plan: which hunt to be at on each of the days asked for, with alternatives, the
 *                           days left open and the quota hunts worth applying for (`services/season-plan.ts`)
 * POST /api/plans/resolve   a plan's hunts as they are now; `changed` when one is gone or no longer has the plan's days
 *
 * Both are the same for everyone, signed in or not. They take a body, so a location stays out of the address, and
 * their answers are never kept: the days and the place are one person's.
 */
export const planRoutes = new Hono<AppEnv>()
  .post('/build', zValidator('json', PlanBuildSchema, rejectInvalid), (c) => {
    const input = c.req.valid('json');
    const { deps, responseCache: memory } = c.var;
    const { stores, profile } = deps;
    return cachedJson(c, null, async (): Promise<PlanBuildResponse> => {
      const build = (): Promise<SeasonPlanResult> =>
        buildSeasonPlan({ stores, memory, quotaDeadlines: profile.quotaDeadlines, today: georgiaToday() }, input);
      // Once more when the data changed meanwhile.
      return toPlanBuildResponse((await whileUnchanged(memory, build)) ?? (await build()), input);
    });
  })
  .post('/resolve', zValidator('json', PlanResolveSchema, rejectInvalid), (c) => {
    const { season, items } = c.req.valid('json');
    const { deps, responseCache } = c.var;
    const { stores, profile } = deps;
    return cachedJson(c, null, async (): Promise<PlanResolveResponse> => {
      const resolve = async (): Promise<PlanItemDto[]> => {
        const hunts = (await resolvePlanItems(stores, season, items)).flatMap((h) => (h ? [h] : []));
        const byId = new Map(hunts.map((h) => [h.id, h]));
        const cards = await huntCards(
          responseCache,
          hunts.map((h) => ({ id: h.id, miles: null })),
          (ids) =>
            huntDtos(
              stores,
              ids.flatMap((id) => byId.get(id) ?? []),
              profile.trophy,
            ),
        );
        const cardOf = new Map(cards.map((card) => [card.id, card]));
        return items.map((item) => {
          const hunt = cardOf.get(item.hunt_id) ?? null;
          return { hunt_id: item.hunt_id, status: hunt ? 'current' : 'changed', hunt };
        });
      };
      return { items: (await whileUnchanged(responseCache, resolve)) ?? (await resolve()) };
    });
  });
