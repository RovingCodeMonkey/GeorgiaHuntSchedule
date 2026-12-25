import { CHECK_IN_UNDO_MS, tripClock } from '@ga-hunts/api/trip-events';
import { Button, Paper, Stack, Text, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useId, useState, type JSX } from 'react';
import { api, unwrap } from '../../api/client';
import { followersTold } from '../../trips/core/follow';
import type { TripDto } from '../../trips/core/plan';
import { useTouch } from '../../trips/useTouch';
import { useTripChange } from '../../trips/useTrips';

/** "We told everyone you’re home. Not home?": this user's phone checked them in by itself. */
export function PhoneSaidHome({
  trip,
  said,
  now,
  noSignal,
}: {
  readonly trip: TripDto;
  readonly said: NonNullable<TripDto['phone_said_home']>;
  readonly now: Date;
  readonly noSignal: boolean;
}): JSX.Element {
  const change = useTripChange(trip.id);
  const { touch } = useTouch();
  const [busy, setBusy] = useState(false);
  const title = useId();
  const alone =
    followersTold(trip).length === 0 && trip.people.every((p) => p.status !== 'going' || p.user.id === trip.me.user.id);
  // The others hear it once it can't be stopped any more.
  const tells = now.getTime() - Date.parse(said.at) > CHECK_IN_UNDO_MS;

  const notHome = async (): Promise<void> => {
    setBusy(true);
    const param = { tripId: String(trip.id), eventId: String(said.check_in_id) };
    const undone = await change(() => unwrap(api.trips[':tripId']['check-ins'][':eventId'].$delete({ param })), {
      me: true,
    });
    if (undone) {
      notifications.show({ color: 'green', message: 'The trip doesn’t show you as home any more.' });
    }
    setBusy(false);
  };

  return (
    <Paper component="section" aria-labelledby={title} radius="md" p="md" bg="var(--mantine-primary-color-light)">
      <Stack gap="sm" align="flex-start">
        <Stack gap={4}>
          <Title id={title} order={2} size="h4">
            {alone || !tells ? 'We marked you home safe. Not home?' : 'We told everyone you’re home. Not home?'}
          </Title>
          <Text size="sm">
            Your phone got home at {tripClock(said.at, now)}. If you didn’t, say so
            {alone ? '' : ', and we tell the others'}.
          </Text>
        </Stack>
        <Button variant="default" style={touch} loading={busy} disabled={noSignal} onClick={() => void notHome()}>
          I’m not home{noSignal ? ' (needs signal)' : ''}
        </Button>
      </Stack>
    </Paper>
  );
}
