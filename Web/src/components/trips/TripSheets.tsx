import '@mantine/dates/styles.layer.css';
import { MAX_TRIP_NAME } from '@ga-hunts/api/trips';
import { Button, Group, Loader, Modal, Stack, Text, TextInput } from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import { useNavigate } from '@tanstack/react-router';
import { useMemo, useState, type JSX } from 'react';
import { api, unwrap } from '../../api/client';
import { useFreeDays } from '../../marks/useFreeDays';
import { useMyMarks } from '../../marks/useMarks';
import { todayIso } from '../../search/when';
import {
  bookedByGoing,
  datesFrom,
  datesProblem,
  freeSets,
  goingHunts,
  NO_PICKS,
  pickedRanges,
  type TripPicks,
} from '../../trips/newTrip';
import type { TripDto } from '../../trips/plan';
import { useTripChange } from '../../trips/useTrips';
import { TripPicker } from './TripPicker';
import { useTouch } from '../../trips/useTouch';
import { TripSheet } from './TripSheet';

/** Change the trip's name or dates (editors). */
export function TripInfoSheet({
  trip,
  onClose,
}: {
  readonly trip: TripDto;
  readonly onClose: () => void;
}): JSX.Element {
  const [name, setName] = useState(trip.name);
  const [dates, setDates] = useState<{ from: string; to: string }>({ from: trip.from, to: trip.to });
  const [saving, setSaving] = useState(false);
  const change = useTripChange(trip.id);
  const { touch } = useTouch();
  const problem = datesProblem(dates);
  const save = async (): Promise<void> => {
    setSaving(true);
    const done = await change(() =>
      unwrap(
        api.trips[':tripId'].$patch({
          param: { tripId: String(trip.id) },
          json: {
            rev: trip.rev,
            ...(name.trim() !== trip.name ? { name: name.trim() } : {}),
            ...(dates.from !== trip.from ? { from: dates.from } : {}),
            ...(dates.to !== trip.to ? { to: dates.to } : {}),
          },
        }),
      ),
    );
    setSaving(false);
    if (done !== undefined) onClose();
  };
  const unchanged = name.trim() === trip.name && dates.from === trip.from && dates.to === trip.to;
  return (
    <TripSheet
      title="Change name or dates"
      onClose={onClose}
      footer={
        <>
          <Button variant="default" style={touch} onClick={onClose}>
            Cancel
          </Button>
          <Button
            style={touch}
            loading={saving}
            disabled={unchanged || problem !== null || name.trim() === ''}
            onClick={() => void save()}
          >
            Save
          </Button>
        </>
      }
    >
      <Stack gap="sm">
        <TextInput
          label="Name"
          value={name}
          maxLength={MAX_TRIP_NAME}
          onChange={(e) => {
            setName(e.currentTarget.value);
          }}
        />
        <DatePickerInput
          type="range"
          label="Dates"
          value={[dates.from, dates.to]}
          onChange={([from, to]) => {
            if (from && to) setDates({ from, to });
          }}
          allowSingleDateInRange
          firstDayOfWeek={1}
          valueFormat="ddd, MMM D, YYYY"
          error={problem}
        />
      </Stack>
    </TripSheet>
  );
}

/**
 * Add Going hunts and free days to the trip: the dates grow to hold them, then each hunt is added for everyone.
 */
export function AddToTripSheet({
  trip,
  onClose,
}: {
  readonly trip: TripDto;
  readonly onClose: () => void;
}): JSX.Element {
  const today = todayIso();
  const marks = useMyMarks();
  const freeDays = useFreeDays();
  const hunts = useMemo(() => {
    const onTrip = new Set(trip.plans.flatMap((p) => (p.hunt ? [p.hunt.id] : [])));
    return goingHunts(marks.marks, today).filter((h) => !onTrip.has(h.mark.hunt_id));
  }, [marks.marks, today, trip.plans]);
  const free = useMemo(
    () => freeSets(freeDays.days, bookedByGoing(marks.marks), today),
    [freeDays.days, marks.marks, today],
  );
  const [picks, setPicks] = useState<TripPicks>(NO_PICKS);
  const [saving, setSaving] = useState(false);
  const change = useTripChange(trip.id);
  const { touch } = useTouch();
  const grown = datesFrom([...pickedRanges(picks, hunts, free), { from: trip.from, to: trip.to }]);
  const problem = datesProblem(grown);
  const nothing = picks.hunts.length === 0 && Object.keys(picks.free).length === 0;

  const save = async (): Promise<void> => {
    if (!grown) return;
    setSaving(true);
    const tripId = String(trip.id);
    if (grown.from !== trip.from || grown.to !== trip.to) {
      const next = await change(() =>
        unwrap(
          api.trips[':tripId'].$patch({ param: { tripId }, json: { rev: trip.rev, from: grown.from, to: grown.to } }),
        ),
      );
      if (!next) {
        setSaving(false);
        return;
      }
    }
    for (const huntId of picks.hunts) {
      const next = await change(
        () =>
          unwrap(
            api.trips[':tripId'].items.$post({
              param: { tripId },
              json: { kind: 'hunt', hunt_id: huntId, audience: 'everyone' },
            }),
          ),
        { marks: true },
      );
      if (next === undefined) break;
    }
    setSaving(false);
    onClose();
  };

  return (
    <TripSheet
      title="Add hunts or free days"
      onClose={onClose}
      footer={
        <>
          <Button variant="default" style={touch} onClick={onClose}>
            Cancel
          </Button>
          <Button style={touch} loading={saving} disabled={nothing || problem !== null} onClick={() => void save()}>
            Add to trip
          </Button>
        </>
      }
    >
      {marks.isPending || freeDays.isPending ? (
        <Loader role="status" aria-label="Loading your hunts and free days" />
      ) : (
        <Stack gap="sm">
          <TripPicker hunts={hunts} free={free} picks={picks} onChange={setPicks} />
          {grown && !nothing && (
            <Text size="sm" c={problem ? 'red' : 'dimmed'} role={problem ? 'alert' : undefined}>
              {problem ??
                (grown.from !== trip.from || grown.to !== trip.to ? 'The trip’s dates grow to hold them.' : '')}
            </Text>
          )}
        </Stack>
      )}
    </TripSheet>
  );
}

/** Delete the trip (the maker), after saying what goes with it. */
export function DeleteTripModal({
  trip,
  onClose,
}: {
  readonly trip: TripDto;
  readonly onClose: () => void;
}): JSX.Element {
  const navigate = useNavigate();
  const change = useTripChange(trip.id);
  const [deleting, setDeleting] = useState(false);
  const others = trip.people.filter((p) => p.user.id !== trip.me.user.id).length;
  return (
    <Modal opened onClose={onClose} title="Delete this trip?" centered>
      <Stack gap="sm">
        <Text size="sm">
          {trip.name} and its pins go for good{others > 0 ? ', for everyone on it' : ''}. Your marks on its hunts stay
          as they are.
        </Text>
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button
            color="red"
            loading={deleting}
            onClick={() => {
              setDeleting(true);
              void change(() => unwrap(api.trips[':tripId'].$delete({ param: { tripId: String(trip.id) } }))).then(
                async (done) => {
                  setDeleting(false);
                  if (done === undefined) return;
                  onClose();
                  await navigate({ to: '/trips' });
                },
              );
            }}
          >
            Delete trip
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
