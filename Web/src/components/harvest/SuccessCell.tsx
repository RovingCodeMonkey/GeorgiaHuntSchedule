import '@mantine/core/styles/Progress.layer.css';
import { Progress, Stack, Text } from '@mantine/core';
import type { JSX } from 'react';
import { percentLabel } from '../../harvest/labels';

/** Success as reported ("18%", or "—" when nobody checked in) with a small bar under it. */
export function SuccessCell({
  rate,
  align = 'right',
}: {
  readonly rate: number | null;
  readonly align?: 'left' | 'right';
}): JSX.Element {
  const label = percentLabel(rate);
  return (
    <Stack gap={2} align={align === 'right' ? 'flex-end' : 'flex-start'}>
      <Text size="sm" fw={label ? 600 : undefined} c={label ? undefined : 'dimmed'}>
        {label ?? '—'}
      </Text>
      {rate !== null && <Progress value={Math.min(100, rate * 100)} size={4} w={56} aria-hidden radius="xl" />}
    </Stack>
  );
}
