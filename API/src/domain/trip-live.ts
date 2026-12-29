/**
 * Shared protocol for trip WebSocket connections (`/api/trips/:tripId/live`). Pure TypeScript (no `ws` or HTTP imports),
 * exported to the Web as `@ga-hunts/api/trip-live`.
 *
 * Only messages travel whole because everyone going on a trip may read every message. Everything else (check-ins, pins,
 * overdue state) sends `{ type: 'news', rev }` so `visibleTrip` remains the single place deciding who sees what.
 */
import { z } from 'zod';
import { MAX_PHOTOS_PER_MESSAGE, TripPhotoSlotSchema } from './photos.js';
import { MAX_MESSAGE_LENGTH, MessageBodySchema } from './trip-events.js';

export const WS_MAX_PAYLOAD = 16 * 1024;
export const WS_BEAT_MS = 25_000;
export const WS_SILENCE_MS = 40_000;
export const WS_RECHECK_MS = 5 * 60_000;
export const WS_OFFLINE_GRACE_MS = 10_000;
export const WS_TYPING_SHOW_MS = 5_000;
export const WS_TYPING_SEND_MS = 3_000;
export const WS_SEEN_SEND_MS = 2_000;
export const WS_BACKGROUND_CLOSE_MS = 30_000;
export const WS_SEND_FALLBACK_MS = 5_000;
export const WS_NEWS_JITTER_MIN_MS = 100;
export const WS_NEWS_JITTER_MAX_MS = 500;
export const WS_MAX_PER_USER = 5;
export const WS_MAX_TOTAL = 2_000;
/** Everything one connection sends, sense or not. A busy page sends about 85: beats, typing, seen and 30 messages. */
export const WS_MAX_FRAMES_PER_MIN = 120;
export const WS_MAX_BUFFERED_BYTES = 256 * 1024;
/** How long the other side has to answer a goodbye before the socket is cut. */
export const WS_GOODBYE_MS = 2_000;

export const WS_CLOSE = {
  restart: 1012,
  rateLimit: 1008,
  unauthorized: 4401,
  notOnTrip: 4404,
} as const;

export interface LivePersonDto {
  readonly id: string;
  readonly name: string;
  readonly image: string | null;
}

export interface LivePhotoDto {
  readonly id: number;
  readonly width: number;
  readonly height: number;
  readonly alt: string;
  readonly ready: boolean;
}

/** Shape matches `TripEventDto` for messages (`kind === 'message'`). */
export interface LiveEventDto {
  readonly id: number;
  readonly kind: string;
  readonly about: LivePersonDto;
  readonly by: LivePersonDto | null;
  readonly text: string;
  readonly note: string;
  readonly at: string;
  readonly received_at: string | null;
  readonly rev: number;
  readonly removed: boolean;
  readonly photos?: readonly LivePhotoDto[];
}

/** Who the page is open as: the connection may have been made with someone else's sign-in since. */
const user_id = z.string();

/** Frames accepted from a client over the WebSocket. Each that does something names its user. */
export const ClientLiveFrameSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('say'),
      client_id: MessageBodySchema.shape.client_id,
      text: z.string().trim().max(MAX_MESSAGE_LENGTH).default(''),
      photos: z.array(TripPhotoSlotSchema).max(MAX_PHOTOS_PER_MESSAGE).optional(),
      at: MessageBodySchema.shape.at,
      sent_at: MessageBodySchema.shape.sent_at,
      user_id,
    })
    .refine((b) => b.text.length > 0 || (b.photos !== undefined && b.photos.length > 0), {
      error: 'Write a message or add a photo',
    }),
  z.object({
    type: z.literal('seen'),
    rev: z.number().int().nonnegative(),
    user_id,
  }),
  z.object({
    type: z.literal('typing'),
    user_id,
  }),
  z.object({
    type: z.literal('beat'),
  }),
]);
export type ClientLiveFrame = z.infer<typeof ClientLiveFrameSchema>;

/** Frames sent by the server over the WebSocket. */
export type ServerLiveFrame =
  | {
      readonly type: 'hello';
      readonly rev: number;
      readonly online: readonly string[];
      readonly seen: Readonly<Record<string, number>>;
    }
  | {
      readonly type: 'message';
      readonly event: LiveEventDto;
      readonly rev: number;
      /** Only to its author: which of the messages they sent has arrived. */
      readonly client_id?: string | undefined;
    }
  | { readonly type: 'news'; readonly rev: number }
  | { readonly type: 'seen'; readonly user_id: string; readonly rev: number }
  | { readonly type: 'typing'; readonly user_id: string }
  | { readonly type: 'online'; readonly user_id: string; readonly online: boolean }
  | { readonly type: 'no'; readonly client_id: string; readonly code: string; readonly message: string }
  | { readonly type: 'beat' };

const LivePersonSchema = z.object({
  id: z.string(),
  name: z.string(),
  image: z.string().nullable(),
});

const LivePhotoSchema = z.object({
  id: z.number().int(),
  width: z.number().int(),
  height: z.number().int(),
  alt: z.string(),
  ready: z.boolean(),
});

const LiveEventSchema = z.object({
  id: z.number().int(),
  kind: z.string(),
  about: LivePersonSchema,
  by: LivePersonSchema.nullable(),
  text: z.string(),
  note: z.string(),
  at: z.string(),
  received_at: z.string().nullable(),
  rev: z.number().int(),
  removed: z.boolean(),
  photos: z.array(LivePhotoSchema).default([]),
});

const ServerLiveFrameSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('hello'),
    rev: z.number().int(),
    online: z.array(z.string()),
    seen: z.record(z.string(), z.number().int()),
  }),
  z.object({
    type: z.literal('message'),
    event: LiveEventSchema,
    rev: z.number().int(),
    client_id: z.string().optional(),
  }),
  z.object({
    type: z.literal('news'),
    rev: z.number().int(),
  }),
  z.object({
    type: z.literal('seen'),
    user_id: z.string(),
    rev: z.number().int(),
  }),
  z.object({
    type: z.literal('typing'),
    user_id: z.string(),
  }),
  z.object({
    type: z.literal('online'),
    user_id: z.string(),
    online: z.boolean(),
  }),
  z.object({
    type: z.literal('no'),
    client_id: z.string(),
    code: z.string(),
    message: z.string(),
  }),
  z.object({
    type: z.literal('beat'),
  }),
]);

/** Safely parses a raw JSON text frame from the server; returns null for malformed or unknown frames. */
export function parseServerLiveFrame(raw: string): ServerLiveFrame | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    const result = ServerLiveFrameSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
