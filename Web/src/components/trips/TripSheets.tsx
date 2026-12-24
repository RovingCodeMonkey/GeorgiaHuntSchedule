import '@mantine/dates/styles.layer.css';
import { MAX_TRIP_NAME } from '@ga-hunts/api/trips';
import { intersectDays } from '@ga-hunts/api/days';
import { Button, Group, Loader, Modal, SegmentedControl, Stack, Text, TextInput } from '@mantine/core';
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
} from '../../trips/core/newTrip';
import { begun } from '../../trips/core/checkIn';
import { forEveryone, iAmOn, ownDates, type TripDto } from '../../trips/core/plan';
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
  // The trip as this sheet opened on it: an open trip follows others' changes by itself, and saving over one that nobody
  // saw is what `rev` prevents.
  const [opened, setOpened] = useState(trip);
  const [name, setName] = useState(trip.name);
  const [dates, setDates] = useState<{ from: string; to: string }>({ from: trip.from, to: trip.to });
  const [saving, setSaving] = useState(false);
  const change = useTripChange(trip.id);
  const { touch } = useTouch();
  const problem = datesProblem(dates);
  const save = async (): Promise<void> => {
    setSaving(true);
    const done = await change(
      () =>
        unwrap(
          api.trips[':tripId'].$patch({
            param: { tripId: String(trip.id) },
            json: {
              rev: opened.rev,
              ...(name.trim() !== opened.name ? { name: name.trim() } : {}),
              ...(dates.from !== opened.from ? { from: dates.from } : {}),
              ...(dates.to !== opened.to ? { to: dates.to } : {}),
            },
          }),
        ),
      {
        // What this user left alone takes the other's change.
        onStale: (current) => {
          if (name.trim() === opened.name) setName(current.name);
          setDates({
            from: dates.from === opened.from ? current.from : dates.from,
            to: dates.to === opened.to ? current.to : dates.to,
          });
          setOpened(current);
        },
      },
    );
    setSaving(false);
    if (done !== undefined) onClose();
  };
  const unchanged = name.trim() === opened.name && dates.from === opened.from && dates.to === opened.to;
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
 * Add Going hunts to the trip. An editor adds them for everyone, with free days too, and the trip's dates grow to hold
 * them; or, like any member, for just themselves: those stand under their own name, and the dates stay as they are.
 */
export function AddToTripSheet({
  trip,
  onClose,
}: {
  readonly trip: TripDto;
  readonly onClose: () => void;
}): JSX.Element {
  const today = todayIso();
  const me = trip.me.user.id;
  const canEdit = trip.me.role === 'maker' || trip.me.role === 'editor';
  const alone = trip.people.length <= 1;
  const [audience, setAudience] = useState<'everyone' | 'one'>(canEdit ? 'everyone' : 'one');
  const shared = audience === 'everyone';
  const marks = useMyMarks();
  const freeDays = useFreeDays();
  const hunts = useMemo(() => {
    // One of their own can still be made everyone's; another's own can be joined.
    const onTrip = new Set(
      trip.plans.flatMap((p) => (p.hunt && (forEveryone(p) || (!shared && iAmOn(p, me))) ? [p.hunt.id] : [])),
    );
    const mine = [{ from: trip.from, to: trip.to }, ownDates(trip, trip.me)];
    return goingHunts(marks.marks, today).filter(
      (h) => !onTrip.has(h.mark.hunt_id) && (shared || h.days.length === 0 || intersectDays(h.days, mine).length > 0),
    );
  }, [marks.marks, today, trip, me, shared]);
  const free = useMemo(
    () => freeSets(freeDays.days, bookedByGoing(marks.marks), today),
    [freeDays.days, marks.marks, today],
  );
  const [ticked, setPicks] = useState<TripPicks>(NO_PICKS);
  // Switching to "Just me" can take a ticked hunt off the list, and leaves the free days out.
  const picks: TripPicks = {
    hunts: ticked.hunts.filter((id) => hunts.some((h) => h.mark.hunt_id === id)),
    free: shared ? ticked.free : {},
  };
  const [saving, setSaving] = useState(false);
  const change = useTripChange(trip.id);
  const { touch } = useTouch();
  const grown = shared
    ? datesFrom([...pickedRanges(picks, hunts, free), { from: trip.from, to: trip.to }])
    : { from: trip.from, to: trip.to };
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
              json: { kind: 'hunt', hunt_id: huntId, audience },
            }),
          ),
        { marks: true },
      );
      // The sheet stays, with what is left to add.
      if (next === undefined) {
        setSaving(false);
        return;
      }
    }
    setSaving(false);
    onClose();
  };

  return (
    <TripSheet
      title={canEdit ? 'Add hunts or free days' : 'Add my own hunts'}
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
          {canEdit && !alone && (
            <SegmentedControl
              aria-label="Who are they for?"
              fullWidth
              value={audience}
              onChange={setAudience}
              data={[
                { value: 'everyone', label: 'Everyone' },
                { value: 'one', label: 'Just me' },
              ]}
            />
          )}
          {!shared && (
            <Text size="sm" c="dimmed">
              They show under your name, for you only. Everyone on the trip sees them.
            </Text>
          )}
          <TripPicker
            hunts={hunts}
            free={shared ? free : null}
            picks={picks}
            onChange={setPicks}
            {...(shared ? {} : { noHunts: 'None of your Going hunts are on these dates. Mark hunts Going first.' })}
          />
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
  if (begun(trip)) {
    return (
      <Modal opened onClose={onClose} title="This trip is on" centered closeButtonProps={{ 'aria-label': 'Close' }}>
        <Stack gap="sm">
          <Text size="sm">
            {others > 0
              ? 'It can be deleted once everyone is home safe, so nobody loses track of someone who is still out.'
              : 'Check in as home safe first. Then you can delete it.'}
          </Text>
          <Group justify="flex-end">
            <Button onClick={onClose}>OK</Button>
          </Group>
        </Stack>
      </Modal>
    );
  }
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
