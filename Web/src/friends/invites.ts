/** Hunt invites: pure labels for the Friends page. */
import type { HuntInviteDto } from '@ga-hunts/api/rpc';
import { daysSummary, SUMMARY_RUNS } from '../marks/days';
import { dateRangeLabel, huntTitle } from '../search/format';

/** "Oct 3–6", "Sep 12–16, 19–20", or "Whole hunt · Sep 12 – Oct 16, 2026" (or just "Whole hunt" when undated). */
export function inviteDaysLabel(invite: Pick<HuntInviteDto, 'days' | 'hunt'>): string {
  if (invite.days && invite.days.length > 0) return daysSummary(invite.days, SUMMARY_RUNS);
  const dates = dateRangeLabel(invite.hunt.start_date, invite.hunt.end_date);
  return dates ? `Whole hunt · ${dates}` : 'Whole hunt';
}

/** "Deer · Archery · Allatoona WMA". */
export function inviteHuntLabel(invite: Pick<HuntInviteDto, 'hunt'>): string {
  return `${huntTitle(invite.hunt)} · ${invite.hunt.location_name}`;
}

export const INVITE_STATUS_LABELS: Readonly<Record<HuntInviteDto['status'], string>> = {
  pending: 'Waiting',
  accepted: 'Accepted',
  declined: 'Declined',
};
