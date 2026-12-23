import { Avatar, Tooltip } from '@mantine/core';
import type { JSX } from 'react';
import { UserAvatar } from '../UserAvatar';

/** The faces of some people, overlapping, named as one picture ("Sam Carter, Dale Hughes"). */
export function Faces({
  people,
  size = 28,
  max = 5,
}: {
  readonly people: readonly { readonly id: string; readonly name: string; readonly image: string | null }[];
  readonly size?: number;
  readonly max?: number;
}): JSX.Element | null {
  if (people.length === 0) return null;
  const shown = people.slice(0, max);
  const rest = people.length - shown.length;
  const names = people.map((p) => p.name).join(', ');
  return (
    <Tooltip label={names} withinPortal>
      <Avatar.Group spacing="xs" role="img" aria-label={names}>
        {shown.map((p) => (
          <UserAvatar key={p.id} name={p.name} image={p.image} size={size} aria-hidden />
        ))}
        {rest > 0 && (
          <Avatar size={size} aria-hidden>
            +{rest}
          </Avatar>
        )}
      </Avatar.Group>
    </Tooltip>
  );
}
