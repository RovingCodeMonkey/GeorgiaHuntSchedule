import type { TripNowDto } from '@ga-hunts/api/rpc';
import { Button, Group, Stack, Text } from '@mantine/core';
import { IconTent } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useState, type JSX } from 'react';
import { refreshMe, useMe } from '../../auth/session';
import { useUiStore } from '../../state/ui';
import { showCopies } from '../../trips/copies';
import { isPastTime, stripLine } from '../../trips/core/checkIn';
import { waitingCheckInsFor, waitingLine, withWaiting } from '../../trips/core/waiting';
import { useNow } from '../../trips/useNow';
import { usePhoneUser, useTrip } from '../../trips/useTrips';
import { useWaitingCheckIns } from '../../trips/useWaiting';
import { AnchorLink } from '../AnchorLink';
import { ButtonLink } from '../ButtonLink';
import { QueryErrorAlert } from '../QueryErrorAlert';
import type * as CheckInModule from './CheckInSheet';
import { TripSheet } from './TripSheet';
import classes from './TripStrip.module.css';

const loadSheet = (): Promise<typeof CheckInModule> => import('./CheckInSheet');
const CheckInSheet = lazy(loadSheet);

/** The strip itself (`TripStripSlot` puts it on the pages): the trip that is on, where you are on it, and Check in. */
export default function TripStrip({ trip }: { readonly trip: TripNowDto }): JSX.Element | null {
  const now = useNow();
  const queryClient = useQueryClient();
  const kept = useUiStore((s) => s.tripsOnPhone);
  const [checkingIn, setCheckingIn] = useState(false);
  // The strip knows where this user is; the sheet offers places, so it needs the trip.
  const full = useTrip(trip.id, checkingIn);
  // Check-ins still on this phone: the strip never says they went.
  const me = useMe().data;
  const phone = usePhoneUser();
  const user = me?.user?.id ?? phone?.id ?? '';
  const waiting = waitingCheckInsFor(useWaitingCheckIns(), { id: trip.id, me: { user: { id: user } } });
  const last = waiting.filter((w) => w.refused === null).at(-1);
  const close = (): void => {
    setCheckingIn(false);
  };
  useEffect(() => {
    // Fetched now, so Check in opens at once later, where the signal may be worse.
    loadSheet().catch(() => undefined);
  }, []);
  // Their time has passed: the site is about to ask, and nothing else on these pages would say so.
  const unasked = trip.question === null && isPastTime(trip, now);
  useEffect(() => {
    if (unasked) void refreshMe(queryClient).catch(() => undefined);
  }, [unasked, now, queryClient]);
  return (
    <section className={classes.strip} aria-label="Your trip now">
      <Group gap="sm" wrap="nowrap" style={{ minWidth: 0, flex: 1 }}>
        <IconTent size={22} aria-hidden style={{ flexShrink: 0 }} />
        <Stack gap={0} style={{ minWidth: 0 }}>
          <AnchorLink
            to="/trips/$tripId"
            params={{ tripId: String(trip.id) }}
            c="inherit"
            size="sm"
            fw={600}
            truncate="end"
          >
            {trip.name}
          </AnchorLink>
          <Text size="xs" truncate="end">
            {last ? `Waiting for signal: ${waitingLine(last, now)}` : stripLine(trip, now)}
          </Text>
        </Stack>
      </Group>
      {trip.question && !last ? (
        <ButtonLink to="/trips/$tripId" params={{ tripId: String(trip.id) }} mih={44} style={{ flexShrink: 0 }}>
          Answer
        </ButtonLink>
      ) : (
        <Button
          mih={44}
          style={{ flexShrink: 0 }}
          loading={checkingIn && full.isPending}
          onClick={() => {
            // At once from the phone's copy, if there is one: the site's own answer takes its place.
            if (kept) void showCopies(queryClient, user).catch(() => null);
            setCheckingIn(true);
          }}
        >
          Check in
        </Button>
      )}
      {checkingIn && full.data && (
        <Suspense fallback={null}>
          <CheckInSheet trip={withWaiting(full.data, waiting)} onClose={close} />
        </Suspense>
      )}
      {checkingIn && !full.data && full.error && (
        <TripSheet title="Check in" onClose={close}>
          <QueryErrorAlert title="Could not load this trip" error={full.error} onRetry={() => void full.refetch()} />
        </TripSheet>
      )}
    </section>
  );
}
