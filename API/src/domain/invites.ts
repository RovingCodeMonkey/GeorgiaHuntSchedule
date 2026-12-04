/**
 * Hunt invites: a user going on a hunt invites friends to it, for some or all of their own days.
 * Accepting marks the invitee Going for those days. Personal data: never audited.
 */
import { z } from 'zod';

export const HUNT_INVITE_STATUSES = ['pending', 'accepted', 'declined'] as const;
export type HuntInviteStatus = (typeof HUNT_INVITE_STATUSES)[number];

/** Friends one request may invite. */
export const MAX_INVITE_RECIPIENTS = 20;
/** Pending invites one user may have sent at once. */
export const MAX_PENDING_INVITES = 200;
export const MAX_INVITE_NOTE = 200;
/** Invites listed per side (newest first). */
export const MAX_LISTED_INVITES = 100;
/** Answered invites stay in their sender's list this long. */
export const ANSWERED_INVITE_DAYS = 30;

/**
 * `{ hunt_id, user_ids, from?, to?, note? }`. Without days the invite covers the sender's own days
 * (the whole hunt when they set none); with them, they must lie inside the sender's days.
 */
export const HuntInviteBodySchema = z
  .object({
    hunt_id: z.number().int().positive(),
    user_ids: z.array(z.string().trim().min(1).max(100)).min(1).max(MAX_INVITE_RECIPIENTS),
    from: z.iso.date().nullable().optional(),
    to: z.iso.date().nullable().optional(),
    note: z.string().trim().max(MAX_INVITE_NOTE).optional(),
  })
  .refine((b) => (b.from == null) === (b.to == null), { error: 'Give both "from" and "to", or neither' })
  .refine((b) => b.from == null || b.to == null || b.from <= b.to, { error: '"from" must not be after "to"' });

export const InviteIdParamSchema = z.object({ inviteId: z.coerce.number().int().positive() });
