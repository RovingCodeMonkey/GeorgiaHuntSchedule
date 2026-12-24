import '@mantine/dates/styles.layer.css';
import type { TripAudience, TripPinKind, TripSeenBy } from '@ga-hunts/api/rpc';
import { MAX_PIN_NAME, MAX_TRIP_NOTE } from '@ga-hunts/api/trips';
import { intersectDays, nextDay, normalizeDays, previousDay, type DayRange } from '@ga-hunts/api/days';
import {
  Button,
  Chip,
  Group,
  Select,
  SegmentedControl,
  Stack,
  Text,
  Textarea,
  TextInput,
  UnstyledButton,
} from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import { IconCar } from '@tabler/icons-react';
import { useId, useState, type JSX } from 'react';
import { api, unwrap } from '../../api/client';
import { daysOf, daysSummary, rangesOf } from '../../marks/days';
import {
  dayButton,
  isStay,
  kindLabel,
  ownDates,
  pageDays,
  radiusLabel,
  SPOT_KINDS,
  STAY_KINDS,
  tripDays,
  tripNights,
  type TripDto,
  type TripPlanDto,
} from '../../trips/core/plan';
import { useTripChange } from '../../trips/useTrips';
import { useTouch } from '../../trips/useTouch';
import type { PlacedSpot } from './PinPlacer';
import { PinIcon } from './pinIcons';
import { TripSheet } from './TripSheet';

/** The chip that isn't a kind of pin: this user's vehicle. */
const VEHICLE = 'vehicle';

const AUDIENCE_TEXT: Readonly<Record<TripAudience, (stay: boolean) => string>> = {
  everyone: (stay) =>
    stay
      ? 'Part of the trip’s plan. Anyone can still stay somewhere else.'
      : 'Part of the trip’s plan. Anyone can still say it isn’t for them.',
  some: () => 'It shows under their names, and only you can change it.',
  one: () => 'It shows under your name, and only you can change it.',
};

/** "Who can see it?" in words, for a plan for one person and for some. */
function seenByOptions(audience: TripAudience): { value: TripSeenBy; label: string }[] {
  return audience === 'some'
    ? [
        { value: 'trip', label: 'Everyone on the trip, and people following them' },
        { value: 'followers', label: 'Only the ones going, and people following them' },
        { value: 'me', label: 'Only the ones going' },
      ]
    : [
        { value: 'trip', label: 'Everyone on the trip, and people following you' },
        { value: 'followers', label: 'Only people following you' },
        { value: 'me', label: 'Only me' },
      ];
}

/** What a new pin starts as: where it was asked from (a stay for "Pin where you're staying"). */
export interface PinStart {
  readonly kind?: TripPinKind;
  readonly days?: readonly DayRange[] | null;
  /** Who it starts as being for (someone's own place to stay: just them). */
  readonly audience?: TripAudience;
}

/**
 * New pin, or changing one: what it is, its name, its nights (a place to stay) or days (anything else: buttons,
 * since a stand can be used on Saturday and Monday), who it's for, and who can see it (only for some or one). A
 * place to stay starts as everyone's, a spot as just this person's; someone who can't edit the trip has only those
 * two. The place itself was picked on the map (`PinPlacer`); Change goes back there. While the trip is on, a new pin can
 * be "My vehicle" instead: where it is now, not a plan.
 */
