import '@mantine/core/styles/Radio.layer.css';
import '@mantine/core/styles/RadioCard.layer.css';
import '@mantine/core/styles/RadioIndicator.layer.css';
import { MAX_CHECK_IN_NOTE, MAX_PLACE_WORDS, tripClock, type CheckInWhat } from '@ga-hunts/api/trip-events';
import {
  Button,
  Checkbox,
  Chip,
  CloseButton,
  Group,
  Paper,
  Radio,
  SegmentedControl,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import { IconHome, IconMapPin, IconPlus, IconShieldCheck } from '@tabler/icons-react';
import { useEffect, useId, useState, type JSX } from 'react';
import {
  backByLabel,
  defaultBackBy,
  firstStep,
  firstVehicle,
  fromField,
  hasBackBy,
  otherPlans,
  phoneIsOff,
  placeChoices,
  readings,
  statusFor,
  toField,
  vehicleChoices,
  wordsChoice,
  youAre,
  type PlaceChoice,
} from '../../trips/core/checkIn';
import { followerNames, followersTold } from '../../trips/core/follow';
import { listNames, type TripDto } from '../../trips/core/plan';
import { poorSignal, waitingFor } from '../../trips/core/waiting';
import type { CheckInDraft } from '../../trips/core/waitingItem';
import { askPhone, useCheckIn } from '../../trips/useCheckIn';
import { useNoSignal } from '../../trips/useNoSignal';
import { useTouch } from '../../trips/useTouch';
import { useWaitingCheckIns } from '../../trips/useWaiting';
import { ChoiceCard } from './ChoiceCard';
import { PinIcon } from './pinIcons';
import { TripSheet } from './TripSheet';

const STEPS: readonly { readonly value: CheckInWhat; readonly label: string }[] = [
  { value: 'leaving', label: 'Leaving' },
  { value: 'arrived', label: 'Arrived' },
  { value: 'home', label: 'Home safe' },
];

/** Whether the browser refuses this site the location already; it answers without asking the user. */
function useLocationBlocked(): boolean {
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    if (typeof navigator.permissions === 'undefined') return;
    let gone = false;
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((p) => {
        if (!gone) setBlocked(p.state === 'denied');
      })
      .catch(() => {
        // This browser doesn't say: the tap finds out.
      });
    return () => {
      gone = true;
    };
  }, []);
  return blocked;
}

/**
 * Check in: leaving, arrived or home safe, in two taps when the first guess is right. It opens on the likely next step,
 * with the likely place and time picked, and shows the sentence the others will read before it is sent.
 */
