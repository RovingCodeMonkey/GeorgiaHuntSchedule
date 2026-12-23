import { Button, Group, Stack, Text } from '@mantine/core';
import { IconDirections } from '@tabler/icons-react';
import { useState, type JSX } from 'react';
import { api, unwrap } from '../../api/client';
import { directionsUrl } from '../../area/seasons';
import {
  canChangePin,
  everyDayLabel,
  forEveryone,
  iAmOn,
  isStay,
  namesOf,
  pinName,
  pinWhat,
  stayDates,
  stayNights,
  type TripDto,
  type TripPlanDto,
  whoChanges,
} from '../../trips/core/plan';
import { daysSummary } from '../../marks/days';
import { useTripChange } from '../../trips/useTrips';
import { Faces } from './Faces';
import { useTouch } from '../../trips/useTouch';
import { TripSheet } from './TripSheet';

/**
 * A pin, tapped: its days, who is on it, the note, Directions (the area page's), Change, and "Stay elsewhere" or
 * "Not going" for a plan for everyone (and back again).
 */
export function PinCard({
  trip,
  me,
  plan,
  onChange,
  onClose,
}: {
  readonly trip: TripDto;
  readonly me: string;
  readonly plan: TripPlanDto;
  readonly onChange: () => void;
  readonly onClose: () => void;
}): JSX.Element {
  const change = useTripChange(trip.id);
  const { touch } = useTouch();
  const [saving, setSaving] = useState(false);
  const stay = isStay(plan);
  const on = iAmOn(plan, me);
  const people = trip.people.filter((p) => plan.people.includes(p.user.id)).map((p) => p.user);
  const when = stay
    ? `${stayDates(trip, plan)} · ${stayNights(trip, plan)}${forEveryone(plan) ? ' · everyone’s' : ''}`
    : plan.days
      ? daysSummary(plan.days)
      : everyDayLabel(trip, plan);

  const setOn = async (next: boolean): Promise<void> => {
    setSaving(true);
    await change(() =>
      unwrap(
        api.trips[':tripId'].items[':itemId'].me.$put({
          param: { tripId: String(trip.id), itemId: String(plan.id) },
          json: { on: next },
        }),
      ),
    );
    setSaving(false);
  };

  return (
    <TripSheet
      title={pinName(plan)}
      onClose={onClose}
      size="sm"
      footer={
        <>
          {plan.spot && (
            <Button
              component="a"
              href={directionsUrl(plan.spot)}
              target="_blank"
              rel="noopener noreferrer"
              variant="default"
              style={touch}
              leftSection={<IconDirections size={16} />}
            >
              Directions
            </Button>
          )}
          {canChangePin(plan, trip, me) && (
            <Button style={touch} onClick={onChange}>
              Change
            </Button>
          )}
        </>
      }
    >
      <Stack gap="sm">
        <Stack gap={2}>
          <Text size="sm">{pinWhat(plan)}</Text>
          <Text size="sm" c="dimmed">
            {when}
          </Text>
          {plan.public_land ? (
            <Text size="sm" c="dimmed">
              In {plan.public_land.name}
              {plan.county ? `, ${plan.county} County` : ''}
            </Text>
          ) : plan.county ? (
            <Text size="sm" c="dimmed">
              {plan.county} County
            </Text>
          ) : plan.spot ? (
            <Text size="sm" c="dimmed">
              {plan.spot.lat.toFixed(5)}, {plan.spot.lon.toFixed(5)}
            </Text>
          ) : null}
        </Stack>
        {plan.note && <Text size="sm">{plan.note}</Text>}
        {people.length > 0 && (
          <Group gap="xs">
            <Faces people={people} size={26} />
            <Text size="sm">{namesOf(plan.people, trip.people, me)}</Text>
          </Group>
        )}
        {forEveryone(plan) && trip.me.status === 'going' && (
          <Group>
            <Button variant="light" size="compact-sm" style={touch} loading={saving} onClick={() => void setOn(!on)}>
              {on ? (stay ? 'Stay elsewhere' : 'Not going') : stay ? 'I’m staying here' : 'I’m going'}
            </Button>
          </Group>
        )}
        <Text size="xs" c="dimmed">
          {whoChanges(plan, trip, me)}
        </Text>
      </Stack>
    </TripSheet>
  );
}
