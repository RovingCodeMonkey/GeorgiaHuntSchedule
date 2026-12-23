import { Badge } from '@mantine/core';
import { IconTrophy } from '@tabler/icons-react';
import type { JSX } from 'react';
import { badgeLabel, spokenLabel } from '../../antlers/antlers';
import type { HuntDto } from '../../api/client';

/** The best buck at a Deer hunt's land, on its card: a trophy and whole inches ("~" for an estimate). */
export function AntlerBadge({ antlers }: { readonly antlers: HuntDto['antlers'] }): JSX.Element | null {
  if (!antlers) return null;
  return (
    <Badge
      size="sm"
      variant="outline"
      color="gray"
      c="var(--mantine-color-text)"
      leftSection={<IconTrophy size={12} aria-hidden />}
      role="img"
      aria-label={spokenLabel(antlers)}
      title={spokenLabel(antlers)}
    >
      {badgeLabel(antlers)}
    </Badge>
  );
}
