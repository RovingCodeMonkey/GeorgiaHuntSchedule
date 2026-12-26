import { zValidator } from '@hono/zod-validator';
import { Hono, type Context } from 'hono';
import { NotFoundError } from '../../domain/errors.js';
import { linkKeys } from '../../domain/link-keys.js';
import type { DueAnswerInput, LinkedQuestion } from '../../domain/stores.js';
import {
  firstName,
  LinkAnswerBodySchema,
  LinkKeyBodySchema,
  type DueAnswer,
  type DueAnswerBodySchema,
} from '../../domain/trip-events.js';
import { followersTold } from '../../domain/trip-followers.js';
import { visibleTrip } from '../../domain/trips.js';
import type { z } from 'zod';
import { byAddress, rateLimit } from '../middleware/rate-limit.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';
import { questionDto, type TripQuestionDto } from './trip-now-dto.js';

export interface AnswerQuestionResponse {
  readonly question: TripQuestionDto;
  /** First names of the others on the trip, and of the followers who get emails: they hear if nobody answers. */
  readonly others: readonly string[];
}

export interface AnswerSavedResponse {
  readonly answered: DueAnswer;
  /** When the site asks again; null when it doesn't. */
  readonly back_by: string | null;
}

export const dueAnswerInput = (body: z.output<typeof DueAnswerBodySchema>): DueAnswerInput => ({
  clientId: body.client_id,
  answer: body.answer,
  at: body.at,
  sentAt: body.sent_at ?? null,
});

const linkLimit = rateLimit({
  max: 30,
  windowMs: 10 * 60_000,
  key: byAddress,
  message: 'Too many tries in a short time. Wait a moment, or open the trip.',
});

/** One answer for a key that is wrong, old or of a question that is over, so a guess learns nothing. */
const stopped = (): NotFoundError =>
  new NotFoundError('This link has stopped working. Sign in and open your trip to check in.');

/** The question a key names, and the nonce of it that the key was made for. */
async function questionOf(
  c: Context<AppEnv>,
  key: string,
): Promise<{ readonly linked: LinkedQuestion; readonly nonce: string }> {
  const { config, stores } = c.var.deps;
  if (!config.auth) throw stopped();
  const keys = linkKeys(config.auth);
  const id = keys.idOf(key);
  const linked = id === null ? null : await stores.tripDue.linkedQuestion(id);
  if (!linked) throw stopped();
  const nonce = [linked.nonce, linked.answeredNonce].find((n) => n !== null && keys.verify('answer', key, n));
  if (!nonce) throw stopped();
  return { linked, nonce };
}

/**
 * "Are you back?" answered from its email, without signing in, under /api/answers. The key works for that one question and
 * nothing else, and travels only in a body, never in an address or a log. Looking changes nothing: mail programs open links.
 *
 * POST /look  { key } → { question, others }
 * POST /      { key, client_id, answer: back | later | not_going, at, sent_at? } → { answered, back_by }
 */
export const answerRoutes = new Hono<AppEnv>()
  .use(async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  })
  .use(linkLimit)
  .post('/look', zValidator('json', LinkKeyBodySchema, rejectInvalid), async (c) => {
    const { linked, nonce } = await questionOf(c, c.req.valid('json').key);
    const view = nonce === linked.nonce ? visibleTrip(linked.trip, { userId: linked.userId }) : null;
    if (!view?.question) throw stopped();
    return c.json<AnswerQuestionResponse>({
      question: questionDto(view.question),
      others: [
        ...view.people
          .filter((p) => p.status === 'going' && p.user.id !== linked.userId)
          .map((p) => firstName(p.user.name)),
        ...followersTold(linked.trip, linked.userId).map((f) => (f.friend ? firstName(f.name) : f.name)),
      ],
    });
  })
  .post('/', zValidator('json', LinkAnswerBodySchema, rejectInvalid), async (c) => {
    const body = c.req.valid('json');
    const { linked, nonce } = await questionOf(c, body.key);
    const { stores } = c.var.deps;
    await stores.trips.answerDue(linked.trip.id, linked.userId, { ...dueAnswerInput(body), nonce });
    const trip = await stores.trips.get(linked.trip.id, linked.userId);
    if (trip) c.var.deps.tripLive?.broadcastNews(trip.id, trip.rev);
    const now = trip && visibleTrip(trip, { userId: linked.userId })?.now.find((s) => s.userId === linked.userId);
    return c.json<AnswerSavedResponse>({ answered: body.answer, back_by: now?.backBy ?? null });
  });
