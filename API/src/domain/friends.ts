/**
 * Friends: people a signed-in user found (by exact email or phone, or by name when they opted in)
 * and who accepted a request. Personal data: never audited, never in a shared link, and a user's
 * email and phone are never shown to anyone else.
 */
import { z } from 'zod';
import { userNameProblem } from './user-names.js';

/** How another user stands with the one asking. */
export const FRIEND_RELATIONS = ['none', 'friend', 'outgoing', 'incoming'] as const;
export type FriendRelation = (typeof FRIEND_RELATIONS)[number];

/** Stored states of a pair. A declined request is kept (hidden) so it can't be repeated at once. */
export const FRIENDSHIP_STATUSES = ['pending', 'accepted', 'declined'] as const;
export type FriendshipStatus = (typeof FRIENDSHIP_STATUSES)[number];

/** Pending requests one user may have out at once. */
export const MAX_PENDING_OUTGOING = 50;
/** After a decline, the same person's new requests are quietly dropped for this long. */
export const DECLINE_COOLDOWN_DAYS = 30;
/** A name search needs this many characters, so it can't list everyone. */
export const MIN_NAME_QUERY = 3;
export const MAX_NAME_RESULTS = 10;
/** Phones aren't verified, so several accounts may give the same number. */
export const MAX_PHONE_RESULTS = 5;
/** Longest search text accepted. */
export const MAX_QUERY_LENGTH = 200;

/**
 * A US phone number as E.164 (`+15551234567`), or null when it isn't one. Punctuation and spaces
 * are ignored; 10 digits get the +1 country code, 11 must start with 1.
 */
export function normalizePhone(input: string): string | null {
  const trimmed = input.trim();
  if (!/^\+?[\d\s().-]+$/.test(trimmed)) return null;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  return null;
}

export type FriendQuery =
  | { readonly kind: 'email'; readonly email: string }
  | { readonly kind: 'phone'; readonly phone: string }
  | { readonly kind: 'name'; readonly name: string };

/** What a search box's text means: an email, a phone number, or part of a name (null: too short). */
export function classifyQuery(text: string): FriendQuery | null {
  const query = text.trim().replace(/\s+/g, ' ');
  if (query.includes('@')) return { kind: 'email', email: query.toLowerCase() };
  const phone = normalizePhone(query);
  if (phone) return { kind: 'phone', phone };
  if (/^[\d\s().+-]+$/.test(query)) return null; // digits, but not a whole number
  return query.length >= MIN_NAME_QUERY ? { kind: 'name', name: query } : null;
}

export const FriendSearchBodySchema = z.object({ query: z.string().trim().min(1).max(MAX_QUERY_LENGTH) });
export const FriendRequestBodySchema = z.object({ user_id: z.string().trim().min(1).max(100) });
export const UserIdParamSchema = z.object({ userId: z.string().trim().min(1).max(100) });
export const FriendInviteBodySchema = z.object({
  email: z.email().max(254),
  /** Blank or missing: the address's local part. */
  name: z
    .string()
    .trim()
    .superRefine((name, ctx) => {
      const problem = name === '' ? null : userNameProblem(name);
      if (problem !== null) ctx.addIssue({ code: 'custom', message: problem });
    })
    .optional(),
});

/**
 * Changes to the account's friend settings (phone null = none given). One left out stays as it is: several places
 * change these, and none may send what it doesn't show, as that can be old.
 */
export const FriendProfileBodySchema = z.object({
  phone: z
    .string()
    .trim()
    .max(40)
    .nullable()
    .transform((v, ctx) => {
      if (v === null || v === '') return null;
      const phone = normalizePhone(v);
      if (!phone) {
        ctx.addIssue({ code: 'custom', message: 'Enter a 10-digit US phone number' });
        return z.NEVER;
      }
      return phone;
    })
    .optional(),
  findable_by_name: z.boolean().optional(),
  share_marks: z.boolean().optional(),
  email_notices: z.boolean().optional(),
  allow_nearby_asks: z.boolean().optional(),
  receive_nearby_asks: z.boolean().optional(),
});
export type FriendProfileInput = z.output<typeof FriendProfileBodySchema>;
