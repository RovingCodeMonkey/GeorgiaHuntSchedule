/**
 * MCP server exposing the 5 public read-only hunt planning tools over `/mcp`, plus (when auth is
 * enabled) the linked calendar tool, MCP App plan card resource, and card-only save/undo tools
 * (`docs/plans/2026-12-ai-hunt-planning/README.md`).
 *
 * Calls `services/` and `Stores` only (never SQL directly). Every tool wraps execution so logs
 * record only `{ tool, durationMs, outcome, errorCode? }` — NEVER arguments, coordinates, or free dates.
 */
import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { animalGroupOptions } from '../../domain/animal-groups.js';
import {
  CARD_WRITE_ALLOWED_HOSTS,
  isCardWriteAllowedHost,
  type ApprovedMarkItem,
  type AssistantResourceScope,
} from '../../domain/assistants.js';
import { fromToday } from '../../domain/free-days.js';
import { WeekdaySchema } from '../../domain/hunt.js';
import { HuntSearchSchema, MAX_FILTER_VALUE_LENGTH, MAX_RADIUS_MILES } from '../../domain/hunt-search.js';
import {
  daysWithin,
  huntDays,
  intersectDays,
  normalizeDays,
  subtractDays,
  DayRangeSchema,
  type DayRange,
} from '../../domain/mark-days.js';
import {
  encodePlanLink,
  fitPlanLink,
  MAX_PLAN_LINK_LENGTH,
  type PlanLinkItem,
  type PlanStateCode,
} from '../../domain/plan-link.js';
import { quotaApplication } from '../../domain/quota-deadlines.js';
import {
  DEFAULT_TRIP_DAYS,
  MAX_PLAN_DAY_SETS,
  MAX_PLAN_ITEMS,
  MAX_PLAN_NAMES,
  MAX_PLAN_TRIPS,
  MAX_TRIP_DAYS,
  PlanBuildSchema,
} from '../../domain/season-plan-request.js';
import { countDays, huntWeekdays, openOnDays, PLAN_PRIORITIES } from '../../domain/season-plan.js';
import type { StoredHunt } from '../../domain/stores.js';
import { georgiaToday } from '../../lib/georgia-today.js';
import type { Logger } from '../../lib/logger.js';
import { landBooklet } from '../../services/booklet.js';
import { whileUnchanged } from '../../services/hunt-lists.js';
import { searchHunts, withProfileGroups } from '../../services/hunt-search.js';
import { areaLand } from '../../services/public-lands.js';
import { huntRuts } from '../../services/rut.js';
import { buildSeasonPlan, type PersonalDays, type SeasonPlanResult } from '../../services/season-plan.js';
import { toPlanBuildResponse } from '../dto/plans.js';
import type { ResponseCache } from '../response-cache.js';
import type { AppDeps } from '../types.js';
import { buildAreaLink, buildPlanReviewLink, buildSearchLink, siteOriginOf } from './links.js';
import { PLAN_CARD_MIME_TYPE, PLAN_CARD_URI, renderPlanCardHtml } from './plan-card.js';

export interface McpLinkedCaller {
  readonly userId: string;
  readonly clientId: string;
  readonly scopes: ReadonlySet<string>;
}

export interface McpServerOptions {
  readonly allowedWriteHosts?: ReadonlySet<string>;
}

/** Required OAuth scope for each linked tool (checked in `route.ts` before invoking the MCP SDK). */
export const LINKED_TOOL_SCOPES: Readonly<Record<string, AssistantResourceScope>> = {
  get_my_calendar: 'hunts:read',
  show_plan_card: 'hunts:read',
  add_hunts: 'hunts:write',
  change_hunts: 'hunts:write',
  undo_change: 'hunts:write',
};

const PLAN_DISCLAIMER = 'Confirm dates in the official regulations before you go.';

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const WRITE_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
} as const;

const IDEMPOTENT_WRITE_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const STATE_CODE: PlanStateCode = 'ga';
const SEARCH_PAGE_SIZE = 25;

const HuntItemSchema = z.object({
  hunt_id: z.number().int().positive(),
  location_name: z.string().trim().min(1).max(160),
  days: z.array(DayRangeSchema).min(1).max(60).nullable().optional(),
  mark: z.enum(['going', 'interested']).default('going'),
});

function validateHuntPair(
  found: StoredHunt | undefined,
  req: { hunt_id: number; location_name: string; days?: readonly DayRange[] | null | undefined },
  season: number,
): string | null {
  if (!found) return `Hunt id ${String(req.hunt_id)} does not exist.`;
  if (found.seasonStartYear !== season) {
    return `Hunt id ${String(req.hunt_id)} belongs to season ${String(found.seasonStartYear)}, not ${String(season)}.`;
  }
  if (found.location_name.trim().toLowerCase() !== req.location_name.trim().toLowerCase()) {
    return `Hunt id ${String(req.hunt_id)} is "${found.location_name}", which does not match "${req.location_name}".`;
  }
  if (req.days) {
    const dates = huntDays(found.start_date, found.end_date)?.[0];
    const open =
      dates &&
      openOnDays({ startDate: dates.from, endDate: dates.to, weekdays: huntWeekdays(found.specifications) }, req.days);
    if (!open && !daysWithin(req.days, huntDays(found.start_date, found.end_date))) {
      return `Selected days for hunt ${String(req.hunt_id)} (${found.location_name}) fall outside its dates.`;
    }
    if (!open) {
      return `Selected days for hunt ${String(req.hunt_id)} (${found.location_name}) are not open on that weekday.`;
    }
  }
  return null;
}

