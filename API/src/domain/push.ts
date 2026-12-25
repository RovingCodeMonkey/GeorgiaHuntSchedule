/**
 * Phone notifications: where one goes (a device of a user) and what it holds. Pure. Adapters live in `infra/push`, one sender
 * per kind of device. A push service (Google, Apple, Mozilla, Microsoft) carries the message sealed: only the phone reads it.
 */
import { z } from 'zod';
import type { DueAnswer } from './trip-events.js';

/** A browser now; the phone app adds its own (docs/plans/2026-12-trips-5-phone-app.md). */
export const DEVICE_KINDS = ['browser'] as const;
export type DeviceKind = (typeof DEVICE_KINDS)[number];

/** Of one user at most: a new one takes the place of the one turned on first. */
export const MAX_DEVICES = 10;

/** What a browser gives for itself: its address at its push service, and the keys that seal a message for it. */
export interface PushTarget {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
}

export interface DeviceState extends PushTarget {
  readonly id: number;
  readonly kind: DeviceKind;
  /** ISO timestamp. */
  readonly createdAt: string;
}

/** What a user wants to hear on their phones. Someone overdue always comes: only turning the phone off stops that. */
export interface PushChoices {
  /** Others' check-ins on a trip with this user, or on one they follow. */
  readonly checkIns: boolean;
}

/**
 * The hosts of the browsers' push services: Chrome and others (Google), Safari (Apple), Firefox (Mozilla), Edge (Microsoft).
 * The server sends to no other address, or anyone signed in could make it call any.
 */
const PUSH_HOSTS =
  /^(?:fcm\.googleapis\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)$/;

export function isPushAddress(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const { protocol, hostname, port, username, password } = new URL(address);
  return protocol === 'https:' && port === '' && username === '' && password === '' && PUSH_HOSTS.test(hostname);
}

/** A key of this many bytes, as browsers write it (base64url). */
const pushKey = (length: number): z.ZodType<string> =>
  z
    .string()
    .max(200)
    .refine((v) => /^[\w-]+={0,2}$/.test(v) && Buffer.from(v, 'base64url').length === length, 'Not a push key');

/** A browser's `PushSubscription.toJSON()`; what else it holds is left out. */
export const DeviceBodySchema = z.object({
  endpoint: z.string().max(2_000).refine(isPushAddress, 'Not a push service this site knows'),
  keys: z.object({ p256dh: pushKey(65), auth: pushKey(16) }),
});

export const PushChoicesBodySchema = z.strictObject({ check_ins: z.boolean() });

/** The answers to "Are you back?" that a notification has room for. */
export type PushAnswer = Extract<DueAnswer, 'back' | 'later'>;

/** One notification. */
export interface PushMessage {
  readonly title: string;
  readonly body: string;
  /** Takes the place of the one before it with this tag, on the phone and at the push service while the phone is off. */
  readonly tag: string;
  /** The page of this site it opens. */
  readonly path: string;
  /** Buttons that answer "Are you back?" where the phone shows them (not on an iPhone), and the key they answer it with. */
  readonly question: {
    readonly key: string;
    readonly buttons: readonly { readonly answer: PushAnswer; readonly label: string }[];
  } | null;
  /** Wakes a sleeping phone. */
  readonly urgent: boolean;
  /** How long the push service keeps it for a phone that is off, in seconds. */
  readonly keepSeconds: number;
}

/** What the service worker (`Web/src/sw/sw.ts`) reads of a message. */
export type PushPayload = Pick<PushMessage, 'title' | 'body' | 'tag' | 'path' | 'question'>;

export interface Pusher {
  /** `gone`: the device takes no more, so its row can go. Rejects when it is worth another try. */
  send(device: DeviceState, message: PushMessage): Promise<'sent' | 'gone'>;
}