export function PinSheet({
  trip,
  me,
  spot,
  area,
  plan,
  start,
  vehicle: canBeVehicle = false,
  onChangePlace,
  onClose,
}: {
  readonly trip: TripDto;
  readonly me: string;
  readonly spot: PlacedSpot;
  /** The trip's area the spot is in, as the map saw it (the server stores its own answer). */
  readonly area: string | null;
  /** The pin being changed; null for a new one. */
  readonly plan: TripPlanDto | null;
  readonly start?: PinStart;
  /** The trip is on for this user, so the pin can say where their vehicle is. */
  readonly vehicle?: boolean;
  readonly onChangePlace: () => void;
  readonly onClose: () => void;
}): JSX.Element {
  const canEdit = trip.me.role === 'maker' || trip.me.role === 'editor';
  const firstKind: TripPinKind = plan && plan.kind !== 'hunt' ? plan.kind : (start?.kind ?? 'spot');
  const [kind, setKind] = useState<TripPinKind>(firstKind);
  const [name, setName] = useState(plan?.name ?? '');
  const [note, setNote] = useState(plan?.note ?? '');
  const [showNote, setShowNote] = useState(Boolean(plan?.note));
  const [days, setDays] = useState<readonly DayRange[] | null>(plan ? plan.days : (start?.days ?? null));
  const startAudience: TripAudience =
    plan?.audience ?? start?.audience ?? (canEdit && isStay({ kind: firstKind }) ? 'everyone' : 'one');
  const [audience, setAudience] = useState<TripAudience>(startAudience);
  const [people, setPeople] = useState<readonly string[]>(plan?.people ?? [me]);
  const [seenBy, setSeenBy] = useState<TripSeenBy>(plan?.seen_by ?? 'trip');
  const [asVehicle, setAsVehicle] = useState(false);
  // The pin's `rev` this sheet opened on: someone else's change is taken only once this user was told of it.
  const [rev, setRev] = useState(plan?.rev ?? 0);
  const [saving, setSaving] = useState(false);
  const change = useTripChange(trip.id);
  const onStale = (current: TripDto): void => {
    setRev((was) => current.plans.find((p) => p.id === plan?.id)?.rev ?? was);
  };
  const { touch } = useTouch();
  const kindsLabel = useId();
  const peopleLabel = useId();
  const stay = isStay({ kind });
  const going = trip.people.filter((p) => p.status === 'going');
  // A plan for everyone keeps to the trip's days; one of this user's own can use their own dates outside it too.
  const spread = (a: TripAudience): DayRange => {
    const own = ownDates(trip, trip.me);
    if (a === 'everyone') return { from: trip.from, to: trip.to };
    return stay && a === 'one'
      ? own
      : { from: own.from < trip.from ? own.from : trip.from, to: own.to > trip.to ? own.to : trip.to };
  };

  const pickAudience = (next: TripAudience): void => {
    setAudience(next);
    if (days === null) return;
    const kept = intersectDays(days, [spread(next)]);
    setDays(kept.length > 0 ? kept : null);
  };

  const pickKind = (next: TripPinKind): void => {
    setKind(next);
    // Switching between a place to stay and anything else: nights and days mean different things.
    if (isStay({ kind: next }) === stay) return;
    setDays(null);
    if (!plan && canEdit) setAudience(isStay({ kind: next }) ? 'everyone' : 'one');
  };

  const save = async (): Promise<void> => {
    setSaving(true);
    const shared = {
      audience,
      people: audience === 'some' ? [...people] : [],
      seen_by: audience === 'everyone' ? ('trip' as const) : seenBy,
      note: note.trim(),
      name: name.trim(),
    };
    const place = { lat: spot.lat, lon: spot.lon, ...(spot.radius_m !== null ? { radius_m: spot.radius_m } : {}) };
    const tripId = String(trip.id);
    if (asVehicle) {
      const moved = await change(() =>
        unwrap(
          api.trips[':tripId'].me.vehicle.$put({
            param: { tripId },
            json: { spot: { lat: spot.lat, lon: spot.lon }, seen_by: seenBy, note: note.trim() },
          }),
        ),
      );
      setSaving(false);
      if (moved !== undefined) onClose();
      return;
    }
    const done = plan
      ? await change(
          () =>
            unwrap(
              api.trips[':tripId'].items[':itemId'].$patch({
                param: { tripId, itemId: String(plan.id) },
                json: {
                  rev,
                  kind,
                  spot: place,
                  days: days === null ? null : [...days],
                  ...shared,
                },
              }),
            ),
          { onStale },
        )
      : await change(() =>
          unwrap(
            api.trips[':tripId'].items.$post({
              param: { tripId },
              json: { kind, spot: place, ...(days ? { days: [...days] } : {}), ...shared },
            }),
          ),
        );
    setSaving(false);
    if (done !== undefined) onClose();
  };

  const remove = async (): Promise<void> => {
    if (!plan) return;
    setSaving(true);
    const done = await change(
      () =>
        unwrap(
          api.trips[':tripId'].items[':itemId'].$delete({
            param: { tripId: String(trip.id), itemId: String(plan.id) },
            json: { rev },
          }),
        ),
      { onStale },
    );
    setSaving(false);
    if (done !== undefined) onClose();
  };

  const kindChips = (kinds: readonly TripPinKind[]): JSX.Element => (
    <Group gap={6}>
      {kinds.map((k) => (
        <Chip key={k} value={k} icon={<PinIcon kind={k} size={14} />} style={touch}>
          {k === 'spot' ? 'Hunt' : kindLabel(k)}
        </Chip>
      ))}
    </Group>
  );

  return (
    <TripSheet
      title={plan ? 'Change pin' : 'New pin'}
      onClose={onClose}
      footer={
        <Group justify="space-between" w="100%" gap="xs">
          {plan ? (
            <Button variant="subtle" color="red" style={touch} disabled={saving} onClick={() => void remove()}>
              Remove pin
            </Button>
          ) : (
            <span />
          )}
          <Group gap="xs">
            <Button variant="default" style={touch} onClick={onClose}>
              Cancel
            </Button>
            <Button style={touch} loading={saving} onClick={() => void save()}>
              Save pin
            </Button>
          </Group>
        </Group>
      }
    >
      <Stack gap="md">
        <Group justify="space-between" wrap="nowrap" gap="xs">
          <Stack gap={0}>
            <Text size="sm" fw={600}>
              {spot.radius_m === null ? 'Exact spot' : `General area, ${radiusLabel(spot.radius_m)} around`}
            </Text>
            <Text size="sm" c="dimmed">
              {area ? `In ${area}` : 'Outside your hunting areas'}
            </Text>
          </Stack>
          <Button
            variant="light"
            size="compact-sm"
            style={touch}
            aria-label="Change where it is"
            onClick={onChangePlace}
          >
            Change
          </Button>
        </Group>

        <Chip.Group
          multiple={false}
          value={asVehicle ? VEHICLE : kind}
          onChange={(v) => {
            setAsVehicle(v === VEHICLE);
            if (v !== VEHICLE) pickKind(v);
          }}
        >
          <Stack gap={6} role="radiogroup" aria-labelledby={kindsLabel}>
            <Text id={kindsLabel} size="sm" fw={600}>
              What is it?
            </Text>
            <Text size="xs" c="dimmed">
              Where you’re staying
            </Text>
            {kindChips(STAY_KINDS)}
            <Text size="xs" c="dimmed">
              Where you’ll be
            </Text>
            {kindChips(SPOT_KINDS)}
            {canBeVehicle && !plan && spot.radius_m === null && (
              <>
                <Text size="xs" c="dimmed">
                  Where it is now
                </Text>
                <Group gap={6}>
                  <Chip value={VEHICLE} icon={<IconCar size={14} aria-hidden />} style={touch}>
                    My vehicle
                  </Chip>
                </Group>
              </>
            )}
          </Stack>
        </Chip.Group>

        {asVehicle ? (
          <Text size="sm" c="dimmed">
            Shows as here since now, until you move it or check in somewhere else.
          </Text>
        ) : (
          <>
            <TextInput
              label="Name"
              placeholder={kind === 'spot' ? 'Food plot stand' : kindLabel(kind)}
              maxLength={MAX_PIN_NAME}
              value={name}
              onChange={(e) => {
                setName(e.currentTarget.value);
              }}
            />

            {stay ? (
              <NightsField dates={spread(audience)} value={days} onChange={setDays} />
            ) : (
              <DaysField trip={trip} audience={audience} value={days} onChange={setDays} />
            )}

            <Stack gap={6}>
              <Text size="sm" fw={600} id={`${kindsLabel}-who`}>
                Who’s it for?
              </Text>
              <SegmentedControl
                aria-labelledby={`${kindsLabel}-who`}
                fullWidth
                value={audience}
                onChange={pickAudience}
                data={[
                  { value: 'everyone', label: 'Everyone', disabled: !canEdit },
                  { value: 'some', label: 'Some of us', disabled: going.length < 2 },
                  { value: 'one', label: 'Just me' },
                ]}
              />
              <Text size="xs" c="dimmed">
                {AUDIENCE_TEXT[audience](stay)}
              </Text>
              {audience === 'some' && (
                <Group gap={6} role="group" aria-labelledby={peopleLabel}>
                  <Text id={peopleLabel} size="sm" w="100%">
                    Who’s going
                  </Text>
                  {going.map((p) => {
                    const pressed = people.includes(p.user.id);
                    const self = p.user.id === me;
                    return (
                      <UnstyledButton
                        key={p.user.id}
                        aria-pressed={pressed}
                        disabled={self}
                        onClick={() => {
                          setPeople(pressed ? people.filter((id) => id !== p.user.id) : [...people, p.user.id]);
                        }}
                        style={{
                          ...touch,
                          padding: '4px 10px',
                          borderRadius: 16,
                          border: '1px solid var(--mantine-color-default-border)',
                          background: pressed ? 'var(--mantine-primary-color-light)' : undefined,
                        }}
                      >
                        {self ? 'You' : p.user.name}
                      </UnstyledButton>
                    );
                  })}
                </Group>
              )}
            </Stack>
          </>
        )}

        {(asVehicle || audience !== 'everyone') && (
          <Select
            label="Who can see it?"
            data={seenByOptions(asVehicle ? 'one' : audience)}
            value={seenBy}
            allowDeselect={false}
            onChange={(v) => {
              if (v) setSeenBy(v);
            }}
          />
        )}

        {showNote ? (
          <Textarea
            label="Note"
            placeholder={asVehicle ? 'White Ford F-150' : stay ? 'Water at the post.' : 'Room for two trucks.'}
            maxLength={MAX_TRIP_NOTE}
            autosize
            minRows={2}
            value={note}
            onChange={(e) => {
              setNote(e.currentTarget.value);
            }}
          />
        ) : (
          <Button
            variant="subtle"
            size="compact-sm"
            style={{ alignSelf: 'flex-start', ...touch }}
            onClick={() => {
              setShowNote(true);
            }}
          >
            Add a note
          </Button>
        )}
      </Stack>
    </TripSheet>
  );
}

