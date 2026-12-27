import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import {
  BulkMarksBodySchema,
  HuntIdParamSchema,
  HuntMarkBodySchema,
  MySettingsBodySchema,
  type HuntMark,
  type MarkView,
} from '../../domain/marks.js';
import { FriendProfileBodySchema } from '../../domain/friends.js';
import { changeFreeDays, FreeDaysPatchSchema, fromToday } from '../../domain/free-days.js';
import { SavedSearchBodySchema, SavedSearchPageParamSchema } from '../../domain/saved-search.js';
import { animalIcon, type AnimalIconKey } from '../../domain/calendar.js';
import type { DayRange } from '../../domain/mark-days.js';
import type { FriendProfile, StoredHuntMark } from '../../domain/stores.js';
import { georgiaToday } from '../../lib/georgia-today.js';
import { requireSession } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rate-limit.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';

/** One of the user's marks, with the hunt's place, animal and weapon (so pages can filter without a search). */
export interface HuntMarkDto {
  readonly hunt_id: number;
  readonly status: HuntMark;
  /** The ranges of days the mark covers (ISO, inclusive, merged); null = the whole hunt. */
  readonly days: readonly DayRange[] | null;
  readonly updated_at: string;
  readonly season_start_year: number;
  readonly public_land_id: number | null;
  /** The hunt's location type: which side of the search it is on (`STATEWIDE_LOCATION_TYPES`). */
  readonly location_type: string;
  readonly location_name: string;
  readonly animal: string;
  /** The animal's icon (the profile's `animalIcons`, default `paw`), for My hunts' headings. */
  readonly icon: AnimalIconKey;
  readonly weapon_type: string;
  /** The hunt's own dates (null when unpublished), so My hunts can draw a whole-hunt mark. */
  readonly start_date: string | null;
  readonly end_date: string | null;
}

export interface MyMarksResponse {
  readonly marks: readonly HuntMarkDto[];
}

export interface PreviousMarkDto {
  readonly hunt_id: number;
  readonly status: HuntMark | null;
  readonly days: readonly DayRange[] | null;
}

export interface BulkMarksResponse {
  readonly marks: readonly HuntMarkDto[];
  readonly previous: readonly PreviousMarkDto[];
  readonly skipped: readonly number[];
}

export interface MySettingsResponse {
  /** The "My marks" choice, in `MARK_VIEWS` order. */
  readonly show_marks: readonly MarkView[];
  /** "Remember my last search". */
  readonly remember_search: boolean;
}

/** The days the user can hunt, merged and in order (only they ever see them). */
export interface FreeDaysResponse {
  readonly days: readonly DayRange[];
}

export interface SavedSearchResponse {
  /** False while remembering is off: nothing was stored. */
  readonly saved: boolean;
}

/** The account's friend settings. Only the user themself ever sees `phone`. */
export interface MyProfileResponse {
  /** E.164, or null. */
  readonly phone: string | null;
  readonly findable_by_name: boolean;
  readonly share_marks: boolean;
  readonly email_notices: boolean;
  readonly allow_nearby_asks: boolean;
  readonly receive_nearby_asks: boolean;
}

const profileDto = (p: FriendProfile): MyProfileResponse => ({
  phone: p.phone,
  findable_by_name: p.findableByName,
  share_marks: p.shareMarks,
  email_notices: p.emailNotices,
  allow_nearby_asks: p.allowNearbyAsks,
  receive_nearby_asks: p.receiveNearbyAsks,
});

/** Marking is quick to click; this only stops a runaway script. Per user. */
export const MARK_WRITE_LIMIT = { max: 120, windowMs: 60_000 } as const;

const toDto = (m: StoredHuntMark, icons: Readonly<Record<string, AnimalIconKey>>): HuntMarkDto => ({
  hunt_id: m.huntId,
  status: m.status,
  days: m.days,
  updated_at: m.updatedAt,
  season_start_year: m.seasonStartYear,
  public_land_id: m.publicLandId,
  location_type: m.locationType,
  location_name: m.locationName,
  animal: m.animal,
  icon: animalIcon(m.animal, icons),
  weapon_type: m.weaponType,
  start_date: m.startDate,
  end_date: m.endDate,
});

const limit = rateLimit({ ...MARK_WRITE_LIMIT, message: 'Too many changes in a short time. Wait a moment.' });

/**
 * The signed-in user's own data, beside GET /api/me (404 with sign-in off, 401 signed out). Never
 * cached, never audited; the user is always the session's, never one named in the request.
 *
 * GET    /api/me/marks            every mark, newest first
 * PUT    /api/me/marks/:huntId    { status: "interested" | "going" | "ignored", days? } (replaces an earlier mark;
 *                                  days: [{ from, to }] ranges it covers, null for the whole hunt, absent to keep them;
 *                                  none with "ignored", which always covers the whole hunt)
 * DELETE /api/me/marks/:huntId
 * PUT    /api/me/settings         { show_marks?: ("none" | "interested" | "going" | "ignored")[] (1–4, distinct),
 *                                  remember_search?: boolean (off also forgets saved searches) }
 * PUT    /api/me/searches/:page   { search } the page's last search (its URL params; `SavedSearchSchema`)
 * DELETE /api/me/searches/:page   forgets it
 * GET    /api/me/free-days        { days: [{ from, to }] } the days the user can hunt (merged, from today on)
 * PATCH  /api/me/free-days        { add?, remove? } runs of days to add and to take off (at least one; a day in
 *                                  both is off): returns the new { days }. At most 200 runs, none more than two
 *                                  years ahead; days before today are dropped
 * GET    /api/me/profile          the account's friend settings
 * PUT    /api/me/profile          { phone (US, or null), findable_by_name, share_marks, email_notices }
 */
