import { Center, Stack, Text } from '@mantine/core';
import type { JSX, ReactNode } from 'react';

/** Nothing to show: an optional icon, what's missing, why or what to try, and actions. */
export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  readonly icon?: ReactNode;
  readonly title: string;
  readonly children?: ReactNode;
  readonly action?: ReactNode;
}): JSX.Element {
  return (
    <Center py="xl">
      <Stack align="center" gap="xs" maw={380} ta="center">
        {icon}
        <Text fw={600}>{title}</Text>
        {children !== undefined && (
          <Text size="sm" c="dimmed">
            {children}
          </Text>
        )}
        {action}
      </Stack>
    </Center>
  );
}
