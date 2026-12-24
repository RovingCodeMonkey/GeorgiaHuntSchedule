import '@mantine/core/styles/Radio.layer.css';
import '@mantine/core/styles/RadioCard.layer.css';
import '@mantine/core/styles/RadioIndicator.layer.css';
import type { TripPersonDto } from '@ga-hunts/api/rpc';
import { firstName, tripClock } from '@ga-hunts/api/trip-events';
import { Button, CloseButton, Paper, Radio, Stack, Text, TextInput } from '@mantine/core';
import { IconCircleCheck, IconShieldCheck } from '@tabler/icons-react';
import { useState, type JSX } from 'react';
import { fromField, phoneIsOff, statusFor, toField, upToQuarter } from '../../trips/core/checkIn';
import { heardSentence, type HeardFrom } from '../../trips/core/late';
import type { TripDto } from '../../trips/core/plan';
import { useHeard, type Heard } from '../../trips/useCheckIn';
import { ChoiceCard } from './ChoiceCard';
import { TripSheet } from './TripSheet';

const HOUR_MS = 60 * 60_000;

/** "You’ve heard from Sam", said by someone else on the trip. */
export function TripHeardSheet({
  trip,
  person,
  onClose,
}: {
  readonly trip: TripDto;
  readonly person: TripPersonDto;
  readonly onClose: () => void;
}): JSX.Element {
  const send = useHeard(trip, person);
  return (
    <HeardSheet
      from={{
        name: person.user.name,
        toHome: statusFor(trip, person.user.id)?.late?.what === 'home',
        by: { member: trip.me.user.name },
      }}
      send={send}
      onClose={onClose}
    />
  );
}

/**
 * "You’ve heard from Sam": OK and still out, with a new time to ask Sam at, or home safe. It ends the alarm, so it says so.
 * For the others on the trip, and for someone following from home.
 */
export function HeardSheet({
  from,
  send,
  onClose,
}: {
  readonly from: HeardFrom;
  /** Resolves to whether it went; it has said why not. */
  readonly send: (heard: Heard) => Promise<boolean>;
  readonly onClose: () => void;
}): JSX.Element {
  // The moment the times are told from; it moves only when the time shown has passed at the tap.
  const [now, setNow] = useState(() => new Date());
  const [passed, setPassed] = useState(false);
  const [how, setHow] = useState<'out' | 'home'>('out');
  const [time, setTime] = useState(() => toField(upToQuarter(now.getTime() + HOUR_MS)));
  const [saving, setSaving] = useState(false);
  const first = firstName(from.name);
  const home = from.toHome;
  const backBy = how === 'out' ? fromField(time, now) : null;

  const submit = async (): Promise<void> => {
    const tapped = new Date();
    if (backBy && backBy <= tapped) {
      setNow(tapped);
      setPassed(true);
      return;
    }
    setSaving(true);
    const sent = await send(how === 'home' ? { how } : { how, back_by: backBy?.toISOString() ?? null });
    setSaving(false);
    if (sent) onClose();
  };

  return (
    <TripSheet
      title={`You’ve heard from ${first}`}
      onClose={onClose}
      footer={
        <Button fullWidth size="md" loading={saving} onClick={() => void submit()}>
          Tell everyone
        </Button>
      }
    >
      <Stack gap="md">
        <Radio.Group
          label="What did you hear?"
          description="Only what you know, because you saw them or heard from them."
          value={how}
          onChange={(next) => {
            setHow(next === 'home' ? 'home' : 'out');
            setPassed(false);
          }}
        >
          <Stack gap={6} mt={4}>
            <ChoiceCard
              value="out"
              icon={<IconCircleCheck size={20} />}
              name={`${first} is OK, and still out`}
              about={`We ask ${first} again at the time below`}
            />
            <ChoiceCard
              value="home"
              icon={<IconShieldCheck size={20} />}
              name={`${first} is home safe`}
              about={`Ends the trip for ${first}`}
            />
          </Stack>
        </Radio.Group>
        {how === 'out' && (
          <TextInput
            type="time"
            label={home ? 'Home by' : 'Back by'}
            description={
              backBy
                ? `We ask ${first} then, and tell the others 3 hours later.${phoneIsOff(now) ? ' Georgia (Eastern) time.' : ''}`
                : home
                  ? `No time: we won’t ask ${first} again.`
                  : `No time: we only ask ${first} again if ${first} gave a time to be home.`
            }
            value={time}
            error={
              passed && backBy
                ? `That time passed while this was open. It says ${tripClock(backBy.toISOString(), now)} now: check it, then tap again.`
                : null
            }
            onChange={(e) => {
              setPassed(false);
              setTime(e.currentTarget.value);
            }}
            rightSection={
              time ? (
                <CloseButton
                  aria-label="Clear the time"
                  onClick={() => {
                    setPassed(false);
                    setTime('');
                  }}
                />
              ) : null
            }
          />
        )}
        <Paper
          p="sm"
          radius="md"
          bg="var(--mantine-color-default-hover)"
          component="section"
          aria-label="What the others will see"
        >
          <Text size="xs" c="dimmed">
            Everyone on the trip will see
          </Text>
          <Text size="sm" fw={600} style={{ overflowWrap: 'anywhere' }}>
            {heardSentence(from, how, backBy, now)}
          </Text>
        </Paper>
      </Stack>
    </TripSheet>
  );
}
