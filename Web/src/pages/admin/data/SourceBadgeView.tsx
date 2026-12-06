import { Badge, Stack, Text } from '@mantine/core';
import type { JSX } from 'react';
import type { DataSourceSummary } from '../../../admin/api';
import { BADGE_COLORS } from '../../../admin/data';

/** A source's state: the badge, and its detail underneath (no tooltip: phones can't hover). */
export function SourceBadgeView({ badge }: { readonly badge: DataSourceSummary['badge'] }): JSX.Element {
  return (
    <Stack gap={2} align="flex-start">
      <Badge variant="light" color={BADGE_COLORS[badge.kind]}>
        {badge.label}
      </Badge>
      {badge.detail && (
        <Text size="xs" c="dimmed">
          {badge.detail}
        </Text>
      )}
    </Stack>
  );
}
