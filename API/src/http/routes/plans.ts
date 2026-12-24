import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { z } from 'zod';
import { DayRangeSchema } from '../../domain/mark-days.js';
import {
  SeasonPlanInputSchema,
  type PlanQuotaDeadlineDto,
  type PlanRutSourceDto,
  type SeasonPlanResult,
} from '../../domain/season-plan.js';
import { buildSeasonPlan, resolvePlanHunts } from '../../services/season-plan.js';
import type { HuntDto } from '../dto/hunts.js';
import { huntDtos } from '../hunt-dtos.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';

export const MAX_RESOLVE_ITEMS = 60;

export const PlanResolveItemSchema = z.object({
  hunt_id: z.number().int().positive(),
  start_date: z.iso.date().nullable().default(null),
  days: z.array(DayRangeSchema).min(1).max(60).nullable().default(null),
  mark: z.enum(['going', 'interested']).default('going'),
});

export const PlanResolveInputSchema = z.object({
  items: z.array(PlanResolveItemSchema).min(1).max(MAX_RESOLVE_ITEMS),
});

export interface ResolvedPlanItemDto {
  readonly hunt_id: number;
  readonly mark: 'going' | 'interested';
  readonly days: readonly { readonly from: string; readonly to: string }[] | null;
  readonly changed: boolean;
  readonly message: string | null;
  readonly hunt: HuntDto | null;
  readonly alternatives: readonly HuntDto[];
}

export interface PlanResolveResponse {
  readonly items: readonly ResolvedPlanItemDto[];
  readonly quota_deadlines: readonly PlanQuotaDeadlineDto[];
  readonly rut_source: PlanRutSourceDto | null;
}

/**
 * POST /api/plans/build    Builds a deterministic season plan (POST so any location stays out of URLs).
 * POST /api/plans/resolve  Resolves plan-link items against the current DB, checking for drift and loading alternatives.
 */
export const planRoutes = new Hono<AppEnv>()
  .post('/build', zValidator('json', SeasonPlanInputSchema, rejectInvalid), async (c) => {
    // Request body may include a location: never cache or log it.
    c.header('Cache-Control', 'no-store');
    const result: SeasonPlanResult = await buildSeasonPlan(c.var.deps.stores, c.var.deps.profile, c.req.valid('json'));
    return c.json(result);
  })
  .post('/resolve', zValidator('json', PlanResolveInputSchema, rejectInvalid), async (c) => {
    c.header('Cache-Control', 'no-store');
    const { items } = c.req.valid('json');
    const { stores, profile } = c.var.deps;
    const resolved = await resolvePlanHunts(stores, profile, items);
    const toEnrich = resolved.items.flatMap((item) => [...(item.hunt ? [item.hunt] : []), ...item.alternatives]);
    const unique = [...new Map(toEnrich.map((h) => [h.id, h])).values()];
    const dtos = new Map((await huntDtos(stores, unique, profile.trophy)).map((d) => [d.id, d]));

    const body: PlanResolveResponse = {
      items: resolved.items.map((item) => ({
        hunt_id: item.hunt_id,
        mark: item.mark,
        days: item.days,
        changed: item.changed,
        message: item.message,
        hunt: item.hunt ? (dtos.get(item.hunt.id) ?? null) : null,
        alternatives: item.alternatives.flatMap((alt) => {
          const dto = dtos.get(alt.id);
          return dto ? [dto] : [];
        }),
      })),
      quota_deadlines: resolved.quota_deadlines,
      rut_source: resolved.rut_source,
    };
    return c.json(body);
  });