/**
 * A place to stay's nights: from the day you arrive to the morning you leave. None picked: all of `dates` (the trip's,
 * or this user's own for a place of their own).
 */
function NightsField({
  dates,
  value,
  onChange,
}: {
  readonly dates: DayRange;
  readonly value: readonly DayRange[] | null;
  readonly onChange: (days: readonly DayRange[] | null) => void;
}): JSX.Element {
  const all = tripNights(dates);
  const nights = normalizeDays(value ?? (all ? [all] : []));
  const first = nights[0]?.from ?? null;
  const last = nights.at(-1)?.to ?? null;
  if (!all) {
    return (
      <Text size="sm" c="dimmed">
        One day has no nights.
      </Text>
    );
  }
  return (
    <DatePickerInput
      type="range"
      label="Nights"
      description="From the day you arrive to the morning you leave."
      value={[first, last ? nextDay(last) : null]}
      onChange={([arrive, leave]) => {
        if (!arrive || !leave || leave <= arrive) return;
        const picked = { from: arrive, to: previousDay(leave) };
        onChange(picked.from === all.from && picked.to === all.to ? null : [picked]);
      }}
      minDate={dates.from}
      maxDate={dates.to}
      firstDayOfWeek={1}
      valueFormat="ddd, MMM D"
    />
  );
}

