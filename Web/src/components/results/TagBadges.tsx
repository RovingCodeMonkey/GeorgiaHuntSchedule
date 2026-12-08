import { Badge, Group } from '@mantine/core';
import type { JSX } from 'react';
import { SPECIALTY_CHIPS } from '../../search/specifics';
import { HuntTagIcon } from '../filters/HuntTagIcon';

/**
 * A hunt's specification tags as small badges. Specialty tags (Quota, Youth…) carry their icon and
 * colour, the same as the Specialty filter's chips; the others are plain.
 */
export function TagBadges({ tags }: { readonly tags: readonly string[] }): JSX.Element | null {
  if (tags.length === 0) return null;
  return (
    <Group gap={4}>
      {tags.map((tag) => {
        const chip = SPECIALTY_CHIPS.find((c) => c.tag === tag);
        return (
          <Badge
            key={tag}
            size="xs"
            variant={chip ? 'light' : 'outline'}
            color={chip?.color ?? 'gray'}
            leftSection={chip ? <HuntTagIcon tag={tag} size={12} /> : undefined}
          >
            {chip?.label ?? tag}
          </Badge>
        );
      })}
    </Group>
  );
}
