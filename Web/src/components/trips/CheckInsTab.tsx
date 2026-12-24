import { Center, Loader } from '@mantine/core';
import type { JSX } from 'react';
import { followerNames } from '../../trips/core/follow';
import { listNames, type TripDto } from '../../trips/core/plan';
import { useTripLog } from '../../trips/useTrips';
import { QueryErrorAlert } from '../QueryErrorAlert';
import { Section } from '../Section';
import { CheckInLines } from './CheckInLines';

/** The trip's log by day, newest at the bottom: who left, arrived, got home or is overdue, as each line was said. */
export function CheckInsTab({ trip }: { readonly trip: TripDto }): JSX.Element {
  const log = useTripLog(trip);
  const followers = followerNames(trip);
  return (
    <Section
      title="Check-ins"
      description={
        followers.length === 0
          ? 'Only people on the trip see these.'
          : `Only people on the trip see these. ${listNames(followers)} ${followers.length === 1 ? 'sees' : 'see'} yours, without your notes.`
      }
    >
      {log.isPending ? (
        <Center p="md">
          <Loader role="status" aria-label="Loading the check-ins" />
        </Center>
      ) : log.error && !log.data ? (
        <QueryErrorAlert title="Could not load the check-ins" error={log.error} onRetry={() => void log.refetch()} />
      ) : (
        <CheckInLines lines={log.data} none="Nobody has checked in yet." />
      )}
    </Section>
  );
}
