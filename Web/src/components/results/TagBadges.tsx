import { Badge, Group } from '@mantine/core';
import { IconTarget } from '@tabler/icons-react';
import type { JSX } from 'react';
import {
  ARCHERY_ONLY_BADGE,
  ARCHERY_ONLY_TAG,
  BAG_RULE_BADGE,
  bagRulesFirst,
  isBagRuleTag,
  SPECIALTY_CHIPS,
} from '../../search/specifics';
import { BagRuleIcon, HuntTagIcon } from '../filters/HuntTagIcon';

/**
 * A hunt's specification tags as small badges. The deer bag rules (Buck Only, Antlerless Only, Antler
 * Restricted, Bonus) come first, filled deep red with their icons, text as the booklet's tag. Specialty
 * tags (Quota, Youth…) carry their icon and colour, the same as the Specialty filter's chips; "Archery
 * Only Area" is violet with a target; the others are plain. `whole` keeps a table's column wide enough for each of them.
 */
export function TagBadges({
  tags,
  whole = false,
}: {
  readonly tags: readonly string[];
  readonly whole?: boolean;
}): JSX.Element | null {
  if (tags.length === 0) return null;
  const width = whole ? { miw: 'max-content' } : {};
  return (
    <Group gap={4}>
      {bagRulesFirst(tags).map((tag) => {
        if (tag === ARCHERY_ONLY_TAG) return <ArcheryOnlyBadge key={tag} />;
        if (isBagRuleTag(tag)) {
          return (
            <Badge
              key={tag}
              {...width}
              size="xs"
              variant={BAG_RULE_BADGE.variant}
              color={BAG_RULE_BADGE.color}
              leftSection={<BagRuleIcon tag={tag} size={12} />}
            >
              {tag}
            </Badge>
          );
        }
        const chip = SPECIALTY_CHIPS.find((c) => c.tag === tag);
        return (
          <Badge
            key={tag}
            {...width}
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
