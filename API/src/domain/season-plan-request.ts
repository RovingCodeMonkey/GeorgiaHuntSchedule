/** Bodies of the plan routes (`POST /api/plans/build` and `/resolve`). Anyone may call them, so every list is bounded. */
import { z } from 'zod';
import { WeekdaySchema, type Weekday } from './hunt.js';
import { MAX_FILTER_VALUE_LENGTH, MAX_RADIUS_MILES } from './hunt-search.js';
import { DayRangeSchema, DayRangesSchema, type DayRange } from './mark-days.js';
import { PLAN_PRIORITIES, type PlanPriority } from './season-plan.js';

/** Sets of days in one request, and runs of days to avoid. */
export const MAX_PLAN_DAY_SETS = 60;
/** Animals, and weapons, in one request: with the days, they decide how long a plan takes to work out. */
export const MAX_PLAN_NAMES = 12;
export const MAX_PLAN_TRIPS = 100;
export const DEFAULT_TRIP_DAYS = 7;
export const MAX_TRIP_DAYS = 30;
/** Hunts in one plan link. */
export const MAX_PLAN_ITEMS = 60;

/** Dates, weekdays, or both: the weekdays inside the dates ("weekends in November"). */
export interface PlanDaySet {
  readonly dates: DayRange | null;
  readonly weekdays: readonly Weekday[] | null;
}

export interface SeasonPlanInput {
  /** The season's first calendar year; null: the newest one held. */
  readonly season: number | null;
  readonly animals: readonly string[];
  /** Empty: any weapon. */
  readonly weapons: readonly string[];
  /** All of these together; null: no days were named. */
  readonly days: readonly PlanDaySet[] | null;
  readonly avoid: readonly DayRange[];
  readonly maxTripDays: number;
  readonly priorities: readonly PlanPriority[];
  readonly near: { readonly lat: number; readonly lon: number } | null;
  readonly maxMiles: number | null;
  readonly maxTrips: number | null;
  readonly includeSpecialty: boolean;
}

const names = z.array(z.string().trim().min(1).max(MAX_FILTER_VALUE_LENGTH)).max(MAX_PLAN_NAMES);
const seasonYear = z.number().int().min(1900).max(2200);

const DaySetSchema = z
  .object({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    weekdays: z.array(WeekdaySchema).min(1).max(WeekdaySchema.options.length).optional(),
  })
  .strict()
  .refine((d) => (d.from === undefined) === (d.to === undefined), { error: 'Give "from" and "to" together' })
  .refine((d) => d.from !== undefined || d.weekdays !== undefined, { error: 'Give dates, weekdays, or both' })
  .refine((d) => d.from === undefined || d.to === undefined || d.from <= d.to, {
    error: '"from" must not be after "to"',
  })
  .transform((d): PlanDaySet => ({
    dates: d.from === undefined || d.to === undefined ? null : { from: d.from, to: d.to },
    weekdays: d.weekdays ?? null,
  }));

/** POST /api/plans/build. */
export const PlanBuildSchema = z
  .object({
    season: seasonYear.optional(),
    animals: names.min(1).default(['Deer']),
    weapons: names.default([]),
    days: z.array(DaySetSchema).min(1).max(MAX_PLAN_DAY_SETS).optional(),
    avoid: z.array(DayRangeSchema).max(MAX_PLAN_DAY_SETS).default([]),
    max_trip_days: z.number().int().min(1).max(MAX_TRIP_DAYS).default(DEFAULT_TRIP_DAYS),
    priorities: z.array(z.enum(PLAN_PRIORITIES)).max(PLAN_PRIORITIES.length).default([]),
    near: z
      .object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) })
      .strict()
      .optional(),
    max_miles: z.number().positive().max(MAX_RADIUS_MILES).optional(),
    max_trips: z.number().int().min(1).max(MAX_PLAN_TRIPS).optional(),
    include_specialty: z.boolean().default(false),
  })
  .strict()
  .refine((b) => b.max_miles === undefined || b.near !== undefined, {
    error: 'max_miles needs near',
    path: ['max_miles'],
  })
  .transform((b): SeasonPlanInput => ({
    season: b.season ?? null,
    animals: b.animals,
    weapons: b.weapons,
    days: b.days ?? null,
    avoid: b.avoid,
    maxTripDays: b.max_trip_days,
    priorities: b.priorities,
    near: b.near ?? null,
    maxMiles: b.max_miles ?? null,
    maxTrips: b.max_trips ?? null,
    includeSpecialty: b.include_specialty,
  }));

/** One hunt of a plan as a link holds it. */
export interface PlanItem {
  readonly hunt_id: number;
  /** The hunt's first day when the plan was made: ids are only stable within one database, so it is a check. */
  readonly first_date: string;
  /** Null: the whole hunt (for example a quota hunt saved as Interested). */
  readonly days: readonly DayRange[] | null;
}

/** POST /api/plans/resolve. */
export const PlanResolveSchema = z
  .object({
    season: seasonYear,
    items: z
      .array(
        z
          .object({
            hunt_id: z.number().int().positive(),
            first_date: z.iso.date(),
            days: DayRangesSchema.nullable().default(null),
          })
          .strict(),
      )
      .min(1)
      .max(MAX_PLAN_ITEMS)
      .refine((items) => new Set(items.map((i) => i.hunt_id)).size === items.length, {
        error: 'A hunt is listed twice',
      }),
  })
  .strict();
