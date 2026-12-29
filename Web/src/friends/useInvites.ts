/**
 * Hunt invites: a user going on a hunt invites friends for some of their days; accepting marks the
 * invitee Going for those days. Queries and writes; every write shows a toast.
 */
import type { HuntInviteDto, HuntInvitesResponse } from '@ga-hunts/api/rpc';
import { notifications } from '@mantine/notifications';
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { api, ApiError, unwrap } from '../api/client';
import { samePageUser } from '../api/pageUser';
import { refreshMe, useMe } from '../auth/session';
import { refreshMarks } from '../marks/useMarks';
import { friendErrorText, HUNT_INVITES_KEY } from './useFriends';
import type { DayRange } from '../marks/days';

export type { HuntInviteDto, HuntInvitesResponse };

/** Invites to and from the user (only while signed in). */
export function useHuntInvites(): UseQueryResult<HuntInvitesResponse> {
  const signedIn = Boolean(useMe().data?.user);
  return useQuery({
    queryKey: HUNT_INVITES_KEY,
    queryFn: () => unwrap(api.me.invites.$get()),
    enabled: signedIn,
    staleTime: 30_000,
  });
}

export interface InviteRequest {
  readonly huntId: number;
  readonly userIds: readonly string[];
  /** Null: the sender's own days. */
  readonly days: readonly DayRange[] | null;
  readonly note: string;
}

export interface InviteActions {
  readonly send: (request: InviteRequest) => Promise<boolean>;
  readonly accept: (invite: HuntInviteDto) => Promise<boolean>;
  readonly decline: (invite: HuntInviteDto) => Promise<boolean>;
  readonly cancel: (invite: HuntInviteDto) => Promise<boolean>;
}

/** Sends and answers hunt invites; each resolves true when it worked (a failure shows a toast). */
export function useInviteActions(): InviteActions {
  const queryClient = useQueryClient();
  const run = useCallback(
    async (call: () => Promise<HuntInvitesResponse>, success: string | null, failure: string): Promise<boolean> => {
      const stillTheirs = samePageUser();
      try {
        const lists = await call();
        if (!stillTheirs()) return true;
        queryClient.setQueryData(HUNT_INVITES_KEY, lists);
        if (success) notifications.show({ color: 'green', message: success });
        return true;
      } catch (err) {
        notifications.show({ color: 'red', message: inviteErrorText(err, failure) });
        return false;
      }
    },
    [queryClient],
  );
  return useMemo(() => {
    const param = (invite: HuntInviteDto): { param: { inviteId: string } } => ({
      param: { inviteId: String(invite.id) },
    });
    return {
      send: ({ huntId, userIds, days, note }) =>
        run(
          () =>
            unwrap(
              api.me.invites.$post({
                json: {
                  hunt_id: huntId,
                  user_ids: [...userIds],
                  ...(days && { days: [...days] }),
                  ...(note.trim() && { note }),
                },
              }),
            ),
          userIds.length === 1 ? 'Invite sent' : `Invites sent to ${String(userIds.length)} friends`,
          'Could not send the invite. Try again.',
        ),
      accept: (invite) =>
        run(
          async () => {
            const lists = await unwrap(api.me.invites[':inviteId'].accept.$post(param(invite)));
            await Promise.all([refreshMarks(queryClient), refreshMe(queryClient)]);
            return lists;
          },
          'You’re going: the hunt is marked Going for those days',
          'Could not accept the invite. Try again.',
        ),
      decline: (invite) =>
        run(
          async () => {
            const lists = await unwrap(api.me.invites[':inviteId'].decline.$post(param(invite)));
            await refreshMe(queryClient);
            return lists;
          },
          null,
          'Could not decline the invite. Try again.',
        ),
      cancel: (invite) =>
        run(
          () => unwrap(api.me.invites[':inviteId'].$delete(param(invite))),
          null,
          'Could not withdraw the invite. Try again.',
        ),
    };
  }, [run, queryClient]);
}

/** The store's own plain sentences, shown as they are. */
const OWN_MESSAGES = new Set([
  'You can only invite your friends',
  'Pick a friend to invite',
  'Pick days within your own days on this hunt',
  'Pick days within the hunt’s own dates',
]);

/** Our own plain messages (offline, limits, rules); a fixed sentence otherwise. */
export function inviteErrorText(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.code === 'NOT_FOUND') return 'That invite or hunt is no longer there.';
  if (err instanceof ApiError && err.code === 'VALIDATION_FAILED' && OWN_MESSAGES.has(err.message)) return err.message;
  return friendErrorText(err, fallback);
}
