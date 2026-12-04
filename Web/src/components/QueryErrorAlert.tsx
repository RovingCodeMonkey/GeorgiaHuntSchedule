import { Alert, Button, Text } from '@mantine/core';
import { useNetwork } from '@mantine/hooks';
import { IconAlertTriangle } from '@tabler/icons-react';
import type { JSX } from 'react';
import { ApiError } from '../api/client';

/**
 * A failed request: what went wrong, the request id to quote when reporting it, a note when the
 * device is offline, and "Try again" when the caller can retry. Every public page uses it.
 */
export function QueryErrorAlert({
  title,
  error,
  onRetry,
}: {
  readonly title: string;
  readonly error: Error;
  readonly onRetry?: (() => void) | undefined;
}): JSX.Element {
  const network = useNetwork();
  const requestId = error instanceof ApiError ? error.requestId : null;
  return (
    <Alert color="red" icon={<IconAlertTriangle size={18} />} title={title}>
      {network.online ? error.message : "You're offline. Check your connection, then try again."}
      {requestId && (
        <Text size="xs" c="dimmed" mt={4}>
          Reference: {requestId}
        </Text>
      )}
      {onRetry && (
        <Button size="compact-sm" variant="light" color="red" mt="xs" onClick={onRetry}>
          Try again
        </Button>
      )}
    </Alert>
  );
}
