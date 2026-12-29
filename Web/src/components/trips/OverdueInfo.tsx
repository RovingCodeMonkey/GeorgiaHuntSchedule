import { phoneWords, tripMoment } from '@ga-hunts/api/trip-events';
import { MAX_TAG, MAX_VEHICLE } from '@ga-hunts/api/trips';
import { Button, CloseButton, Group, SimpleGrid, Stack, Switch, Text, TextInput } from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type JSX } from 'react';
import { api, unwrap } from '../../api/client';
import { FRIEND_PROFILE_KEY } from '../../friends/useFriends';
import { usualHomeBy } from '../../trips/core/checkIn';
import { followerNames } from '../../trips/core/follow';
import { fromMomentField, toMomentField } from '../../trips/core/late';
import { listNames, type TripDto } from '../../trips/core/plan';
import { useTouch } from '../../trips/useTouch';
import { useTripChange } from '../../trips/useTrips';
import { Section } from '../Section';
import { TripSheet } from './TripSheet';

/** " Mom, who follows you from home, sees it until you’re home."; '' with no follower. */
function followersSee(trip: TripDto, what: 'it' | 'them'): string {
  const names = followerNames(trip);
  if (names.length === 0) return '';
  const [follow, see] = names.length === 1 ? ['follows', 'sees'] : ['follow', 'see'];
  return ` ${listNames(names)}, who ${follow} you from home, ${see} ${what} until you’re home.`;
}

/** "If you’re overdue" on the People tab: when this user should be home, and what the others get if they aren't. */
export function OverdueInfo({
  trip,
  onChange,
}: {
  readonly trip: TripDto;
  readonly onChange: () => void;
}): JSX.Element {
  const { touch } = useTouch();
  const { phone, vehicle, tag } = trip.contact;
  const looks = [vehicle, tag ? `tag ${tag}` : ''].filter(Boolean).join(', ');
  const rows = [
    {
      label: 'Home by',
      value: trip.home_by ? tripMoment(trip.home_by, new Date()) : 'Not set: we won’t ask if you got home',
    },
    { label: 'Your phone', value: phone ? phoneWords(phone) : 'Not set' },
    { label: 'Vehicle', value: looks || 'Not set' },
    {
      label: 'Ask nearby groups',
      value: trip.allow_nearby_asks
        ? 'On: hunters nearby who agreed to it can be asked if they saw you, once you’re 3 hours overdue'
        : 'Off: nobody outside the trip is asked about you',
    },
  ];
  return (
    <Section
      title="If you’re overdue"
      description={`Everyone on the trip sees this if you’re 3 hours overdue.${followersSee(trip, 'it')}`}
    >
      <Stack gap="xs" component="dl" m={0}>
        {rows.map((row) => (
          <div key={row.label}>
            <Text component="dt" size="xs" c="dimmed">
              {row.label}
            </Text>
            <Text component="dd" m={0} size="sm" style={{ overflowWrap: 'anywhere' }}>
              {row.value}
            </Text>
          </div>
        ))}
      </Stack>
      <Group>
        <Button
          variant="default"
          style={touch}
          aria-label="Change what the others see if you’re overdue"
          onClick={onChange}
        >
          Change
        </Button>
      </Group>
    </Section>
  );
}

