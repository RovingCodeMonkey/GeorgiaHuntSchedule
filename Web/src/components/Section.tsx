import { Paper, Stack, Text, Title } from '@mantine/core';
import { useId, type JSX, type ReactNode } from 'react';

/** A bordered page section with a heading that names it (account page, Friends page). */
export function Section({
  title,
  description,
  children,
  danger = false,
}: {
  readonly title: string;
  readonly description?: ReactNode;
  readonly children: ReactNode;
  readonly danger?: boolean;
}): JSX.Element {
  const titleId = useId();
  return (
    <Paper
      component="section"
      aria-labelledby={titleId}
      withBorder
      radius="md"
      p={{ base: 'md', sm: 'lg' }}
      style={danger ? { borderColor: 'var(--mantine-color-red-6)' } : undefined}
    >
      <Stack gap="sm">
        <Stack gap={2}>
          <Title id={titleId} order={2} size="h4" c={danger ? 'red' : undefined}>
            {title}
          </Title>
          {description && (
            <Text size="sm" c="dimmed">
              {description}
            </Text>
          )}
        </Stack>
        {children}
      </Stack>
    </Paper>
  );
}
