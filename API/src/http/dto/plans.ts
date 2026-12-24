/** DTO interfaces and pure mappers for `/api/plans` responses: small, as assistants read them too. */
import type { Weekday } from '../../domain/hunt.js';
import type { DayRange } from '../../domain/mark-days.js';
import type { ApplicationStatus, QuotaApplication } from '../../domain/quota-deadlines.js';
import type { RutStageKey } from '../../domain/rut.js';
import type { SeasonPlanInput } from '../../domain/season-plan-request.js';
import { rutOnDays, type OpenDaysReason, type PlannedDays } from '../../domain/season-plan.js';
import { planTotals, type SeasonPlanResult } from '../../services/season-plan.js';
import type { HuntDto } from './hunts.js';

/** One rut stage on some of a hunt's days, with the counties it applies to. */
export interface PlanRutDto {
  readonly stage: RutStageKey;
  readonly label: string;
  readonly counties: readonly string[];
  /** DNR's map marks these counties as less certain. */
  readonly less_certain: boolean;
  readonly days: readonly DayRange[];
}

/** A hunt and the days a plan has for it. */
export interface PlanHuntDto {
  readonly hunt_id: number;
  readonly public_land_id: number | null;
  readonly location_name: string;
  readonly animal: string;
  readonly weapon_type: string;
  /** The hunt's own dates. */
  readonly start_date: string;
  readonly end_date: string;
  /** Null: every day of them. */
  readonly weekdays: readonly Weekday[] | null;
  readonly tags: readonly string[];
  /** The booklet's page. */
  readonly source_page: number;
  /** The plan's days there. */
  readonly days: readonly DayRange[];
  readonly peak_rut_days: number;
  /** Estimated from DNR's county rut map (`rut_source`). Empty for other animals and without rut data. */
  readonly rut: readonly PlanRutDto[];
  /** Animals taken per hunter who checked in, over earlier seasons. Never the odds of success. */
  readonly avg_success: number | null;
  readonly distance_miles: number | null;
}

export interface PlannedHuntDto extends PlanHuntDto {
  /** Why it was chosen, in a sentence or two. */
  readonly reason: string;
  /** The next best hunts for the same days. */
  readonly alternatives: readonly PlanHuntDto[];
}

export interface PlanTripDto {
  readonly from: string;
  readonly to: string;
  /** Hunts at one place, one after another; nearly always one. */
  readonly hunts: readonly PlannedHuntDto[];
}

export interface PlanOpenDaysDto extends DayRange {
  readonly reason: OpenDaysReason;
  readonly text: string;
}

export interface PlanApplicationDto {
  readonly animal: string;
  /** Only hunts with this tag; null: every other quota hunt for the animal. */
  readonly tag: string | null;
  readonly opens: string | null;
  readonly closes: string | null;
  readonly status: ApplicationStatus;
  readonly text: string;
}

export interface PlanQuotaHuntDto extends PlanHuntDto {
  /** The last day to apply; null when DNR's page gives none. */
  readonly apply_by: string | null;
}

/** POST /api/plans/build. */
export interface PlanBuildResponse {
  readonly season: number;
  readonly animals: readonly string[];
  /** Empty: any weapon. */
  readonly weapons: readonly string[];
  readonly days: {
    /** `named` in the request, the hunter's `free` days, or `weekends`. */
    readonly basis: 'named' | 'free' | 'weekends';
    readonly used: readonly DayRange[];
    readonly past: readonly DayRange[];
    readonly avoided: readonly DayRange[];
    readonly booked: readonly {
      readonly hunt_id: number;
      readonly location_name: string;
      readonly days: readonly DayRange[];
    }[];
  };
  readonly trips: readonly PlanTripDto[];
  readonly totals: {
    readonly trips: number;
    readonly days: number;
    readonly peak_rut_days: number;
    readonly bonus_hunts: number;
    readonly open_days: number;
  };
  /** Days with no hunt, and why. */
  readonly open_days: readonly PlanOpenDaysDto[];
  /** Quota hunts on the same days that are worth applying for. They never fill a day of the plan. */
  readonly quota: {
    readonly url: string;
    readonly applications: readonly PlanApplicationDto[];
    /** Hunts that can still be applied for; `hunts` lists the best of them. */
    readonly total: number;
    readonly hunts: readonly PlanQuotaHuntDto[];
  };
  readonly rut_source: { readonly name: string; readonly url: string } | null;
}

/** One hunt of a plan as it is now, or `changed` (gone, or with other dates than the plan's) with no hunt. */
export interface PlanItemDto {
  readonly hunt_id: number;
  readonly status: 'current' | 'changed';
  readonly hunt: HuntDto | null;
  readonly alternatives: readonly HuntDto[];
}

/** POST /api/plans/resolve: the items in the order asked. */
export interface PlanResolveResponse {
  readonly items: readonly PlanItemDto[];
  readonly quota_url: string;
  readonly quota_applications: readonly PlanApplicationDto[];
  readonly rut_source: { readonly name: string; readonly url: string } | null;
}

