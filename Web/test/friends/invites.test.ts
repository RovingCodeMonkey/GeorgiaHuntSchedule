import { describe, expect, it } from 'vitest';
import { inviteDaysLabel, inviteHuntLabel } from '../../src/friends/invites';
import { inviteErrorText } from '../../src/friends/useInvites';
import { ApiError } from '../../src/api/client';
import { huntInvite } from '../msw/auth';

describe('hunt invite labels', () => {
  it('names the hunt and the days invited to', () => {
    expect(inviteHuntLabel(huntInvite())).toBe('Deer · Archery · Allatoona WMA');
    expect(inviteDaysLabel(huntInvite())).toBe('Oct 3–6');
    expect(inviteDaysLabel(huntInvite({ from: null, to: null }))).toBe('Whole hunt · Sep 12 – Oct 16, 2026');
    const undated = huntInvite({ from: null, to: null });
    expect(inviteDaysLabel({ ...undated, hunt: { ...undated.hunt, start_date: null, end_date: null } })).toBe(
      'Whole hunt',
    );
  });

  it('shows only our own error sentences', () => {
    const error = (code: string, message: string): ApiError => new ApiError(message, 400, code, null);
    expect(inviteErrorText(error('VALIDATION_FAILED', 'You can only invite your friends'), 'Nope')).toBe(
      'You can only invite your friends',
    );
    expect(inviteErrorText(error('VALIDATION_FAILED', 'user_ids: Too small'), 'Nope')).toBe('Nope');
    expect(inviteErrorText(error('NOT_FOUND', 'No such hunt invite'), 'Nope')).toBe(
      'That invite or hunt is no longer there.',
    );
    expect(inviteErrorText(new Error('boom'), 'Nope')).toBe('Nope');
  });
});