export default function CheckInSheet({
  trip,
  step,
  onClose,
}: {
  readonly trip: TripDto;
  /** The step to open on, when the user asked for one ("I’m home safe"). */
  readonly step?: CheckInWhat;
  readonly onClose: () => void;
}): JSX.Element {
  // The moment everything on the sheet is told from; it moves only when the time shown has passed at the tap.
  const [now, setNow] = useState(() => new Date());
  const [passed, setPassed] = useState(false);
  const { touch } = useTouch();
  const [what, setWhat] = useState<CheckInWhat>(() => step ?? firstStep(trip, now));
  // What the user changed; null keeps the likely choice for the step and place.
  const [placeKey, setPlaceKey] = useState<string | null>(null);
  const [otherPlan, setOtherPlan] = useState<string | null>(null);
  const [words, setWords] = useState('');
  const [timeField, setTimeField] = useState<string | null>(null);
  const [vehicleKey, setVehicleKey] = useState<string | null>(null);
  const [parkedAt, setParkedAt] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [phoneTick, setPhoneTick] = useState<boolean | null>(null);
  const [asked, setAsked] = useState(false);
  const [saving, setSaving] = useState(false);
  const blocked = useLocationBlocked();
  const send = useCheckIn(trip);
  const vehicleLabel = useId();
  // No signal now, or a word from this trip came late: the time given may pass before the next one gets out.
  const noSignal = useNoSignal();
  const queued = waitingFor(useWaitingCheckIns(), trip);
  const weak = noSignal || poorSignal(trip, queued);

  const status = statusFor(trip, trip.me.user.id);
  const choices = placeChoices(trip, what, now);
  const others = otherPlans(trip, choices);
  const picked = placeKey ?? choices[0]?.key ?? 'other';
  const choice: PlaceChoice | null =
    what === 'home'
      ? null
      : picked === 'other'
        ? words.trim()
          ? wordsChoice(words.trim())
          : (others.find((c) => c.key === otherPlan) ?? null)
        : (choices.find((c) => c.key === picked) ?? null);
  const timed = hasBackBy(what, choice);
  const time = timeField ?? toField(defaultBackBy(trip, choice, now));
  const backBy = timed ? fromField(time, now) : null;
  const vehicles = what === 'arrived' ? vehicleChoices(trip, choice) : [];
  const vehicle = vehicleKey ?? firstVehicle(trip, choice, vehicles);
  const savePhone = phoneTick ?? !blocked;
  const missing = what !== 'home' && choice === null;
  const reading = missing ? [] : readings(trip, what, choice, backBy, now);
  // Someone at home without an email address hears nothing: only their page says so.
  const alone =
    followersTold(trip).length === 0 && trip.people.every((p) => p.status !== 'going' || p.user.id === trip.me.user.id);
  const followers = followerNames(trip);
  const homeBy = trip.home_by !== null && Date.parse(trip.home_by) > now.getTime() ? trip.home_by : null;

  const pickStep = (next: string): void => {
    setWhat(next as CheckInWhat);
    setPlaceKey(null);
    setTimeField(null);
    setPassed(false);
    setVehicleKey(null);
    setAsked(false);
  };

  const submit = async (): Promise<void> => {
    setAsked(true);
    if (missing) return;
    // The sheet was left open past the time it shows, which must not become tomorrow's unseen.
    const tapped = new Date();
    if (backBy && backBy <= tapped) {
      setNow(tapped);
      setPassed(true);
      return;
    }
    // Asked in the tap itself, which is when a browser may ask the user; the check-in doesn't wait for the answer.
    const phone = what !== 'home' && savePhone ? askPhone() : null;
    setSaving(true);
    const parked = vehicles.find((v) => v.key === vehicle);
    const draft: CheckInDraft = {
      what,
      ...(choice ? { where: choice.where } : {}),
      ...(backBy ? { back_by: backBy.toISOString() } : {}),
      ...(parked ? { vehicle: parked.vehicle ?? { elsewhere: parkedAt.trim() } } : {}),
      ...(note?.trim() ? { note: note.trim() } : {}),
    };
    const said = await send(draft, phone);
    setSaving(false);
    if (said !== 'refused') onClose();
  };

  return (
    <TripSheet
      title="Check in"
      onClose={onClose}
      footer={
        <Button fullWidth size="md" loading={saving} onClick={() => void submit()}>
          {what === 'home' ? 'I’m home safe' : 'Check in'}
        </Button>
      }
    >
      <Stack gap="md">
        {youAre(status, now) && (
          <Text size="sm" c="dimmed">
            {youAre(status, now)}
          </Text>
        )}
        <SegmentedControl
          aria-label="What are you doing?"
          fullWidth
          value={what}
          onChange={pickStep}
          data={STEPS.map((s) => ({ ...s }))}
          styles={{ label: { ...touch, display: 'flex', alignItems: 'center', justifyContent: 'center' } }}
        />

        {what === 'home' && (
          <Paper p="sm" radius="md" bg="var(--mantine-color-default-hover)">
            <Group wrap="nowrap" gap="sm" align="flex-start">
              <IconShieldCheck size={22} aria-hidden style={{ flexShrink: 0 }} />
              <Text size="sm">
                This ends the trip for you. Where your phone was is deleted an hour after everyone is home.
              </Text>
            </Group>
          </Paper>
        )}

        {what !== 'home' && (
          <Radio.Group
            label={what === 'leaving' ? 'Where to?' : 'Where are you?'}
            value={picked}
            onChange={(key) => {
              setPlaceKey(key);
              setTimeField(null);
              setPassed(false);
              setVehicleKey(null);
            }}
          >
            <Stack gap={6} mt={4}>
              {choices.map((c) => (
                <ChoiceCard
                  key={c.key}
                  value={c.key}
                  icon={
                    c.plan ? (
                      <PinIcon kind={c.plan.kind} size={18} />
                    ) : c.key === 'home' ? (
                      <IconHome size={20} />
                    ) : (
                      <IconMapPin size={20} />
                    )
                  }
                  name={c.name}
                  about={c.about}
                />
              ))}
              <ChoiceCard value="other" icon={<IconMapPin size={20} />} name="Another pin, or somewhere else" />
            </Stack>
          </Radio.Group>
        )}
        {what !== 'home' && picked === 'other' && (
          <Stack gap="xs">
            {others.length > 0 && (
              <Select
                label="A pin on the trip"
                placeholder="Pick one"
                data={others.map((c) => ({ value: c.key, label: c.name }))}
                value={words.trim() ? null : otherPlan}
                clearable
                onChange={(key) => {
                  setOtherPlan(key);
                  setWords('');
                }}
              />
            )}
            <TextInput
              label={others.length > 0 ? 'Or say where' : 'Say where'}
              placeholder="Behind the church on Hwy 253"
              maxLength={MAX_PLACE_WORDS}
              value={words}
              error={asked && missing ? 'Pick a pin, or say where' : null}
              onChange={(e) => {
                setWords(e.currentTarget.value);
              }}
            />
          </Stack>
        )}

        {vehicles.length > 0 && (
          <Stack gap={6}>
            <Text id={vehicleLabel} size="sm" fw={600}>
              Where’s your vehicle?
            </Text>
            <Chip.Group
              multiple={false}
              value={vehicle}
              onChange={(key) => {
                setVehicleKey(key);
              }}
            >
              <Group gap={6} role="radiogroup" aria-labelledby={vehicleLabel}>
                {vehicles.map((v) => (
                  <Chip key={v.key} value={v.key} style={touch}>
                    {v.name}
                  </Chip>
                ))}
              </Group>
            </Chip.Group>
            {vehicle === 'elsewhere' && (
              <TextInput
                label="Where is it? (optional)"
                placeholder="The boat ramp"
                maxLength={MAX_PLACE_WORDS}
                value={parkedAt}
                onChange={(e) => {
                  setParkedAt(e.currentTarget.value);
                }}
              />
            )}
          </Stack>
        )}

        {timed && (
          <TextInput
            type="time"
            label={backByLabel(trip, choice, now)}
            description={
              backBy
                ? `We ask you then${alone ? '' : ', and tell the others 3 hours later'}.${phoneIsOff(now) ? ' Georgia (Eastern) time.' : ''}`
                : homeBy
                  ? `No time: we won’t check on you before your home-by time, ${tripClock(homeBy, now)}.`
                  : 'No time: we won’t check on you.'
            }
            value={time}
            error={
              passed
                ? `That time passed while this was open. ${backBy ? `It says ${tripClock(backBy.toISOString(), now)} now: check it, then tap again.` : ''}`
                : null
            }
            onChange={(e) => {
              setPassed(false);
              setTimeField(e.currentTarget.value);
            }}
            rightSection={
              time ? (
                <CloseButton
                  aria-label="Clear the time"
                  onClick={() => {
                    setPassed(false);
                    setTimeField('');
                  }}
                />
              ) : null
            }
          />
        )}

        {backBy && weak && (
          <Paper p="sm" radius="md" bg="var(--mantine-color-yellow-light)" c="var(--mantine-color-text)">
            <Text size="sm">
              <strong>Signal is weak here.</strong> Give a time when you’ll have signal again, not when you’re back at
              camp. If no check-in gets out by {tripClock(backBy.toISOString(), now)}, we count you as late
              {alone ? '' : ', and the others are told 3 hours after it'}.
            </Text>
          </Paper>
        )}

        {what !== 'home' && 'geolocation' in navigator && (
          <Checkbox
            label="Save where my phone is"
            description={
              blocked
                ? 'Your browser keeps your location from this site. Allow it in the browser’s settings for this site first.'
                : 'Nobody sees it unless you’re 3 hours overdue.'
            }
            checked={savePhone}
            onChange={(e) => {
              setPhoneTick(e.currentTarget.checked);
            }}
          />
        )}

        {note === null ? (
          <Button
            variant="subtle"
            size="compact-sm"
            leftSection={<IconPlus size={16} />}
            style={{ alignSelf: 'flex-start', ...touch }}
            onClick={() => {
              setNote('');
            }}
          >
            Add a note
          </Button>
        ) : (
          <Textarea
            label="Note"
            description="Everyone on the trip reads it, whether or not they can see the place."
            placeholder="Walking in from the north side."
            maxLength={MAX_CHECK_IN_NOTE}
            autosize
            minRows={1}
            value={note}
            onChange={(e) => {
              setNote(e.currentTarget.value);
            }}
          />
        )}

        <Paper
          p="sm"
          radius="md"
          bg="var(--mantine-color-default-hover)"
          component="section"
          aria-label="What the others will see"
        >
          <Stack gap={6}>
            {reading.map((r) => (
              <Stack key={r.text} gap={0}>
                <Text size="xs" c="dimmed">
                  {r.who} will see
                </Text>
                <Text size="sm" fw={600} style={{ overflowWrap: 'anywhere' }}>
                  {r.text}
                </Text>
              </Stack>
            ))}
            {note?.trim() && (
              <Text size="sm" style={{ overflowWrap: 'anywhere' }}>
                “{note.trim()}”
              </Text>
            )}
            <Text size="xs" c="dimmed">
              {followers.length === 0
                ? 'Only people on the trip see this.'
                : `Only people on the trip and ${listNames(followers)}, at home, see this${note?.trim() ? '; your note stays on the trip' : ''}.`}
            </Text>
          </Stack>
        </Paper>
        {!status?.state && (
          <Text size="sm" fw={600}>
            This site can’t call for help. In an emergency call 911.
          </Text>
        )}
      </Stack>
    </TripSheet>
  );
}
