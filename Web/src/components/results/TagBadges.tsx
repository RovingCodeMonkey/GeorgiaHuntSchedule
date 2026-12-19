import { Badge, Group } from '@mantine/core';
import { IconTarget } from '@tabler/icons-react';
import type { JSX } from 'react';
import { ARCHERY_ONLY_BADGE, ARCHERY_ONLY_TAG, SPECIALTY_CHIPS } from '../../search/specifics';
import { HuntTagIcon } from '../filters/HuntTagIcon';

/**
 * A hunt's specification tags as small badges. Specialty tags (Quota, Youth…) carry their icon and
 * colour, the same as the Specialty filter's chips; "Archery Only Area" is violet with a target; the
 * others are plain.
 */
export function TagBadges({ tags }: { readonly tags: readonly string[] }): JSX.Element | null {
  if (tags.length === 0) return null;
  return (
    <Group gap={4}>
      {tags.map((tag) => {
        if (tag === ARCHERY_ONLY_TAG) return <ArcheryOnlyBadge key={tag} />;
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

/** The archery-only tag's badge (`size` xs on cards and rows, sm on the area page). */
export function ArcheryOnlyBadge({ size = 'xs' }: { readonly size?: 'xs' | 'sm' }): JSX.Element {
  return (
    <Badge
      size={size}
      variant="light"
      color={ARCHERY_ONLY_BADGE.color}
      leftSection={<IconTarget size={size === 'xs' ? 12 : 14} aria-hidden />}
    >
      {ARCHERY_ONLY_BADGE.label}
    </Badge>
  );
}
