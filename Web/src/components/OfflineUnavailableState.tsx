import { Button } from '@mantine/core';
import { useNetwork } from '@mantine/hooks';
import { IconWifiOff } from '@tabler/icons-react';
import type { JSX } from 'react';
import { EmptyState } from './EmptyState';

export interface OfflineUnavailableStateProps {
  readonly title?: string;
  readonly onRetry?: () => void;
}

/** Empty state shown when an uncached view is opened offline and its query pauses without data. */
export function OfflineUnavailableState({
  title = 'Not saved offline',
  onRetry,
}: OfflineUnavailableStateProps): JSX.Element {
  const { online } = useNetwork();
  return (
    <EmptyState
      icon={<IconWifiOff size={32} opacity={0.5} aria-hidden />}
      title={title}
      action={
        onRetry && (
          <Button variant="light" onClick={onRetry} disabled={!online}>
            Retry
          </Button>
        )
      }
    >
      You&apos;re offline and this view wasn&apos;t saved yet.
    </EmptyState>
  );
}
