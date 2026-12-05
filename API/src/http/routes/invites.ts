import { zValidator } from '@hono/zod-validator';
import { Hono, type Context } from 'hono';
import { HuntInviteBodySchema, InviteIdParamSchema, type HuntInviteStatus } from '../../domain/invites.js';
import type { HuntInviteLists, StoredHuntInvite } from '../../domain/stores.js';
import { authOrNotFound, requireSession } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rate-limit.js';
import { georgiaToday } from '../../lib/georgia-today.js';
import { onceADay } from '../once-a-day.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';
import type { FriendDto } from './friends.js';

/** What an invite shows about its hunt. */
export interface InviteHuntDto {
  readonly id: number;
  readonly season_start_year: number;
  readonly public_land_id: number | null;
  readonly location_name: string;
  readonly animal: string;
  readonly weapon_type: string;
  readonly start_date: string | null;
  readonly end_date: string | null;
}

export interface HuntInviteDto {
  readonly id: number;
  readonly hunt: InviteHuntDto;
  readonly from_user: FriendDto;
  readonly to_user: FriendDto;
  /** The days invited to (ISO, inclusive); null = the whole hunt. */
  readonly from: string | null;
  readonly to: string | null;
  readonly note: string;
  readonly status: HuntInviteStatus;
  readonly created_at: string;
  readonly responded_at: string | null;
}

export interface HuntInvitesResponse {
  /** Waiting for this user's answer. */
  readonly incoming: readonly HuntInviteDto[];
  /** Sent by this user: waiting, or answered in the last 30 days. */
  readonly outgoing: readonly HuntInviteDto[];
}

/** Invites send email, so they are fewer than other writes. */
export const HUNT_INVITE_LIMIT = { name: 'hunt-invite-send', max: 30, windowMs: 60 * 60_000 } as const;
const MINUTE = 60_000;

const sendLimit = rateLimit({ ...HUNT_INVITE_LIMIT, message: 'You have sent many invites lately. Try again later.' });
const writeLimit = rateLimit({
  max: 60,
  windowMs: MINUTE,
  message: 'Too many changes in a short time. Wait a moment.',
});

const inviteDto = (i: StoredHuntInvite): HuntInviteDto => ({
  id: i.id,
  hunt: {
    id: i.hunt.id,
    season_start_year: i.hunt.seasonStartYear,
    public_land_id: i.hunt.publicLandId,
    location_name: i.hunt.locationName,
    animal: i.hunt.animal,
    weapon_type: i.hunt.weaponType,
    start_date: i.hunt.startDate,
    end_date: i.hunt.endDate,
  },
  from_user: { id: i.from.id, name: i.from.name, image: i.from.image },
  to_user: { id: i.to.id, name: i.to.name, image: i.to.image },
  from: i.fromDate,
  to: i.toDate,
  note: i.note,
  status: i.status,
  created_at: i.createdAt,
  responded_at: i.respondedAt,
});

const listsDto = (lists: HuntInviteLists): HuntInvitesResponse => ({
  incoming: lists.incoming.map(inviteDto),
  outgoing: lists.outgoing.map(inviteDto),
});

async function listsOf(c: Context<AppEnv>): Promise<HuntInviteLists> {
  return c.var.deps.stores.invites.list(c.var.session.user.id, georgiaToday());
}

/**
 * Hunt invites of the signed-in user, under /api/me/invites (404 with sign-in off, 401 signed
 * out). Never cached, never audited. People are `FriendDto`s: never an email or phone.
 *
 * GET    /                      { incoming, outgoing }
 * POST   /                      { hunt_id, user_ids, from?, to?, note? } → invites friends to a hunt the user is Going on
 * POST   /:inviteId/accept      marks the hunt Going for the invite's days
 * POST   /:inviteId/decline
 * DELETE /:inviteId             the sender withdraws an invite
 */
export const inviteRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .use(async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  })
  .get('/', async (c) => c.json(listsDto(await listsOf(c))))
  .post('/', sendLimit, zValidator('json', HuntInviteBodySchema, rejectInvalid), async (c) => {
    const me = c.var.session.user;
    const body = c.req.valid('json');
    const days = body.from && body.to ? { from: body.from, to: body.to } : null;
    const note = body.note ?? '';
    const { invited } = await c.var.deps.stores.invites.send(
      me.id,
      body.hunt_id,
      body.user_ids,
      days,
      note,
      georgiaToday(),
    );
    const lists = await listsOf(c);
    // Email each friend newly invited (once a day per sender, hunt and friend), unless they turned emails off.
    // Up to 20 at once, side by side: a slow mail server delays the reply by one send, not by twenty.
    // Failures are logged by the sender, never thrown.
    const auth = authOrNotFound(c);
    await Promise.all(
      invited.map(async (toId) => {
        const sent = lists.outgoing.find(
          (i) => i.to.id === toId && i.hunt.id === body.hunt_id && i.status === 'pending',
        );
        if (!sent) return;
        if (!(await onceADay(c.var.deps.stores, `hunt-invite:${me.id}:${toId}:${String(body.hunt_id)}`))) return;
        const to = await c.var.deps.stores.friends.noticeEmail(toId);
        if (!to) return;
        await auth.sendHuntInviteNotice(to, {
          sender: me.name,
          hunt: `${sent.hunt.animal} · ${sent.hunt.weaponType} at ${sent.hunt.locationName}`,
          from: sent.fromDate,
          to: sent.toDate,
          note,
        });
      }),
    );
    return c.json(listsDto(lists));
  })
  .post('/:inviteId/accept', writeLimit, zValidator('param', InviteIdParamSchema, rejectInvalid), async (c) => {
    await c.var.deps.stores.invites.accept(c.var.session.user.id, c.req.valid('param').inviteId);
    return c.json(listsDto(await listsOf(c)));
  })
  .post('/:inviteId/decline', writeLimit, zValidator('param', InviteIdParamSchema, rejectInvalid), async (c) => {
    await c.var.deps.stores.invites.decline(c.var.session.user.id, c.req.valid('param').inviteId);
    return c.json(listsDto(await listsOf(c)));
  })
  .delete('/:inviteId', writeLimit, zValidator('param', InviteIdParamSchema, rejectInvalid), async (c) => {
    await c.var.deps.stores.invites.cancel(c.var.session.user.id, c.req.valid('param').inviteId);
    return c.json(listsDto(await listsOf(c)));
  });
