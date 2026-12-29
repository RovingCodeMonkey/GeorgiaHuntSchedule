/**
 * Asking other opted-in groups in the area ("Have you seen Sam?", trips stage 4) and stopping an ask from the owner's email.
 */
import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { NotFoundError } from '../../domain/errors.js';
import { linkKeys } from '../../domain/link-keys.js';
import {
  NearbyAnswerBodySchema,
  NearbyAskParamSchema,
  NearbyReportBodySchema,
  StopAskBodySchema,
} from '../../domain/nearby.js';
import type { NearbyAskPreview, NearbyAskView } from '../../domain/stores.js';
import { requireSession } from '../middleware/auth.js';
import { byAddress, rateLimit } from '../middleware/rate-limit.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';

export interface NearbyAskPreviewDto {
  readonly eligible: boolean;
  readonly reason: string | null;
  readonly code: string | null;
  readonly first_name: string;
  readonly area_label: string;
  readonly overdue_since: string | null;
  readonly vehicle_line: string;
  readonly other_groups: number;
  readonly hunters: number;
  readonly recipient_count: number;
  readonly existing_ask_id: number | null;
}

export interface NearbyAskCreateResponse {
  readonly ask_id: number;
  readonly recipient_count: number;
  readonly other_groups: number;
  readonly hunters: number;
}

export interface NearbyAskViewDto {
  readonly id: number;
  readonly status: 'open' | 'cleared' | 'stopped';
  readonly first_name: string;
  readonly area_label: string;
  readonly overdue_since: string;
  readonly vehicle_line: string;
  readonly requested_by_kind: 'member' | 'follower' | 'auto';
  readonly requested_at: string;
  readonly closed_at: string | null;
  readonly my_answer: {
    readonly saw: 'person' | 'vehicle' | 'neither';
    readonly at: string | null;
    readonly place_words: string;
    readonly note: string;
    readonly answered_at: string;
  } | null;
  readonly reported: boolean;
}

export interface NearbyAskResponse {
  readonly ask: NearbyAskViewDto;
}

export interface NearbyAnswerResponse {
  readonly saved: true;
  readonly ask: NearbyAskViewDto;
}

export interface NearbyReportResponse {
  readonly reported: true;
}

export interface NearbyStopResponse {
  readonly stopped: boolean;
  readonly already_closed: boolean;
}

export const previewDto = (p: NearbyAskPreview): NearbyAskPreviewDto => ({
  eligible: p.eligible,
  reason: p.reason,
  code: p.code,
  first_name: p.firstName,
  area_label: p.areaLabel,
  overdue_since: p.overdueSince,
  vehicle_line: p.vehicleLine,
  other_groups: p.otherGroups,
  hunters: p.hunters,
  recipient_count: p.recipientCount,
  existing_ask_id: p.existingAskId,
});

const viewDto = (v: NearbyAskView): NearbyAskViewDto => ({
  id: v.id,
  status: v.status,
  first_name: v.firstName,
  area_label: v.areaLabel,
  overdue_since: v.overdueSince,
  vehicle_line: v.vehicleLine,
  requested_by_kind: v.requestedByKind,
  requested_at: v.requestedAt,
  closed_at: v.closedAt,
  my_answer: v.myAnswer && {
    saw: v.myAnswer.saw,
    at: v.myAnswer.at,
    place_words: v.myAnswer.placeWords,
    note: v.myAnswer.note,
    answered_at: v.myAnswer.answeredAt,
  },
  reported: v.reported,
});

const stopLimit = rateLimit({
  max: 60,
  windowMs: 10 * 60_000,
  key: byAddress,
  message: 'Too many tries in a short time. Wait a few minutes.',
});

const answerLimit = rateLimit({
  max: 30,
  windowMs: 10 * 60_000,
  message: 'Too many tries in a short time. Wait a few minutes.',
});

/**
 * Mounts under /api/nearby:
 * - POST /stop           { key } (signed from owner email, no sign-in needed) -> { stopped, already_closed }
 * - GET  /:askId         signed-in recipient views request (404 otherwise) -> { ask }
 * - POST /:askId         signed-in recipient answers ("person" | "vehicle" | "neither") -> { saved, ask }
 * - POST /:askId/report  signed-in recipient reports abuse -> { reported: true } (the first time: saved for staff, and emails
 *                        the owner a stop link)
 */
export const nearbyRoutes = new Hono<AppEnv>()
  .use(async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  })
  .post('/stop', stopLimit, zValidator('json', StopAskBodySchema, rejectInvalid), async (c) => {
    const { config, stores } = c.var.deps;
    if (!config.auth) throw new NotFoundError('This link has stopped working');
    const keys = linkKeys(config.auth);
    const { key } = c.req.valid('json');
    const askId = keys.idOf(key);
    if (askId === null) throw new NotFoundError('This link has stopped working');
    const nonce = await stores.nearby.nonceOf(askId);
    if (nonce === null || !keys.verify('stop_ask', key, nonce))
      throw new NotFoundError('This link has stopped working');
    const found = await stores.nearby.stop(askId, nonce, new Date());
    if (!found) throw new NotFoundError('This link has stopped working');
    if (found.stopped && found.rev !== null) {
      c.var.deps.tripLive?.broadcastNews(found.tripId, found.rev);
    }
    return c.json<NearbyStopResponse>({ stopped: found.stopped, already_closed: !found.stopped });
  })
  .get('/:askId', requireSession, zValidator('param', NearbyAskParamSchema, rejectInvalid), async (c) => {
    const { askId } = c.req.valid('param');
    const view = await c.var.deps.stores.nearby.getForRecipient(askId, c.var.session.user.id);
    if (!view) throw new NotFoundError('No such request');
    return c.json<NearbyAskResponse>({ ask: viewDto(view) });
  })
  .post(
    '/:askId',
    requireSession,
    answerLimit,
    zValidator('param', NearbyAskParamSchema, rejectInvalid),
    zValidator('json', NearbyAnswerBodySchema, rejectInvalid),
    async (c) => {
      const { askId } = c.req.valid('param');
      const body = c.req.valid('json');
      const userId = c.var.session.user.id;
      const result = await c.var.deps.stores.nearby.answer(
        askId,
        userId,
        {
          saw: body.saw,
          at: body.at,
          spot: body.spot,
          placeWords: body.place_words,
          note: body.note,
        },
        new Date(),
      );
      if (result.rev !== null) c.var.deps.tripLive?.broadcastNews(result.tripId, result.rev);
      const after = await c.var.deps.stores.nearby.getForRecipient(askId, userId);
      if (!after) throw new NotFoundError('No such request');
      return c.json<NearbyAnswerResponse>({ saved: true, ask: viewDto(after) });
    },
  )
  .post(
    '/:askId/report',
    requireSession,
    answerLimit,
    zValidator('param', NearbyAskParamSchema, rejectInvalid),
    zValidator('json', NearbyReportBodySchema, rejectInvalid),
    async (c) => {
      const { askId } = c.req.valid('param');
      const { reason } = c.req.valid('json');
      const result = await c.var.deps.stores.nearby.report(askId, c.var.session.user.id, reason, new Date());
      const { auth, config } = c.var.deps;
      if (auth && result.ownerEmail && result.reportId !== null) {
        await Promise.all([
          auth.sendOwnerNearbyReportNotice(result.ownerEmail),
          auth.sendNearbyReportNotice(result.reportId, config.contactEmail),
        ]);
      }
      return c.json<NearbyReportResponse>({ reported: true });
    },
  );