const StateSchema = z
  .string()
  .trim()
  .toLowerCase()
  .optional()
  .describe('State code from list_options (defaults to "ga").');

function assertState(state: string | undefined): PlanStateCode {
  const code = state ?? STATE_CODE;
  if (code !== STATE_CODE) {
    throw new Error(`Unknown state "${code}". Supported states: ${STATE_CODE}.`);
  }
  return STATE_CODE;
}

interface ToolResult {
  [key: string]: unknown;
  content: { type: 'text'; text: string }[];
  structuredContent?: Record<string, unknown>;
  _meta?: Record<string, unknown>;
  isError?: boolean;
}

function ok(summary: string, data: Record<string, unknown>, meta?: Record<string, unknown>): ToolResult {
  return {
    content: [{ type: 'text', text: summary }],
    structuredContent: data,
    ...(meta ? { _meta: meta } : {}),
  };
}

function fail(message: string): ToolResult {
  return {
    content: [{ type: 'text', text: message }],
    isError: true,
  };
}

/**
 * Logs only `{ tool, durationMs, outcome, errorCode? }` — never tool arguments, locations, or raw
 * error messages that could echo user inputs.
 */
async function runTool(logger: Logger, tool: string, fn: () => Promise<ToolResult>): Promise<ToolResult> {
  const started = Date.now();
  try {
    const result = await fn();
    logger.info('mcp tool call', {
      tool,
      durationMs: Date.now() - started,
      outcome: result.isError ? 'error' : 'ok',
    });
    return result;
  } catch (err) {
    const errorCode = err instanceof Error ? err.name : 'Error';
    logger.warn('mcp tool call', {
      tool,
      durationMs: Date.now() - started,
      outcome: 'error',
      errorCode,
    });
    return fail(err instanceof Error ? err.message : 'Tool call failed.');
  }
}

