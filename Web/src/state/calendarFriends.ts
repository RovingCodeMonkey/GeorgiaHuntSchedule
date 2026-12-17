import { create } from 'zustand';
import type { FriendsShown } from '../calendar/highlights';

/**
 * Whose trips the calendar shows: every friend's, none, or one friend's. Personal (who the user's
 * friends are), so it lives in memory only: never in the URL, never in storage. A reload or a new
 * tab starts with every friend.
 */
interface CalendarFriendsState {
  readonly shown: FriendsShown;
  readonly set: (shown: FriendsShown) => void;
}

export const useCalendarFriends = create<CalendarFriendsState>()((set) => ({
  shown: 'all',
  set: (shown) => {
    set({ shown });
  },
}));

/** Back to every friend (sign-out: the next user starts clean). */
export function resetCalendarFriends(): void {
  useCalendarFriends.getState().set('all');
}