/**
 * Any other pin's days, as buttons (a stand can be used on Saturday and Monday): the trip's, and this user's own
 * outside it for a plan that isn't everyone's. None pressed: every day of the trip, or every day its people are there.
 */
function DaysField({
  trip,
  audience,
  value,
  onChange,
}: {
  readonly trip: TripDto;
  readonly audience: TripAudience;
  readonly value: readonly DayRange[] | null;
  readonly onChange: (days: readonly DayRange[] | null) => void;
}): JSX.Element {
  const labelId = useId();
  const { touch } = useTouch();
  const shared = audience === 'everyone';
  const all = shared ? tripDays(trip) : pageDays(trip);
  const own = ownDates(trip, trip.me);
  const ownDiffers = !shared && (own.from !== trip.from || own.to !== trip.to);
  const byDefault = ownDiffers ? daysOf([own]) : tripDays(trip);
  const picked = new Set(value ? daysOf(value) : []);
  return (
    <Stack gap={6}>
      <Text id={labelId} size="sm" fw={600}>
        Days
      </Text>
      <Group gap={6} role="group" aria-labelledby={labelId}>
        {all.map((day) => {
          const pressed = picked.has(day);
          return (
            <UnstyledButton
              key={day}
              aria-pressed={pressed}
              aria-label={dayButton(day).name}
              onClick={() => {
                const next = new Set(picked);
                if (pressed) next.delete(day);
                else next.add(day);
                const same = next.size === byDefault.length && byDefault.every((d) => next.has(d));
                onChange(next.size === 0 || same ? null : rangesOf([...next].sort()));
              }}
              style={{
                ...touch,
                minWidth: 52,
                padding: '4px 8px',
                textAlign: 'center',
                borderRadius: 'var(--mantine-radius-md)',
                border: `1px solid ${pressed ? 'var(--mantine-primary-color-filled)' : 'var(--mantine-color-default-border)'}`,
                background: pressed ? 'var(--mantine-primary-color-light)' : undefined,
                fontWeight: pressed ? 700 : 400,
              }}
            >
              {dayButton(day).text}
            </UnstyledButton>
          );
        })}
      </Group>
      <Text size="xs" c="dimmed">
        {picked.size > 0
          ? 'Only the days picked.'
          : !ownDiffers
            ? 'None picked: every day of the trip.'
            : audience === 'one'
              ? `None picked: every day you’re there, ${daysSummary([own])}.`
              : 'None picked: every day you’re there.'}
      </Text>
    </Stack>
  );
}
