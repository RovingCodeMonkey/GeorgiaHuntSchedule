import { Button, Center, Stack, Text, Title } from '@mantine/core';
import type { ErrorComponentProps } from '@tanstack/react-router';
import type { JSX } from 'react';

/** Shown if rendering fails unexpectedly, instead of a blank page. */
export function ErrorScreen({ error, reset }: ErrorComponentProps): JSX.Element {
  console.error(error);
  return (
    <Center mih="100dvh" p="md">
      <Stack align="center" gap="sm" maw={420} ta="center">
        <Title order={2} size="h3">
          Something went wrong
        </Title>
        <Text c="dimmed">The page hit an unexpected error. Reloading usually fixes it.</Text>
        <Button
          onClick={() => {
            reset();
            window.location.reload();
          }}
        >
          Reload
        </Button>
      </Stack>
    </Center>
  );
}
