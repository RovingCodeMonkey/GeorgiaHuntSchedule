import type { FriendDto } from '@ga-hunts/api/rpc';
import { useMemo } from 'react';
import { useMe } from '../../auth/session';
import { friendHuntsOf, type FriendHunt, type FriendsShown } from '../../calendar/highlights';
import { useFriendMarks, useFriends } from '../../friends/useFriends';
import type { HuntMarkDto } from '../../marks/marks';
import { useMyMarks } from '../../marks/useMarks';
import { useCalendarFriends } from '../../state/calendarFriends';

/** The user's plans and their friends' for the calendar; all empty while signed out. */
export interface CalendarPlans {
  readonly signedIn: boolean;
  /** Still checking who is signed in: personal controls wait rather than flash. */
  readonly checking: boolean;
  /** The user's Going and Interested marks in the hunt year. */
  readonly marks: readonly HuntMarkDto[];
  /** The shown friends' marks in the hunt year. */
  readonly friendHunts: readonly FriendHunt[];
  /** Every friend (the Friends control's choices), by name. */
  readonly friends: readonly FriendDto[];
  /** Whose hunts show; a friend no longer among the user's friends falls back to all. */
  readonly shown: FriendsShown;
  readonly setShown: (shown: FriendsShown) => void;
}

const NONE: readonly never[] = [];

export function useCalendarPlans(season: number | null): CalendarPlans {
  const me = useMe();
  const signedIn = Boolean(me.data?.user);
  const { marks: all } = useMyMarks();
  const friendsQuery = useFriends();
  const friendMarks = useFriendMarks(season);
  const stored = useCalendarFriends((s) => s.shown);
  const setShown = useCalendarFriends((s) => s.set);
  const friends = useMemo(
    () => [...(friendsQuery.data?.friends ?? [])].map((f) => f.user).sort((a, b) => a.name.localeCompare(b.name)),
    [friendsQuery.data],
  );
  const shown: FriendsShown =
    stored === 'all' || stored === 'off' || friends.some((f) => f.id === stored) ? stored : 'all';
  const marks = useMemo(
    () =>
      signedIn && season !== null ? all.filter((m) => m.season_start_year === season && m.status !== 'ignored') : NONE,
    [all, season, signedIn],
  );
  const friendHunts = useMemo(
    () => (signedIn && season !== null ? friendHuntsOf(friendMarks.data, shown) : NONE),
    [friendMarks.data, shown, season, signedIn],
  );
  return { signedIn, checking: me.isLoading, marks, friendHunts, friends: signedIn ? friends : NONE, shown, setShown };
}
