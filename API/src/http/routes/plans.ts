import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { quotaApplication } from '../../domain/quota-deadlines.js';
import { PlanBuildSchema, PlanResolveSchema } from '../../domain/season-plan-request.js';
import { georgiaToday } from '../../lib/georgia-today.js';
import { whileUnchanged } from '../../services/hunt-lists.js';
import {
  buildSeasonPlan,
  planItemAlternativeIds,
  resolvePlanItems,
  type SeasonPlanResult,
} from '../../services/season-plan.js';
import {
  toPlanBuildResponse,
  type PlanApplicationDto,
  type PlanBuildResponse,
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
      const today = georgiaToday();
      const resolve = async (): Promise<PlanResolveResponse> => {
        const resolvedHunts = await resolvePlanItems(stores, season, items);
        const altIdsPerItem = await planItemAlternativeIds(
          stores,
          responseCache,
          season,
          items.map((item, i) => ({ hunt: resolvedHunts[i] ?? null, days: item.days })),
        );
        const allIds = new Set<number>();
        for (const h of resolvedHunts) if (h) allIds.add(h.id);
        for (const ids of altIdsPerItem) for (const id of ids) allIds.add(id);

        // Cards are shared, so their hunts are read again: the ones above may be from before a change.
        const cards = await huntCards(
          responseCache,
          [...allIds].map((id) => ({ id, miles: null })),
          async (ids) => huntDtos(stores, await stores.hunts.getHunts(ids), profile.trophy),
        );
        const cardOf = new Map(cards.map((card) => [card.id, card]));

        const quotaMap = new Map<string, PlanApplicationDto>();
        for (const h of resolvedHunts) {
          if (!h?.specificationTags.includes('Quota')) continue;
          const app = quotaApplication(
            profile.quotaDeadlines.deadlines,
            { animal: h.animal, tags: h.specificationTags },
            season,
            today,
          );
          const key = `${app.animal}:${app.tag ?? ''}`;
          if (!quotaMap.has(key)) {
            quotaMap.set(key, {
              animal: app.animal,
              tag: app.tag,
              opens: app.opens,
              closes: app.closes,
              status: app.status,
              text: app.text,
            });
          }
        }
        const rutSeed = await stores.rut.active();
        return {
          items: items.map((item, i) => {
            const resolved = resolvedHunts[i] ?? null;
            const hunt = resolved ? (cardOf.get(resolved.id) ?? null) : null;
            const alternatives = hunt
              ? (altIdsPerItem[i] ?? []).flatMap((id) => {
                  const card = cardOf.get(id);
                  return card ? [card] : [];
                })
              : [];
            return { hunt_id: item.hunt_id, status: hunt ? 'current' : 'changed', hunt, alternatives };
          }),
          quota_url: profile.quotaDeadlines.url,
          quota_applications: [...quotaMap.values()],
          rut_source: rutSeed ? { name: rutSeed.source.name, url: rutSeed.source.url } : null,
        };
      };
      return (await whileUnchanged(responseCache, resolve)) ?? (await resolve());
    });
  });