/** Home by (8 PM on their last day until they say otherwise), phone, vehicle and tag; the last three as on the trip before. */
export function OverdueInfoSheet({
  trip,
  onClose,
}: {
  readonly trip: TripDto;
  readonly onClose: () => void;
}): JSX.Element {
  const change = useTripChange(trip.id);
  const queryClient = useQueryClient();
  const { touch } = useTouch();
  /** The time can't change while the site asks about one, but how to be reached can: that is when the others need it. */
  const asking = trip.question !== null;
  const [homeBy, setHomeBy] = useState(() => {
    if (trip.home_by) return toMomentField(new Date(trip.home_by));
    if (asking) return '';
    const usual = usualHomeBy(trip);
    return usual > new Date() ? toMomentField(usual) : '';
  });
  const [phone, setPhone] = useState(() => phoneWords(trip.contact.phone));
  const [vehicle, setVehicle] = useState(trip.contact.vehicle);
  const [tag, setTag] = useState(trip.contact.tag);
  const [allowNearbyAsks, setAllowNearbyAsks] = useState(trip.allow_nearby_asks);
  const [saving, setSaving] = useState(false);
  const at = fromMomentField(homeBy);

  const save = async (): Promise<void> => {
    setSaving(true);
    const home_by = at?.toISOString() ?? null;
    const done = await change(
      () =>
        unwrap(
          api.trips[':tripId'].me.$put({
            param: { tripId: String(trip.id) },
            json: {
              status: 'going',
              ...(asking || home_by === (trip.home_by && new Date(trip.home_by).toISOString()) ? {} : { home_by }),
              phone: phone.trim(),
              vehicle: vehicle.trim(),
              tag: tag.trim(),
              // Only when switched here: this trip can have been loaded before it was changed on Account.
              ...(allowNearbyAsks === trip.allow_nearby_asks ? {} : { allow_nearby_asks: allowNearbyAsks }),
            },
          }),
        ),
      { me: true },
    );
    // Account has the same switch: it asks the site again, also when only the answer to this was lost.
    queryClient.removeQueries({ queryKey: FRIEND_PROFILE_KEY });
    setSaving(false);
    if (done !== undefined) onClose();
  };

  return (
    <TripSheet
      title="If you’re overdue"
      onClose={onClose}
      footer={
        <>
          <Button variant="default" style={touch} onClick={onClose}>
            Cancel
          </Button>
          <Button style={touch} loading={saving} onClick={() => void save()}>
            Save
          </Button>
        </>
      }
    >
      <Stack gap="md">
        <TextInput
          type="datetime-local"
          label="Home by"
          disabled={asking}
          description={
            asking
              ? 'Say whether you’re back first. Then you can change this.'
              : at
                ? 'Georgia (Eastern) time. We ask you then, and tell the others 3 hours later.'
                : 'No time: we won’t ask if you got home.'
          }
          value={homeBy}
          onChange={(e) => {
            setHomeBy(e.currentTarget.value);
          }}
          rightSection={
            homeBy && !asking ? (
              <CloseButton
                aria-label="Clear the time"
                onClick={() => {
                  setHomeBy('');
                }}
              />
            ) : null
          }
        />
        <TextInput
          type="tel"
          label="Your phone"
          autoComplete="tel-national"
          placeholder="(404) 555-0142"
          maxLength={30}
          value={phone}
          onChange={(e) => {
            setPhone(e.currentTarget.value);
          }}
        />
        <SimpleGrid cols={2} spacing="sm">
          <TextInput
            label="Vehicle"
            placeholder="White Ford F-150"
            maxLength={MAX_VEHICLE}
            value={vehicle}
            onChange={(e) => {
              setVehicle(e.currentTarget.value);
            }}
          />
          <TextInput
            label="Tag"
            placeholder="ABC 1234"
            maxLength={MAX_TAG}
            value={tag}
            onChange={(e) => {
              setTag(e.currentTarget.value);
            }}
          />
        </SimpleGrid>
        <Switch
          label="Let others ask nearby groups if I’m overdue"
          description="Off by default. Once you’re 3 hours overdue, your group or someone following from home can ask hunters nearby who agreed to it; after a day the site asks by itself. It needs at least 2 people going and a check-in with the place saved from your own phone. Only shares your first name, general area, and short vehicle description (never last name, phone, full tag, trip name, or coordinates)."
          checked={allowNearbyAsks}
          onChange={(e) => {
            setAllowNearbyAsks(e.currentTarget.checked);
          }}
        />
        <Text size="sm" c="dimmed">
          Everyone on the trip sees your phone, vehicle and tag if you’re 3 hours overdue, and not before that.
          {followersSee(trip, 'them')} We fill them in on your next trip.
        </Text>
      </Stack>
    </TripSheet>
  );
}
