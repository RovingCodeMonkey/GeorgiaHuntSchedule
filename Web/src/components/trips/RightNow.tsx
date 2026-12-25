import type { TripPersonDto } from '@ga-hunts/api/rpc';
import { firstName, isBack, tripClock } from '@ga-hunts/api/trip-events';
import { Button, Group, Modal, Paper, Stack, Text } from '@mantine/core';
import { IconCar, IconShieldCheck } from '@tabler/icons-react';
import { useState, type JSX } from 'react';
import {
  askHome,
  isPastTime,
  noSignalWords,
  notHome,
  personLine,
  phoneIsOff,
  statusFor,
} from '../../trips/core/checkIn';
import { listNames, type TripDto } from '../../trips/core/plan';
import { useMarkHome } from '../../trips/useCheckIn';
import { useTouch } from '../../trips/useTouch';
import { Section } from '../Section';
import { UserAvatar } from '../UserAvatar';

/**
 * "Right now", first on a trip's page while it is on: where each person is, since when, when they expect to be back, and
 * where their vehicle is. From the evening of someone's last day it asks whether they are home: Mark home safe on each,
 * and one button for all but those past the time they gave, who are asked about one by one. Someone overdue has "I've
 * heard from Sam" instead.
 */
export function RightNow({
  trip,
  me,
  now,
  waiting,
  hideHome = false,
  onCheckIn,
  onHome,
  onHeard,
}: {
  readonly trip: TripDto;
  readonly me: string;
  readonly now: Date;
  /** This user's own line is from a check-in still on the phone (`withWaiting`). */
  readonly waiting: boolean;
  /** `PhoneSaidHome` already asks whether they are home. */
  readonly hideHome?: boolean;
  readonly onCheckIn: () => void;
  /** "I’m home safe": the sheet, on that step. */
  readonly onHome: () => void;
  /** "I’ve heard from Sam", who is overdue: OK and still out, or home safe. */
  readonly onHeard: (person: TripPersonDto) => void;
}): JSX.Element {
  const { touch } = useTouch();
  const [asking, setAsking] = useState<readonly TripPersonDto[] | null>(null);
  const going = trip.people.filter((p) => p.status === 'going');
  const people = [...going.filter((p) => p.user.id === me), ...going.filter((p) => p.user.id !== me)];
  const missing = notHome(trip, me, now);
  const easy = missing.filter((p) => !isPastTime(statusFor(trip, p.user.id), now));
  const mine = statusFor(trip, me);
  return (
    <>
      {mine && isBack(mine.state) && !hideHome && (
        <Paper p="md" radius="md" bg="var(--mantine-primary-color-light)">
          <Group wrap="nowrap" gap="sm" align="flex-start">
            <IconShieldCheck size={22} aria-hidden style={{ flexShrink: 0 }} />
            <Stack gap={4} align="flex-start">
              <Text size="sm" fw={600}>
                {mine.state === 'home' ? 'You’re home safe' : 'You didn’t go'}
              </Text>
              {mine.heard && (
                <Text size="sm">
                  {mine.heard.name} said so at {tripClock(mine.heard.at, now)}.
                </Text>
              )}
              <Button variant="default" size="compact-sm" style={touch} onClick={onCheckIn}>
                {mine.state === 'home' ? 'Not home? Check in' : 'Going after all? Check in'}
              </Button>
            </Stack>
          </Group>
        </Paper>
      )}
      <Section title="Right now">
        <Stack gap="sm" component="ul" m={0} p={0} style={{ listStyle: 'none' }}>
          {people.map((person) => {
            const { user } = person;
            const status = statusFor(trip, user.id);
            const line = personLine(status, now);
            const late = status?.late ?? null;
            const lateFor =
              late === null ? {} : { c: late.told_at === null ? 'var(--mantine-color-text)' : 'red', fw: 600 };
            return (
              <Group
                key={user.id}
                component="li"
                gap="sm"
                justify="space-between"
                align="flex-start"
                aria-label={user.name}
              >
                <Group gap="sm" wrap="nowrap" align="flex-start" style={{ minWidth: 0, flex: '1 1 12rem' }}>
                  <UserAvatar name={user.name} image={user.image} size={36} aria-hidden />
                  <Stack gap={0} style={{ minWidth: 0 }}>
                    <Text size="sm" style={{ overflowWrap: 'anywhere' }}>
                      <Text span inherit fw={600}>
                        {user.id === me ? 'You' : user.name}
                      </Text>
                      {` · ${line.where}`}
                    </Text>
                    {line.when && (
                      <Text size="xs" c="dimmed" {...lateFor}>
                        {line.when}
                      </Text>
                    )}
                    {user.id === me && waiting && (
                      <Text size="xs" fw={600}>
                        Waiting for signal: only this phone knows
                      </Text>
                    )}
                    {status?.received_at && (
                      <Text size="xs" c="dimmed">
                        {noSignalWords(user.id === me ? null : user.name, status.received_at, now)}
                      </Text>
                    )}
                    {line.vehicle && (
                      <Group gap={6} wrap="nowrap">
                        <IconCar size={14} aria-hidden style={{ flexShrink: 0 }} />
                        <Text size="xs" c="dimmed" style={{ overflowWrap: 'anywhere' }}>
                          {line.vehicle}
                        </Text>
                      </Group>
                    )}
                  </Stack>
                </Group>
                {user.id === me && askHome(trip, now) && (
                  <Button variant="default" size="xs" style={touch} onClick={onHome}>
                    I’m home safe
                  </Button>
                )}
                {/* Once the others are told, the panel above has it. */}
                {late?.told_at === null && user.id !== me && (
                  <Button
                    variant="default"
                    size="xs"
                    style={touch}
                    onClick={() => {
                      onHeard(person);
                    }}
                  >
                    I’ve heard from {firstName(user.name)}
                  </Button>
                )}
                {late === null && missing.includes(person) && (
                  <Button
                    variant="default"
                    size="xs"
                    style={touch}
                    aria-label={`Mark home safe: ${user.name}`}
                    onClick={() => {
                      setAsking([person]);
                    }}
                  >
                    Mark home safe
                  </Button>
                )}
              </Group>
            );
          })}
        </Stack>
        {easy.length > 1 && (
          <Group>
            <Button
              variant="light"
              size="sm"
              style={touch}
              onClick={() => {
                setAsking(easy);
              }}
            >
              Mark {easy.length === missing.length ? 'them all' : listNames(easy.map((p) => firstName(p.user.name)))}{' '}
              home safe
            </Button>
          </Group>
        )}
        {phoneIsOff(now) && (
          <Text size="xs" c="dimmed">
            Times are Georgia’s (Eastern).
          </Text>
        )}
      </Section>
      {asking && (
        <MarkHomeModal
          trip={trip}
          people={asking}
          now={now}
          onLeft={setAsking}
          onClose={() => {
            setAsking(null);
          }}
        />
      )}
    </>
  );
}

