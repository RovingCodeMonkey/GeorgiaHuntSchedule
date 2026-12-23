import { Button, Center, Stack, Text, Title } from '@mantine/core';
import { useNetwork } from '@mantine/hooks';
import type { ErrorComponentProps } from '@tanstack/react-router';
import type { JSX } from 'react';
import { OfflineUnavailableState } from '../components/OfflineUnavailableState';

/** Shown if rendering fails unexpectedly, instead of a blank page. */
export function ErrorScreen({ error, reset }: ErrorComponentProps): JSX.Element {
  console.error(error);
  const { online } = useNetwork();
  const reload = (): void => {
    reset();
    window.location.reload();
  };
  // Usually the page's own code, which isn't kept offline for every page (vite.precache.ts).
  if (!online) {
    return (
      <Center mih="100dvh" p="md">
        <OfflineUnavailableState onRetry={reload} />
      </Center>
    );
  }
  return (
    <Center mih="100dvh" p="md">
      <Stack align="center" gap="sm" maw={420} ta="center">
        <Title order={2} size="h3">
          Something went wrong
        </Title>
        <Text c="dimmed">The page hit an unexpected error. Reloading usually fixes it.</Text>
        <Button onClick={reload}>Reload</Button>
      </Stack>
    </Center>
  );
}
