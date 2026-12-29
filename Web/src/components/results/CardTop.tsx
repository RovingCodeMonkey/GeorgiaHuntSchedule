import { Badge, Group, Text } from '@mantine/core';
import type { JSX, ReactNode } from 'react';
import type { HuntDto } from '../../api/client';
import { areaPageLink } from '../../app/addresses';
import { typeBadgeProps } from '../../map/typeBadge';
import { AnchorLink } from '../AnchorLink';

/**
 * The top of a result card: the place's name (a link to its page, where it has one) with its badges. `children` go
 * before the location type's badge. Beside a short name they stand at the right; under a name too long to share its
 * line with them, on a line of their own, so none is cut short.
 */
export function CardTop({
  name,
  landId,
  season,
  type,
  children,
}: {
  readonly name: string;
  readonly landId: number | null;
  readonly season: number;
  readonly type: HuntDto['location_type'];
  readonly children?: ReactNode;
}): JSX.Element {
  return (
    <Group justify="space-between" align="flex-start" gap="xs" style={{ rowGap: 4 }}>
      {landId !== null ? (
        <AnchorLink {...areaPageLink(landId, name)} search={{ season }} fw={600} size="sm" lh={1.3}>
          {name}
        </AnchorLink>
      ) : (
        <Text fw={600} size="sm" lh={1.3}>
          {name}
        </Text>
      )}
      <Group gap={4}>
        {children}
        <Badge size="sm" {...typeBadgeProps(type)}>
          {type}
        </Badge>
      </Group>
    </Group>
  );
}
