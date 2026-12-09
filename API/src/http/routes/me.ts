import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import {
  HuntIdParamSchema,
  bodyDates,
  HuntMarkBodySchema,
  MySettingsBodySchema,
  type HuntMark,
  type MarkView,
} from '../../domain/marks.js';
import { FriendProfileBodySchema } from '../../domain/friends.js';
import type { FriendProfile, StoredHuntMark } from '../../domain/stores.js';
import { requireSession } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rate-limit.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';

/** One of the user's marks, with the hunt's place, animal and weapon (so pages can filter without a search). */
export interface HuntMarkDto {
  readonly hunt_id: number;
  readonly status: HuntMark;
  /** The days the mark covers (ISO, inclusive); null = the whole hunt. */
  readonly from: string | null;
  readonly to: string | null;
  readonly updated_at: string;
  readonly season_start_year: number;
  readonly public_land_id: number | null;
  readonly location_name: string;
  readonly animal: string;
  readonly weapon_type: string;
}

export interface MyMarksResponse {
  readonly marks: readonly HuntMarkDto[];
}

export interface MySettingsResponse {
  /** The "My marks" choice, in `MARK_VIEWS` order. */
  readonly show_marks: readonly MarkView[];
}

/** The account's friend settings. Only the user themself ever sees `phone`. */
export interface MyProfileResponse {
  /** E.164, or null. */
  readonly phone: string | null;
  readonly findable_by_name: boolean;
  readonly share_marks: boolean;
  readonly email_notices: boolean;
}

const profileDto = (p: FriendProfile): MyProfileResponse => ({
  phone: p.phone,
  findable_by_name: p.findableByName,
  share_marks: p.shareMarks,
  email_notices: p.emailNotices,
});

/** Marking is quick to click; this only stops a runaway script. Per user. */
export const MARK_WRITE_LIMIT = { max: 120, windowMs: 60_000 } as const;

const toDto = (m: StoredHuntMark): HuntMarkDto => ({
  hunt_id: m.huntId,
  status: m.status,
  from: m.from,
  to: m.to,
  updated_at: m.updatedAt,
  season_start_year: m.seasonStartYear,
  public_land_id: m.publicLandId,
  location_name: m.locationName,
  animal: m.animal,
  weapon_type: m.weaponType,
});

const limit = rateLimit({ ...MARK_WRITE_LIMIT, message: 'Too many changes in a short time. Wait a moment.' });

/**
 * The signed-in user's own data, beside GET /api/me (404 with sign-in off, 401 signed out). Never
 * cached, never audited; the user is always the session's, never one named in the request.
 *
 * GET    /api/me/marks            every mark, newest first
 * PUT    /api/me/marks/:huntId    { status: "interested" | "going" | "ignored", from?, to? } (replaces an earlier mark;
 *                                  from/to: the days it covers, null for the whole hunt, absent to keep them;
 *                                  none with "ignored", which always covers the whole hunt)
 * DELETE /api/me/marks/:huntId
 * PUT    /api/me/settings         { show_marks?: ("none" | "interested" | "going" | "ignored")[] } (1–4, distinct)
 * GET    /api/me/profile          the account's friend settings
 * PUT    /api/me/profile          { phone (US, or null), findable_by_name, share_marks, email_notices }
 */
export const myDataRoutes = new Hono<AppEnv>()
  .get('/marks', requireSession, async (c) => {
    c.header('Cache-Control', 'no-store');
    const marks = await c.var.deps.stores.marks.list(c.var.session.user.id);
    const body: MyMarksResponse = { marks: marks.map(toDto) };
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
      const mark = await c.var.deps.stores.marks.set(c.var.session.user.id, huntId, body.status, bodyDates(body));
      return c.json(toDto(mark));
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
    const saved = await c.var.deps.stores.friends.setProfile(c.var.session.user.id, {
      phone: body.phone,
      findableByName: body.findable_by_name,
      shareMarks: body.share_marks,
      emailNotices: body.email_notices,
    });
    return c.json(profileDto(saved));
  })
  .put('/settings', requireSession, limit, zValidator('json', MySettingsBodySchema, rejectInvalid), async (c) => {
    c.header('Cache-Control', 'no-store');
    const userId = c.var.session.user.id;
    const { show_marks } = c.req.valid('json');
    if (show_marks) await c.var.deps.stores.marks.setShowMarks(userId, show_marks);
    const body: MySettingsResponse = { show_marks: await c.var.deps.stores.marks.getShowMarks(userId) };
    return c.json(body);
  });