export const myDataRoutes = new Hono<AppEnv>()
  .get('/marks', requireSession, async (c) => {
    c.header('Cache-Control', 'no-store');
    const marks = await c.var.deps.stores.marks.list(c.var.session.user.id);
    const body: MyMarksResponse = { marks: marks.map((m) => toDto(m, c.var.deps.profile.animalIcons)) };
    return c.json(body);
  })
  .put('/marks', requireSession, limit, zValidator('json', BulkMarksBodySchema, rejectInvalid), async (c) => {
    c.header('Cache-Control', 'no-store');
    const { marks } = c.req.valid('json');
    const result = await c.var.deps.stores.marks.setMany(
      c.var.session.user.id,
      marks.map((m) => ({ huntId: m.hunt_id, status: m.status, days: m.days, mode: m.mode })),
    );
    const body: BulkMarksResponse = {
      marks: result.marks.map((m) => toDto(m, c.var.deps.profile.animalIcons)),
      previous: result.previous.map((p) => ({ hunt_id: p.huntId, status: p.status, days: p.days })),
      skipped: result.skipped,
    };
    return c.json(body);
  })
  .put(
    '/marks/:huntId',
    requireSession,
    limit,
    zValidator('param', HuntIdParamSchema, rejectInvalid),
    zValidator('json', HuntMarkBodySchema, rejectInvalid),
    async (c) => {
      c.header('Cache-Control', 'no-store');
      const { huntId } = c.req.valid('param');
      const body = c.req.valid('json');
      const mark = await c.var.deps.stores.marks.set(c.var.session.user.id, huntId, body.status, body.days);
      return c.json(toDto(mark, c.var.deps.profile.animalIcons));
    },
  )
  .delete('/marks/:huntId', requireSession, limit, zValidator('param', HuntIdParamSchema, rejectInvalid), async (c) => {
    c.header('Cache-Control', 'no-store');
    const { huntId } = c.req.valid('param');
    await c.var.deps.stores.marks.clear(c.var.session.user.id, huntId);
    return c.json({ cleared: huntId });
  })
  .get('/profile', requireSession, async (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json(profileDto(await c.var.deps.stores.friends.getProfile(c.var.session.user.id)));
  })
  .put('/profile', requireSession, limit, zValidator('json', FriendProfileBodySchema, rejectInvalid), async (c) => {
    c.header('Cache-Control', 'no-store');
    const body = c.req.valid('json');
    const current = await c.var.deps.stores.friends.getProfile(c.var.session.user.id);
    const saved = await c.var.deps.stores.friends.setProfile(c.var.session.user.id, {
      phone: body.phone,
      findableByName: body.findable_by_name,
      shareMarks: body.share_marks,
      emailNotices: body.email_notices,
      allowNearbyAsks: body.allow_nearby_asks ?? current.allowNearbyAsks,
      receiveNearbyAsks: body.receive_nearby_asks ?? current.receiveNearbyAsks,
    });
    return c.json(profileDto(saved));
  })
  .put('/settings', requireSession, limit, zValidator('json', MySettingsBodySchema, rejectInvalid), async (c) => {
    c.header('Cache-Control', 'no-store');
    const userId = c.var.session.user.id;
    const { show_marks, remember_search } = c.req.valid('json');
    if (show_marks) await c.var.deps.stores.marks.setShowMarks(userId, show_marks);
    if (remember_search !== undefined) await c.var.deps.stores.savedSearches.setRemember(userId, remember_search);
    const body: MySettingsResponse = {
      show_marks: await c.var.deps.stores.marks.getShowMarks(userId),
      remember_search: await c.var.deps.stores.savedSearches.getRemember(userId),
    };
    return c.json(body);
  })
  .put(
    '/searches/:page',
    requireSession,
    limit,
    zValidator('param', SavedSearchPageParamSchema, rejectInvalid),
    zValidator('json', SavedSearchBodySchema, rejectInvalid),
    async (c) => {
      c.header('Cache-Control', 'no-store');
      const userId = c.var.session.user.id;
      const { page } = c.req.valid('param');
      const stores = c.var.deps.stores.savedSearches;
      const saved = await stores.getRemember(userId);
      if (saved) await stores.set(userId, page, c.req.valid('json').search);
      const body: SavedSearchResponse = { saved };
      return c.json(body);
    },
  )
  .delete(
    '/searches/:page',
    requireSession,
    limit,
    zValidator('param', SavedSearchPageParamSchema, rejectInvalid),
    async (c) => {
      c.header('Cache-Control', 'no-store');
      const { page } = c.req.valid('param');
      await c.var.deps.stores.savedSearches.clear(c.var.session.user.id, page);
      return c.json({ cleared: page });
    },
  )
  .get('/free-days', requireSession, async (c) => {
    c.header('Cache-Control', 'no-store');
    const today = georgiaToday();
    const days = await c.var.deps.stores.freeDays.list(c.var.session.user.id);
    const body: FreeDaysResponse = { days: fromToday(days, today) };
    return c.json(body);
  })
  .patch('/free-days', requireSession, limit, zValidator('json', FreeDaysPatchSchema, rejectInvalid), async (c) => {
    c.header('Cache-Control', 'no-store');
    const patch = c.req.valid('json');
    const today = georgiaToday();
    const days = await c.var.deps.stores.freeDays.change(c.var.session.user.id, (current) =>
      changeFreeDays(current, patch, today),
    );
    const body: FreeDaysResponse = { days };
    return c.json(body);
  });
