import { Avatar, Group, Popover, Stack, Text, UnstyledButton } from '@mantine/core';
import type { JSX } from 'react';
import { friendDaysLabel, friendsOnHuntLabel, type FriendOnHunt } from '../../friends/friendMarks';
import { useFriendsOnHunts } from '../../friends/useFriends';
import { UserAvatar } from '../UserAvatar';

/** Avatars shown per group before "+N". */
const SHOWN = 3;

interface HuntRef {
  readonly id: number;
  readonly season_start_year: number;
}

/**
 * Friends going and interested on one hunt: two small avatar groups, each with its word (colour
 * is never the only signal). Tapping opens the names and the days each friend marked. Renders
 * nothing when no friend marked the hunt, or signed out.
 */
export function FriendBubbles({
  hunt,
  hunts,
}: {
  readonly hunt?: HuntRef;
  /** Several hunts as one (a cluster card's): each friend once. */
  readonly hunts?: readonly HuntRef[];
}): JSX.Element | null {
  const on = useFriendsOnHunts(hunts ?? (hunt ? [hunt] : []));
  if (!on) return null;
  const label = friendsOnHuntLabel(on);
  return (
    <Popover position="bottom" shadow="md" withinPortal withArrow>
      <Popover.Target>
        <UnstyledButton aria-label={label} title={label} style={{ flexShrink: 0 }}>
          <Group gap={8} wrap="nowrap">
            <Bubbles list={on.going} word="going" />
            <Bubbles list={on.interested} word="interested" />
          </Group>
        </UnstyledButton>
      </Popover.Target>
      <Popover.Dropdown maw={280}>
        <Stack gap="xs">
          <Names list={on.going} title="Going" />
          <Names list={on.interested} title="Interested" />
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}

function Bubbles({
  list,
  word,
}: {
  readonly list: readonly FriendOnHunt[];
  readonly word: string;
}): JSX.Element | null {
  if (list.length === 0) return null;
  const extra = list.length - SHOWN;
  return (
    <Group gap={4} wrap="nowrap" aria-hidden>
      <Avatar.Group spacing={6}>
        {list.slice(0, SHOWN).map((e) => (
          <UserAvatar key={e.friend.id} name={e.friend.name} image={e.friend.image} size={22} />
        ))}
        {extra > 0 && (
          <Avatar size={22} radius="xl">
            <Text fz={10} fw={600}>
              +{extra}
            </Text>
          </Avatar>
        )}
      </Avatar.Group>
      <Text size="xs" c="dimmed">
        {word}
      </Text>
    </Group>
  );
}

function Names({
  list,
  title,
}: {
  readonly list: readonly FriendOnHunt[];
  readonly title: string;
}): JSX.Element | null {
  if (list.length === 0) return null;
  return (
    <Stack gap={4}>
      <Text size="xs" fw={700} c="dimmed" tt="uppercase">
        {title}
      </Text>
      {list.map((e) => (
        <Group key={e.friend.id} gap="xs" wrap="nowrap">
          <UserAvatar name={e.friend.name} image={e.friend.image} size={24} />
          <Text size="sm">{friendDaysLabel(e)}</Text>
        </Group>
      ))}
    </Stack>
  );
}