/** Asked first: a wrong "home safe" is the one mistake that stops others from looking. */
function MarkHomeModal({
  trip,
  people,
  now,
  onLeft,
  onClose,
}: {
  readonly trip: TripDto;
  readonly people: readonly TripPersonDto[];
  readonly now: Date;
  /** Some didn't go: who is left to try again. */
  readonly onLeft: (people: readonly TripPersonDto[]) => void;
  readonly onClose: () => void;
}): JSX.Element {
  const markHome = useMarkHome(trip);
  const { touch } = useTouch();
  const [saving, setSaving] = useState(false);
  const names = listNames(people.map((p) => firstName(p.user.name)));
  const [first] = people;
  const status = first && people.length === 1 ? statusFor(trip, first.user.id) : null;
  const due = status && isPastTime(status, now) && status.back_by ? tripClock(status.back_by, now) : null;
  return (
    <Modal
      opened
      onClose={onClose}
      title={`${people.length === 1 ? 'Is' : 'Are'} ${names} home safe?`}
      centered
      closeButtonProps={{ 'aria-label': 'Close' }}
    >
      <Stack gap="sm">
        <Text size="sm">
          {due ? `${names} was due back by ${due}. ` : ''}
          Only say so if you know, because you saw them or heard from them. It ends the trip for{' '}
          {people.length === 1 ? names : 'them'}.
        </Text>
        <Group justify="flex-end" gap="xs">
          <Button variant="default" style={touch} onClick={onClose}>
            Cancel
          </Button>
          <Button
            style={touch}
            loading={saving}
            onClick={() => {
              setSaving(true);
              void markHome(people).then((left) => {
                setSaving(false);
                if (left.length === 0) onClose();
                else onLeft(left);
              });
            }}
          >
            Yes, home safe
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