export function toPlanBuildResponse(plan: SeasonPlanResult, input: SeasonPlanInput): PlanBuildResponse {
  const hunt = (h: PlannedDays): PlanHuntDto => toPlanHuntDto(h, plan.season);
  const totals = planTotals(plan);
  return {
    season: plan.season,
    animals: plan.animals,
    weapons: plan.weapons,
    days: {
      basis: plan.days.basis,
      used: plan.days.used,
      past: plan.days.past,
      avoided: plan.days.avoided,
      booked: plan.days.booked.map((b) => ({ hunt_id: b.huntId, location_name: b.locationName, days: b.days })),
    },
    trips: plan.trips.map((trip) => ({
      from: trip.from,
      to: trip.to,
      hunts: trip.hunts.map((h) => {
        const dto = hunt(h);
        return { ...dto, reason: reasonText(dto, h.dayCount), alternatives: h.alternatives.map(hunt) };
      }),
    })),
    totals: {
      trips: totals.trips,
      days: totals.days,
      peak_rut_days: totals.peakDays,
      bonus_hunts: totals.bonusHunts,
      open_days: totals.openDays,
    },
    open_days: plan.openDays.map((d) => ({ ...d, text: openDaysText(d.reason, plan, input) })),
    quota: {
      url: plan.quota.url,
      applications: plan.quota.applications.map(toApplicationDto),
      total: plan.quota.total,
      hunts: plan.quota.hunts.map((h) => ({ ...hunt(h), apply_by: h.application.closes })),
    },
    rut_source: plan.rutSource && { name: plan.rutSource.name, url: plan.rutSource.url },
  };
}

const toApplicationDto = ({ animal, tag, opens, closes, status, text }: QuotaApplication): PlanApplicationDto => ({
  animal,
  tag,
  opens,
  closes,
  status,
  text,
});

function toPlanHuntDto({ hunt, days, peakDays }: PlannedDays, season: number): PlanHuntDto {
  return {
    hunt_id: hunt.id,
    public_land_id: hunt.publicLandId,
    location_name: hunt.locationName,
    animal: hunt.animal,
    weapon_type: hunt.weaponType,
    start_date: hunt.startDate,
    end_date: hunt.endDate,
    weekdays: hunt.weekdays,
    tags: hunt.tags,
    source_page: hunt.sourcePage,
    days,
    peak_rut_days: peakDays,
    rut: rutOnDays(hunt.rut, season, days).map((r) => ({
      stage: r.stage,
      label: r.label,
      counties: r.counties,
      less_certain: r.lowSample,
      days: r.days,
    })),
    avg_success: hunt.success,
    distance_miles: hunt.miles,
  };
}

/** "Estimated peak rut on 2 of 2 days (Paulding, Polk). Bonus hunt." */
function reasonText(hunt: PlanHuntDto, dayCount: number): string {
  const counties = [...new Set(hunt.rut.filter((r) => r.stage === 'peak').flatMap((r) => r.counties))];
  const animal = hunt.animal.toLowerCase();
  return [
    ...(hunt.peak_rut_days > 0
      ? [`Estimated peak rut on ${String(hunt.peak_rut_days)} of ${plural(dayCount, 'day')} (${counties.join(', ')})`]
      : []),
    ...(hunt.tags.includes('Bonus') ? ['Bonus hunt'] : []),
    ...(hunt.avg_success === null
      ? []
      : [`${hunt.avg_success.toFixed(2)} ${animal} taken per hunter who checked in, over earlier seasons`]),
    ...(hunt.distance_miles === null ? [] : [`About ${plural(Math.round(hunt.distance_miles), 'mile')} away`]),
    ...(hunt.peak_rut_days === 0 && !hunt.tags.includes('Bonus')
      ? [`Open on ${plural(dayCount, 'day')} of the plan`]
      : []),
  ]
    .map((part) => `${part}.`)
    .join(' ');
}

const plural = (count: number, word: string): string => `${String(count)} ${word}${count === 1 ? '' : 's'}`;

function openDaysText(reason: OpenDaysReason, { animals }: SeasonPlanResult, input: SeasonPlanInput): string {
  switch (reason) {
    case 'no_hunt': {
      const what = animals.map((a) => a.toLowerCase()).join(' or ');
      const rules = input.includeSpecialty ? 'without a quota' : 'open to everyone without a quota';
      const weapon = input.weapons.length > 0 ? ', with the weapons asked for,' : '';
      const where = input.maxMiles === null ? '' : ` within ${plural(input.maxMiles, 'mile')}`;
      return `No ${what} hunt ${rules}${weapon} is on${where}.`;
    }
    case 'one_place':
      return 'The hunt chosen for this trip is closed, and a short trip stays at one place.';
    case 'single_day':
      return 'One day left over between trips: not worth moving for.';
    case 'stay_limit':
      return `Only the place next to these days is open, and a stay is at most ${plural(input.maxTripDays, 'day')}.`;
    case 'max_trips':
      return `The plan keeps the best ${plural(input.maxTrips ?? 0, 'trip')}.`;
  }
}
