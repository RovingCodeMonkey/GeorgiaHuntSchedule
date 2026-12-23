import { Select } from '@mantine/core';
import type { FriendDto } from '@ga-hunts/api/rpc';
import type { JSX } from 'react';
import type { FriendsShown } from '../../calendar/highlights';

/**
 * Whose hunts the calendar shows: all friends, one friend, or none. Kept in memory only, never in
 * the URL (who the user's friends are is personal). Nothing while the user has no friends.
 */
export function FriendsFilter({
  friends,
  shown,
  onChange,
}: {
  readonly friends: readonly FriendDto[];
  readonly shown: FriendsShown;
  readonly onChange: (shown: FriendsShown) => void;
}): JSX.Element | null {
  if (friends.length === 0) return null;
  return (
    <Select
      size="sm"
      w={170}
      aria-label="Friends"
      allowDeselect={false}
      value={shown}
      onChange={(value) => {
        if (value !== null) onChange(value);
      }}
      data={[
        { value: 'all', label: '👥 All friends' },
        { value: 'off', label: '👥 Off' },
        ...friends.map((f) => ({ value: f.id, label: `👥 ${f.name}` })),
      ]}
      comboboxProps={{ withinPortal: true }}
    />
  );
}