export function createMcpServer(
  deps: AppDeps,
  logger: Logger,
  memory: ResponseCache,
  caller: McpLinkedCaller | null = null,
  options: McpServerOptions = {},
): McpServer {
  const { stores, profile, config } = deps;
  const origin = siteOriginOf(config);
  const allowedWriteHosts = options.allowedWriteHosts ?? CARD_WRITE_ALLOWED_HOSTS;
  const server = new McpServer({
    name: `${profile.stateName} Hunting Seasons`,
    version: config.appVersion,
  });

  // 1. list_options
  server.registerTool(
    'list_options',
    {
      title: 'List hunting season options',
      description:
        'Lists supported states, loaded hunt years, animals, animal groups, weapons, specification tags, and quota application deadlines. Call this first to learn exact names before calling search_hunts or plan_season.',
      inputSchema: z.object({ state: StateSchema }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ state }) =>
      runTool(logger, 'list_options', async () => {
        assertState(state);
        const stored = await stores.hunts.filterOptions([], 'public');
        const latest = stored.seasons.length > 0 ? Math.max(...stored.seasons) : null;
        const today = georgiaToday();
        const quotaDeadlines =
          latest === null
            ? []
            : profile.quotaDeadlines.deadlines.map((d) =>
                quotaApplication(
                  profile.quotaDeadlines.deadlines,
                  { animal: d.animal, tags: d.tag ? [d.tag] : [] },
                  latest,
                  today,
                ),
              );
        const data = {
          states: [{ code: STATE_CODE, name: profile.stateName, web_name: profile.webName }],
          seasons: stored.seasons,
          latest_season: latest,
          animals: stored.animals,
          animal_groups: animalGroupOptions(stored.animals, profile.animalGroups),
          weapons: stored.weaponTypes,
          specifications: stored.specifications,
          quota_url: profile.quotaDeadlines.url,
          quota_deadlines: quotaDeadlines,
        };
        const text = `${profile.stateName} (${STATE_CODE}): seasons ${stored.seasons.join(', ') || 'none'}. ${String(stored.animals.length)} animals, ${String(stored.weaponTypes.length)} weapons. ${PLAN_DISCLAIMER}`;
        return ok(text, data);
      }),
  );

  // 2. search_hunts
  server.registerTool(
    'search_hunts',
    {
      title: 'Search public-land hunts',
      description:
        'Searches public-land hunting seasons (25 compact rows per page) using the same filters as the site, plus a link to the search. For building a multi-day or weekend season plan, call plan_season instead of counting dates yourself. Always ask the hunter about days, distance, weapons, and quota hunts, and show the plan before saving.',
      inputSchema: z.object({
        state: StateSchema,
        season: z.number().int().min(2000).max(2100).optional(),
        animals: z.array(z.string().trim().min(1)).max(20).optional(),
        animal_group: z.array(z.string().trim().min(1)).max(10).optional(),
        weapons: z.array(z.string().trim().min(1)).max(20).optional(),
        counties: z.array(z.string().trim().min(1)).max(30).optional(),
        specifications: z.array(z.string().trim().min(1)).max(20).optional(),
        date_from: z.iso.date().optional(),
        date_to: z.iso.date().optional(),
        rut_stages: z.array(z.enum(['pre', 'chasing', 'peak', 'post', 'second'])).optional(),
        near: z
          .object({
            lat: z.number().min(-90).max(90),
            lon: z.number().min(-180).max(180),
          })
          .optional(),
        radius_miles: z.number().positive().max(500).optional(),
        include_specialty: z.boolean().default(false),
        sort: z.string().trim().min(1).optional(),
        page: z.number().int().min(1).max(200).default(1),
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) =>
      runTool(logger, 'search_hunts', async () => {
        assertState(args.state);
        const raw = HuntSearchSchema.parse({
          scope: 'public',
          ...(args.season !== undefined ? { season: [String(args.season)] } : {}),
          ...(args.animals ? { animal: args.animals } : {}),
          ...(args.animal_group ? { animal_group: args.animal_group } : {}),
          ...(args.weapons ? { weapon: args.weapons } : {}),
          ...(args.counties ? { county: args.counties } : {}),
          ...(args.specifications ? { specification: args.specifications } : {}),
          ...(args.date_from !== undefined ? { start_date: args.date_from } : {}),
          ...(args.date_to !== undefined ? { end_date: args.date_to } : {}),
          ...(args.rut_stages ? { rut_stage: args.rut_stages } : {}),
          ...(args.near ? { lat: args.near.lat, lon: args.near.lon } : {}),
          ...(args.radius_miles !== undefined ? { radius_miles: args.radius_miles } : {}),
          hide_specialty: !args.include_specialty,
          ...(args.sort ? { sort: [args.sort] } : {}),
          limit: SEARCH_PAGE_SIZE,
          offset: (args.page - 1) * SEARCH_PAGE_SIZE,
        });
        const grouped = withProfileGroups(raw, profile.animalGroups, profile.feralHogs.animal);
        const [result, rutSeed] = await Promise.all([
          searchHunts(
            stores,
            grouped,
            { limit: SEARCH_PAGE_SIZE, offset: (args.page - 1) * SEARCH_PAGE_SIZE },
            null,
            profile.trophy,
          ),
          stores.rut.active(),
        ]);
        const ruts = await huntRuts(stores, result.hunts);
        const rows = result.hunts.map((h) => ({
          id: h.id,
          location_name: h.location_name,
          public_land_id: h.publicLandId,
          counties: h.counties,
          animal: h.animal,
          weapon_type: h.weapon_type,
          start_date: h.start_date,
          end_date: h.end_date,
          specifications: h.specificationTags,
          bag_limit_notes: h.bag_limit_notes,
          source_page: h.source_page,
          distance_miles: h.distanceMiles,
          avg_success: h.harvest?.avgSuccess ?? null,
          rut: ruts.get(h.id) ?? null,
        }));
        const searchUrl = buildSearchLink(origin, profile.webName, {
          season: args.season,
          animals: args.animals,
          animalGroups: args.animal_group,
          weapons: args.weapons,
          counties: args.counties,
          specifications: args.specifications,
          rutStages: args.rut_stages,
          dateFrom: args.date_from,
          dateTo: args.date_to,
        });
        const data = {
          total: result.total,
          page: args.page,
          page_size: SEARCH_PAGE_SIZE,
          hunts: rows,
          search_url: searchUrl,
          rut_source: rutSeed ? { name: rutSeed.source.name, url: rutSeed.source.url } : null,
          disclaimer: PLAN_DISCLAIMER,
        };
        const text = `Found ${String(result.total)} hunts (page ${String(args.page)}, showing ${String(rows.length)}). Search: ${searchUrl}. ${rutSeed ? `Rut estimates from ${rutSeed.source.name}. ` : ''}${PLAN_DISCLAIMER}`;
        return ok(text, data);
      }),
  );

  // 3. get_area
  server.registerTool(
    'get_area',
    {
      title: 'Get public land area details',
      description:
        'Returns one public land area: its hunts for the season, estimated county rut timing, rule notices (such as CWD), harvest history, DNR amenities, directions, booklet pages, and area link. Pass public_land_id or name.',
      inputSchema: z.object({
        state: StateSchema,
        public_land_id: z.number().int().positive().optional(),
        name: z.string().trim().min(1).max(120).optional(),
        season: z.number().int().min(2000).max(2100).optional(),
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ state, public_land_id, name, season }) =>
      runTool(logger, 'get_area', async () => {
        assertState(state);
        if (public_land_id === undefined && !name) {
          return fail('Provide either public_land_id or name.');
        }
        let landId = public_land_id;
        if (landId === undefined && name) {
          const all = await stores.publicLands.listDetailed();
          const needle = name.toLowerCase();
          const exact = all.filter((l) => l.name.toLowerCase() === needle);
          const matches = exact.length > 0 ? exact : all.filter((l) => l.name.toLowerCase().includes(needle));
          if (matches.length === 0) return fail(`No public land matching "${name}".`);
          if (matches.length > 1) {
            return ok(
              `Multiple areas match "${name}". Pass public_land_id for one of: ${matches
                .slice(0, 10)
                .map((m) => `${String(m.id)} (${m.name})`)
                .join(', ')}.`,
              {
                matches: matches.slice(0, 10).map((m) => ({ public_land_id: m.id, name: m.name })),
              },
            );
          }
          landId = matches[0]?.id;
        }
        if (landId === undefined) return fail('Could not identify public land.');

        const land = await areaLand(stores, landId, profile.feralHogs, profile.trophy);
        if (!land) return fail(`No public land with id ${String(landId)}.`);

        const targetSeason = season ?? (await stores.hunts.latestSeason());
        const [huntsRes, booklet, rutSeed] = await Promise.all([
          targetSeason !== null
            ? stores.hunts.searchHunts(
                { scope: 'public', seasonStartYears: [targetSeason], publicLandIds: [landId], hideHogRule: true },
                { limit: 200, offset: 0 },
              )
            : Promise.resolve({ total: 0, hunts: [] }),
          targetSeason !== null ? landBooklet(stores, landId, targetSeason) : Promise.resolve(null),
          stores.rut.active(),
        ]);

        const areaUrl = buildAreaLink(origin, profile.webName, land.id, land.name);
        const directions = land.access ?? land.point;
        const data = {
          public_land_id: land.id,
          name: land.name,
          location_type: land.locationType,
          counties: land.counties,
          season: targetSeason,
          area_url: areaUrl,
          directions: directions ? { lat: directions.lat, lon: directions.lon } : null,
          rut: land.rut,
          rut_source: rutSeed ? { name: rutSeed.source.name, url: rutSeed.source.url } : null,
          notices: land.notices,
          dnr_info: land.dnrInfo,
          nearby_harvest: land.nearbyHarvest,
          hunts: huntsRes.hunts.map((h) => ({
            id: h.id,
            animal: h.animal,
            weapon_type: h.weapon_type,
            start_date: h.start_date,
            end_date: h.end_date,
            specifications: h.specificationTags,
            bag_limit_notes: h.bag_limit_notes,
            source_page: h.source_page,
            avg_success: h.harvest?.avgSuccess ?? null,
          })),
          booklet_pages: booklet
            ? [...new Set(booklet.excerpts.flatMap((e) => [e.page_from, e.page_to]))].sort((a, b) => a - b)
            : [],
          disclaimer: PLAN_DISCLAIMER,
        };
        const text = `${land.name} (${land.counties.join(', ')}): ${String(huntsRes.hunts.length)} hunts in ${String(targetSeason ?? 'n/a')}. ${areaUrl}. ${PLAN_DISCLAIMER}`;
        return ok(text, data);
      }),
  );

  // 4. plan_season
  server.registerTool(
    'plan_season',
    {
      title: 'Build a deterministic season hunt plan',
      description:
        'Builds a deterministic hunt plan and returns a /plan?p=... review link. Always use this tool instead of counting dates, weekends, or rut windows yourself. When linked, leave `days` out to plan around the hunter’s saved free dates less booked hunts (ask only if the result says no free dates are marked); if there are more than a few days in a row, ask whether to stay at one place or move. Ask about distance, weapons, quota hunts, and priority conflicts. Show the plan before saving.',
      inputSchema: z.object({
        state: StateSchema,
        season: z.number().int().min(1900).max(2200).optional(),
        animals: z.array(z.string().trim().min(1).max(MAX_FILTER_VALUE_LENGTH)).min(1).max(MAX_PLAN_NAMES).optional(),
        weapons: z.array(z.string().trim().min(1).max(MAX_FILTER_VALUE_LENGTH)).max(MAX_PLAN_NAMES).optional(),
        days: z
          .array(
            z
              .object({
                from: z.iso.date().optional(),
                to: z.iso.date().optional(),
                weekdays: z.array(WeekdaySchema).min(1).max(WeekdaySchema.options.length).optional(),
              })
              .strict(),
          )
          .min(1)
          .max(MAX_PLAN_DAY_SETS)
          .optional(),
        avoid: z.array(DayRangeSchema).max(MAX_PLAN_DAY_SETS).optional(),
        max_trip_days: z.number().int().min(1).max(MAX_TRIP_DAYS).default(DEFAULT_TRIP_DAYS),
        priorities: z.array(z.enum(PLAN_PRIORITIES)).max(PLAN_PRIORITIES.length).optional(),
        near: z
          .object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) })
          .strict()
          .optional(),
        max_miles: z.number().positive().max(MAX_RADIUS_MILES).optional(),
        max_trips: z.number().int().min(1).max(MAX_PLAN_TRIPS).optional(),
        include_specialty: z.boolean().default(false),
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) =>
      runTool(logger, 'plan_season', async () => {
        const stateCode = assertState(args.state);
        const { state: _state, ...rest } = args;
        const parsed = PlanBuildSchema.parse(rest);
        let personal: PersonalDays = { free: [], booked: [] };
        if (caller?.scopes.has('hunts:read')) {
          const [free, marks] = await Promise.all([
            stores.freeDays.list(caller.userId),
            stores.marks.list(caller.userId),
          ]);
          personal = {
            free,
            booked: marks.filter((m) => m.status === 'going').map((m) => ({ huntId: m.huntId, days: m.days })),
          };
        }
        const runBuild = (): Promise<SeasonPlanResult> =>
          buildSeasonPlan(
            { stores, memory, quotaDeadlines: profile.quotaDeadlines, today: georgiaToday() },
            parsed,
            personal,
          );
        const plan = (await whileUnchanged(memory, runBuild)) ?? (await runBuild());
        const res = toPlanBuildResponse(plan, parsed);

        const rawLinkItems: PlanLinkItem[] = [
          ...res.trips.flatMap((t) =>
            t.hunts.map((h) => ({
              huntId: h.hunt_id,
              startDate: h.start_date,
              days: h.days.length > 0 ? [...h.days] : null,
              mark: 'going' as const,
            })),
          ),
          ...res.quota.hunts.map((q) => ({
            huntId: q.hunt_id,
            startDate: q.start_date,
            days: null,
            mark: 'interested' as const,
          })),
        ];
        // Merge duplicate hunt ids (e.g. same hunt planned across two separate trips) before building the link.
        const byHuntId = new Map<number, PlanLinkItem>();
        for (const item of rawLinkItems) {
          const prev = byHuntId.get(item.huntId);
          if (!prev) {
            byHuntId.set(item.huntId, item);
            continue;
          }
          const mark = prev.mark === 'going' || item.mark === 'going' ? ('going' as const) : ('interested' as const);
          const days = prev.days === null || item.days === null ? null : normalizeDays([...prev.days, ...item.days]);
          byHuntId.set(item.huntId, { huntId: prev.huntId, startDate: prev.startDate, days, mark });
        }
        const dedupedItems = [...byHuntId.values()];
        const fitted =
          dedupedItems.length > 0 ? fitPlanLink({ state: stateCode, season: res.season, items: dedupedItems }) : null;
        const reviewUrl = fitted ? buildPlanReviewLink(origin, fitted.code) : null;
        const reviewUrlTruncated = fitted?.truncated ?? false;
        const pages = [...new Set(res.trips.flatMap((t) => t.hunts.map((h) => h.source_page)))].sort((a, b) => a - b);
        const closedNote = res.quota.applications.find((a) => a.status === 'closed')?.text;
        const quotaSummary =
          res.quota.total > 0
            ? `${String(res.quota.total)} quota hunts worth applying for`
            : (closedNote ?? '0 quota hunts to apply for');
        const basisNote =
          caller?.scopes.has('hunts:read') && res.days.basis === 'weekends'
            ? 'No free dates are marked on your account, so this plans weekends. '
            : res.days.basis === 'free'
              ? 'Planned using your saved free dates (less booked hunts). '
              : '';
        const text =
          `Planned ${String(res.totals.trips)} trips (${String(res.totals.days)} days, ${String(res.totals.peak_rut_days)} in estimated peak rut, ${String(res.totals.bonus_hunts)} Bonus). ` +
          basisNote +
          `${quotaSummary}. ` +
          (reviewUrl ? `Review link: ${reviewUrl}. ` : '') +
          (reviewUrlTruncated && fitted
            ? `Review link includes the first ${String(fitted.includedCount)} hunts because the full plan exceeded the link length limit. `
            : '') +
          (pages.length > 0 ? `Booklet pages: ${pages.join(', ')}. ` : '') +
          (res.rut_source ? `Rut source: ${res.rut_source.name} (${res.rut_source.url}). ` : '') +
          PLAN_DISCLAIMER;
        return ok(text, {
          ...res,
          review_url: reviewUrl,
          review_url_truncated: reviewUrlTruncated,
          disclaimer: PLAN_DISCLAIMER,
        });
      }),
  );

  // 5. make_plan_link
  server.registerTool(
    'make_plan_link',
    {
      title: 'Create a review link for selected hunts',
      description:
        'Builds a /plan?p=... review link after the hunter adjusts a plan in chat. Requires each hunt_id paired with its exact location_name from this site so a wrong id can never slip through. Show the plan before saving.',
      inputSchema: z.object({
        state: StateSchema,
        season: z.number().int().min(2000).max(2100),
        hunts: z
          .array(HuntItemSchema)
          .min(1)
          .max(MAX_PLAN_ITEMS)
          .refine((list) => new Set(list.map((h) => h.hunt_id)).size === list.length, {
            error: 'Each hunt may only appear once; combine its days into one entry.',
          }),
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ state, season, hunts }) =>
      runTool(logger, 'make_plan_link', async () => {
        const stateCode = assertState(state);
        const ids = [...new Set(hunts.map((h) => h.hunt_id))];
        const loaded = await stores.hunts.getHunts(ids);
        const byId = new Map(loaded.map((h) => [h.id, h]));

        const items: PlanLinkItem[] = [];
        for (const req of hunts) {
          const found = byId.get(req.hunt_id);
          const error = validateHuntPair(found, req, season);
          if (error) return fail(error);
          if (!found) return fail(`Hunt id ${String(req.hunt_id)} does not exist.`);
          items.push({
            huntId: found.id,
            startDate: found.start_date,
            days: req.days ? [...req.days] : null,
            mark: req.mark,
          });
        }

        let code: string;
        try {
          code = encodePlanLink({ state: stateCode, season, items });
        } catch {
          return fail(
            `Too many hunts or day ranges to fit in one review link (${String(MAX_PLAN_LINK_LENGTH)}-character limit). Split the plan into smaller links.`,
          );
        }
        const reviewUrl = buildPlanReviewLink(origin, code);
        return ok(`Review link for ${String(items.length)} hunts: ${reviewUrl}. ${PLAN_DISCLAIMER}`, {
          review_url: reviewUrl,
          count: items.length,
          disclaimer: PLAN_DISCLAIMER,
        });
      }),
  );

  // Linked tools and MCP App plan card (registered only when sign-in / OAuth linking is enabled).
  if (deps.auth) {
    server.registerResource(
      'plan-card',
      PLAN_CARD_URI,
      {
        title: 'Hunt plan approval card',
        description: 'Interactive card for reviewing and approving hunts inside the chat.',
        mimeType: PLAN_CARD_MIME_TYPE,
      },
      () => ({
        contents: [
          {
            uri: PLAN_CARD_URI,
            mimeType: PLAN_CARD_MIME_TYPE,
            text: renderPlanCardHtml(),
          },
        ],
      }),
    );

    // 6. get_my_calendar (hunts:read)
    server.registerTool(
      'get_my_calendar',
      {
        title: 'Get my saved hunts and free dates',
        description:
          'Returns the linked hunter’s Going and Interested marks for the season (never Ignored hunts), their saved free dates from today on, and free days not yet booked. Call this when the hunter asks for "my free dates" or "what am I doing in December?". Never changes free dates.',
        inputSchema: z.object({
          state: StateSchema,
          season: z.number().int().min(1900).max(2200).optional(),
        }),
        annotations: READ_ONLY_ANNOTATIONS,
      },
      async ({ state, season }) =>
        runTool(logger, 'get_my_calendar', async () => {
          assertState(state);
          if (!caller || !caller.scopes.has('hunts:read')) {
            return fail('Link your account with hunts:read permission to view your calendar.');
          }
          const today = georgiaToday();
          const targetSeason = season ?? (await stores.hunts.latestSeason());
          const [marks, rawFree] = await Promise.all([
            stores.marks.list(caller.userId),
            stores.freeDays.list(caller.userId),
          ]);
          const freeDays = fromToday(rawFree, today);
          const visibleMarks = marks.filter(
            (m) => m.status !== 'ignored' && (targetSeason === null || m.seasonStartYear === targetSeason),
          );
          const bookedRanges = visibleMarks
            .filter((m) => m.status === 'going')
            .flatMap((m) => m.days ?? huntDays(m.startDate, m.endDate) ?? []);
          const openFreeDays = subtractDays(freeDays, bookedRanges);

          const data = {
            season: targetSeason,
            marks: visibleMarks.map((m) => ({
              hunt_id: m.huntId,
              location_name: m.locationName,
              animal: m.animal,
              weapon_type: m.weaponType,
              status: m.status,
              start_date: m.startDate,
              end_date: m.endDate,
              days: m.days,
            })),
            free_days: freeDays,
            open_free_days: openFreeDays,
            disclaimer: PLAN_DISCLAIMER,
          };
          const text = `${String(visibleMarks.length)} saved hunts (Going/Interested), ${String(countDays(freeDays))} free days from today (${String(countDays(openFreeDays))} unbooked). ${PLAN_DISCLAIMER}`;
          return ok(text, data);
        }),
    );

    // 7. show_plan_card (hunts:read, MCP App UI)
    server.registerTool(
      'show_plan_card',
      {
        title: 'Show interactive hunt plan card',
        description:
          'Displays the interactive plan card inside the chat with the site’s verified hunt dates, already-booked hunts in between, and an Approve button (when allowed). Saves nothing on its own. Always pair each hunt_id with its exact location_name.',
        inputSchema: z.object({
          state: StateSchema,
          season: z.number().int().min(2000).max(2100),
          hunts: z
            .array(
              HuntItemSchema.extend({
                mode: z.enum(['add', 'add_days', 'replace']).optional(),
              }),
            )
            .min(1)
            .max(MAX_PLAN_ITEMS)
            .refine((list) => new Set(list.map((h) => h.hunt_id)).size === list.length, {
              error: 'Each hunt may only appear once; combine its days into one entry.',
            }),
        }),
        annotations: READ_ONLY_ANNOTATIONS,
        _meta: { ui: { resourceUri: PLAN_CARD_URI } },
      },
      async ({ state, season, hunts }) =>
        runTool(logger, 'show_plan_card', async () => {
          const stateCode = assertState(state);
          if (!caller || !caller.scopes.has('hunts:read')) {
            return fail('Link your account with hunts:read permission to show the plan card.');
          }
          const ids = [...new Set(hunts.map((h) => h.hunt_id))];
          const [loaded, existingMarks] = await Promise.all([
            stores.hunts.getHunts(ids),
            stores.marks.list(caller.userId),
          ]);
          const byId = new Map(loaded.map((h) => [h.id, h]));
          const markById = new Map(existingMarks.map((m) => [m.huntId, m]));

          const cardItems: Record<string, unknown>[] = [];
          const linkItems: PlanLinkItem[] = [];
          const addApproved: ApprovedMarkItem[] = [];
          const changeApproved: ApprovedMarkItem[] = [];
          const requestedIds = new Set<number>();
          let minDate = '9999-12-31';
          let maxDate = '0000-01-01';

          for (const req of hunts) {
            const found = byId.get(req.hunt_id);
            const error = validateHuntPair(found, req, season);
            if (error) return fail(error);
            if (!found) return fail(`Hunt id ${String(req.hunt_id)} does not exist.`);

            requestedIds.add(found.id);
            const requestedDays = req.days ? normalizeDays(req.days) : null;
            const spanDays = requestedDays ?? huntDays(found.start_date, found.end_date) ?? [];
            for (const d of spanDays) {
              if (d.from < minDate) minDate = d.from;
              if (d.to > maxDate) maxDate = d.to;
            }

            const existing = markById.get(found.id);
            let action: 'add' | 'add_days' | 'change' | 'already_marked' = 'add';
            let extraDaysCount = 0;

            if (existing) {
              if (existing.status === 'going' && req.mark === 'going') {
                if (existing.days === null) {
                  action = 'already_marked';
                } else {
                  const want = requestedDays ?? huntDays(found.start_date, found.end_date) ?? [];
                  const extra = subtractDays(want, existing.days);
                  if (extra.length === 0) {
                    action = 'already_marked';
                  } else {
                    action = 'add_days';
                    extraDaysCount = countDays(extra);
                    changeApproved.push({
                      huntId: found.id,
                      locationName: found.location_name,
                      status: 'going',
                      days: requestedDays,
                      mode: 'add_days',
                    });
                  }
                }
              } else if (req.mode === 'replace') {
                action = 'change';
                changeApproved.push({
                  huntId: found.id,
                  locationName: found.location_name,
                  status: req.mark,
                  days: requestedDays,
                  mode: 'replace',
                });
              } else {
                action = 'already_marked';
              }
            } else {
              action = 'add';
              addApproved.push({
                huntId: found.id,
                locationName: found.location_name,
                status: req.mark,
                days: requestedDays,
                mode: 'skip',
              });
            }

            linkItems.push({
              huntId: found.id,
              startDate: found.start_date,
              days: requestedDays,
              mark: req.mark,
            });
            cardItems.push({
              hunt_id: found.id,
              location_name: found.location_name,
              animal: found.animal,
              weapon_type: found.weapon_type,
              start_date: found.start_date,
              end_date: found.end_date,
              source_page: found.source_page,
              days: requestedDays,
              mark: req.mark,
              action,
              extra_days_count: extraDaysCount,
            });
          }

          // Show already-booked Going hunts falling between the card's earliest and latest dates.
          const bookedBetween =
            minDate <= maxDate
              ? existingMarks
                  .filter((m) => m.status === 'going' && m.seasonStartYear === season && !requestedIds.has(m.huntId))
                  .flatMap((m) => {
                    const ranges = m.days ?? huntDays(m.startDate, m.endDate) ?? [];
                    const overlap = intersectDays(ranges, [{ from: minDate, to: maxDate }]);
                    if (overlap.length === 0) return [];
                    return [
                      {
                        hunt_id: m.huntId,
                        location_name: m.locationName,
                        animal: m.animal,
                        weapon_type: m.weaponType,
                        start_date: m.startDate,
                        end_date: m.endDate,
                        days: m.days,
                      },
                    ];
                  })
              : [];

          const fitted = fitPlanLink({ state: stateCode, season, items: linkItems });
          const reviewUrl = fitted ? buildPlanReviewLink(origin, fitted.code) : null;
          const canApprove =
            caller.scopes.has('hunts:write') && isCardWriteAllowedHost(caller.clientId, allowedWriteHosts);

          let addToken: string | null = null;
          let changeToken: string | null = null;
          if (canApprove) {
            if (addApproved.length > 0) {
              const issued = await stores.assistants.issueApprovalToken({
                userId: caller.userId,
                clientId: caller.clientId,
                action: 'add',
                items: addApproved,
              });
              addToken = issued.token;
            }
            if (changeApproved.length > 0) {
              const issued = await stores.assistants.issueApprovalToken({
                userId: caller.userId,
                clientId: caller.clientId,
                action: 'change',
                items: changeApproved,
              });
              changeToken = issued.token;
            }
          }

          const meta =
            addToken || changeToken
              ? {
                  cardApproval: {
                    ...(addToken ? { add_token: addToken } : {}),
                    ...(changeToken ? { change_token: changeToken } : {}),
                  },
                }
              : undefined;

          const data = {
            season,
            items: cardItems,
            booked_between: bookedBetween,
            review_url: reviewUrl,
            can_approve: canApprove && (addToken !== null || changeToken !== null),
            disclaimer: PLAN_DISCLAIMER,
          };
          const text = `Prepared plan card for ${String(cardItems.length)} hunts (${String(bookedBetween.length)} already booked in between).${reviewUrl ? ` Open on site: ${reviewUrl}.` : ''} ${PLAN_DISCLAIMER}`;
          return ok(text, data, meta);
        }),
    );

    // 8. add_hunts (card-only, hunts:write)
    server.registerTool(
      'add_hunts',
      {
        title: 'Add hunts from an approved plan card',
        description:
          'Card-only tool invoked by the Approve button on the plan card. Requires a valid one-time approval code. Leaves already-marked hunts untouched.',
        inputSchema: z.object({
          state: StateSchema,
          season: z.number().int().min(2000).max(2100),
          approval_token: z.string().min(16).max(256),
          hunts: z
            .array(HuntItemSchema)
            .min(1)
            .max(MAX_PLAN_ITEMS)
            .refine((list) => new Set(list.map((h) => h.hunt_id)).size === list.length, {
              error: 'Each hunt may only appear once.',
            }),
        }),
        annotations: WRITE_ANNOTATIONS,
        _meta: { ui: { visibility: ['app'] } },
      },
      async ({ state, season, approval_token, hunts }) =>
        runTool(logger, 'add_hunts', async () => {
          assertState(state);
          if (!caller || !caller.scopes.has('hunts:write')) {
            return fail('Write permission (hunts:write) is required.');
          }
          if (!isCardWriteAllowedHost(caller.clientId, allowedWriteHosts)) {
            return fail('This assistant is not allowed to save hunts directly. Use the review link instead.');
          }
          const loaded = await stores.hunts.getHunts([...new Set(hunts.map((h) => h.hunt_id))]);
          const byId = new Map(loaded.map((h) => [h.id, h]));
          const items: ApprovedMarkItem[] = [];
          for (const req of hunts) {
            const found = byId.get(req.hunt_id);
            const error = validateHuntPair(found, req, season);
            if (error) return fail(error);
            if (!found) return fail(`Hunt id ${String(req.hunt_id)} does not exist.`);
            items.push({
              huntId: found.id,
              locationName: found.location_name,
              status: req.mark,
              days: req.days ? normalizeDays(req.days) : null,
              mode: 'skip',
            });
          }
          const result = await stores.assistants.applyApprovedChange({
            token: approval_token,
            userId: caller.userId,
            clientId: caller.clientId,
            action: 'add',
            requestedItems: items,
          });
          return ok(
            `${result.summary}${result.skipped.length > 0 ? ` (${String(result.skipped.length)} already marked, left alone)` : ''}.`,
            {
              change_id: result.changeId,
              added: result.applied.map((a) => ({ hunt_id: a.huntId, location_name: a.locationName })),
              skipped: result.skipped.map((s) => ({ hunt_id: s.huntId, location_name: s.locationName })),
            },
          );
        }),
    );

    // 9. change_hunts (card-only, hunts:write)
    server.registerTool(
      'change_hunts',
      {
        title: 'Change hunts from an approved plan card',
        description:
          'Card-only tool invoked by the Approve button on the plan card. Requires a valid one-time approval code. Adds extra days to Going hunts or updates existing marks.',
        inputSchema: z.object({
          state: StateSchema,
          season: z.number().int().min(2000).max(2100),
          approval_token: z.string().min(16).max(256),
          hunts: z
            .array(
              HuntItemSchema.extend({
                mode: z.enum(['add_days', 'replace']).default('replace'),
              }),
            )
            .min(1)
            .max(MAX_PLAN_ITEMS)
            .refine((list) => new Set(list.map((h) => h.hunt_id)).size === list.length, {
              error: 'Each hunt may only appear once.',
            }),
        }),
        annotations: WRITE_ANNOTATIONS,
        _meta: { ui: { visibility: ['app'] } },
      },
      async ({ state, season, approval_token, hunts }) =>
        runTool(logger, 'change_hunts', async () => {
          assertState(state);
          if (!caller || !caller.scopes.has('hunts:write')) {
            return fail('Write permission (hunts:write) is required.');
          }
          if (!isCardWriteAllowedHost(caller.clientId, allowedWriteHosts)) {
            return fail('This assistant is not allowed to save hunts directly. Use the review link instead.');
          }
          const loaded = await stores.hunts.getHunts([...new Set(hunts.map((h) => h.hunt_id))]);
          const byId = new Map(loaded.map((h) => [h.id, h]));
          const items: ApprovedMarkItem[] = [];
          for (const req of hunts) {
            const found = byId.get(req.hunt_id);
            const error = validateHuntPair(found, req, season);
            if (error) return fail(error);
            if (!found) return fail(`Hunt id ${String(req.hunt_id)} does not exist.`);
            items.push({
              huntId: found.id,
              locationName: found.location_name,
              status: req.mark,
              days: req.days ? normalizeDays(req.days) : null,
              mode: req.mode,
            });
          }
          const result = await stores.assistants.applyApprovedChange({
            token: approval_token,
            userId: caller.userId,
            clientId: caller.clientId,
            action: 'change',
            requestedItems: items,
          });
          return ok(
            `${result.summary}${result.skipped.length > 0 ? ` (${String(result.skipped.length)} skipped)` : ''}.`,
            {
              change_id: result.changeId,
              updated: result.applied.map((a) => ({ hunt_id: a.huntId, location_name: a.locationName })),
              skipped: result.skipped.map((s) => ({ hunt_id: s.huntId, location_name: s.locationName })),
            },
          );
        }),
    );

    // 10. undo_change (card-only, hunts:write)
    server.registerTool(
      'undo_change',
      {
        title: 'Undo a plan card change',
        description:
          'Card-only tool invoked by the Undo button on the plan card. Reverts only marks that still match what the card saved.',
        inputSchema: z.object({
          change_id: z.number().int().positive(),
        }),
        annotations: IDEMPOTENT_WRITE_ANNOTATIONS,
        _meta: { ui: { visibility: ['app'] } },
      },
      async ({ change_id }) =>
        runTool(logger, 'undo_change', async () => {
          if (!caller || !caller.scopes.has('hunts:write')) {
            return fail('Write permission (hunts:write) is required.');
          }
          if (!isCardWriteAllowedHost(caller.clientId, allowedWriteHosts)) {
            return fail('This assistant is not allowed to modify hunts directly.');
          }
          const result = await stores.assistants.undoChangeForClient(caller.userId, caller.clientId, change_id);
          return ok(
            `Undid ${String(result.reverted.length)} hunts${result.skipped.length > 0 ? ` (${String(result.skipped.length)} left alone because you edited them)` : ''}.`,
            {
              reverted: result.reverted.map((r) => ({ hunt_id: r.huntId, location_name: r.locationName })),
              skipped: result.skipped.map((s) => ({ hunt_id: s.huntId, location_name: s.locationName })),
            },
          );
        }),
    );
  }

  return server;
}
