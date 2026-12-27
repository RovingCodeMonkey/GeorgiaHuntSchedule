import type { TripPersonDto, TripQuestionDto } from '@ga-hunts/api/rpc';
import { firstName, phoneWords, tripClock, type DueAnswer } from '@ga-hunts/api/trip-events';
import { Anchor, Button, Group, Paper, Stack, Text, Title, VisuallyHidden } from '@mantine/core';
import { IconBroadcast, IconCar, IconEye, IconMapPin, IconPhone, IconPhoneCall, IconUrgent } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState, type JSX, type ReactNode } from 'react';
import { api, unwrap } from '../../api/client';
import { overdueFor, statusFor } from '../../trips/core/checkIn';
import { followersTold } from '../../trips/core/follow';
import { questionWords, searchWords, type Clue } from '../../trips/core/late';
import type { TripDto } from '../../trips/core/plan';
import { useAnswerDue } from '../../trips/useCheckIn';
import { useTouch } from '../../trips/useTouch';
import { TRIP_KEY } from '../../trips/useTrips';
import { AskSheet } from './AskSheet';
import classes from './LatePanels.module.css';

/** "If you need help, call 911." The site can't, and says so beside every question. */
export function CallForHelp(): JSX.Element {
  return (
    <Text size="sm">
      If you need help, call{' '}
      <Anchor href="tel:911" inherit fw={600}>
        911
      </Anchor>
      . This site can’t call for you.
    </Text>
  );
}

/** The answers to "Are you back?", for the trip's page and for the page an email's button opens. */
export function AnswerButtons({
  back,
  later,
  notGoing,
  busy,
  onAnswer,
}: {
  readonly back: string;
  readonly later: string;
  /** They never checked in, so they may not have left. */
  readonly notGoing: boolean;
  /** The answer on its way. */
  readonly busy: DueAnswer | null;
  readonly onAnswer: (answer: DueAnswer) => void;
}): JSX.Element {
  const button = (answer: DueAnswer, label: string, variant: 'filled' | 'default'): JSX.Element => (
    <Button
      variant={variant}
      className={classes.answer}
      loading={busy === answer}
      disabled={busy !== null && busy !== answer}
      onClick={() => {
        onAnswer(answer);
      }}
    >
      {label}
    </Button>
  );
  return (
    <Group gap="xs">
      {button('back', back, 'filled')}
      {button('later', later, 'default')}
      {notGoing && button('not_going', 'I didn’t go', 'default')}
    </Group>
  );
}

/** What the site is asking this user, first on the trip's page until they answer. */
export function QuestionPanel({
  trip,
  question,
  now,
}: {
  readonly trip: TripDto;
  readonly question: TripQuestionDto;
  readonly now: Date;
}): JSX.Element {
  const answer = useAnswerDue(trip);
  const [busy, setBusy] = useState<DueAnswer | null>(null);
  const title = useId();
  const others = [
    ...trip.people
      .filter((p) => p.status === 'going' && p.user.id !== trip.me.user.id)
      .map((p) => firstName(p.user.name)),
    ...followersTold(trip),
  ];
  const words = questionWords(question, trip.plans, others, now);
  return (
    <Paper
      component="section"
      aria-labelledby={title}
      withBorder
      radius="md"
      p="md"
      className={question.step === 3 ? classes.told : classes.question}
    >
      <Stack gap="sm">
        <Stack gap={4}>
          {/* Said once at each step: the panel is drawn anew for it. */}
          <div role="alert">
            <Title id={title} order={2} size="h4">
              {words.title}
            </Title>
          </div>
          <Text size="sm">{words.text}</Text>
        </Stack>
        <AnswerButtons
          back={words.back}
          later={words.later}
          notGoing={question.can_say_not_going}
          busy={busy}
          onAnswer={(a) => {
            setBusy(a);
            void answer(a).then(() => {
              setBusy(null);
            });
          }}
        />
        <CallForHelp />
      </Stack>
    </Paper>
  );
}

function ClueRow({ icon, clue }: { readonly icon: ReactNode; readonly clue: Clue }): JSX.Element {
  return (
    <li className={classes.clue}>
      {icon}
      <Stack gap={0} style={{ minWidth: 0 }}>
        <Text size="sm" fw={600} style={{ overflowWrap: 'anywhere' }}>
          {clue.title}
        </Text>
        {clue.about && (
          <Text size="sm" style={{ overflowWrap: 'anywhere' }}>
            {clue.about}
          </Text>
        )}
      </Stack>
    </li>
  );
}

/** Someone is 3 hours overdue: where they were last, what they drive, how to reach them, and what to tell 911. */
export function MissingPanel({
  trip,
  person,
  now,
  onHeard,
}: {
  readonly trip: TripDto;
  readonly person: TripPersonDto;
  readonly now: Date;
  readonly onHeard: () => void;
}): JSX.Element | null {
  const { touch } = useTouch();
  const queryClient = useQueryClient();
  const title = useId();
  const [askOpen, setAskOpen] = useState(false);
  const status = statusFor(trip, person.user.id);
  const words = status && searchWords(person, status, trip.plans, now);
  if (!status?.late?.search || !words) return null;
  const first = firstName(person.user.name);
  const { nearby_ask: nearbyAsk, sightings, can_ask_nearby: canAsk } = status.late.search;
  const icon = { size: 20, 'aria-hidden': true } as const;
  const { phone: phoneNumber } = status.late.search.contact;
  return (
    <Paper component="section" aria-labelledby={title} withBorder radius="md" p="md" className={classes.told}>
      <Stack gap="sm">
        {/* Said once, however many hours the heading counts. */}
        <VisuallyHidden role="alert">{first} is overdue. What to do is on this page.</VisuallyHidden>
        <Stack gap={4}>
          <Title id={title} order={2} size="h4">
            {first} is {overdueFor(status.late, now)} overdue
          </Title>
          <Text size="sm">{words.said} No signal is the usual reason, so start here:</Text>
        </Stack>
        <Stack gap="xs" component="ul" m={0} p={0} style={{ listStyle: 'none' }}>
          <ClueRow icon={<IconMapPin {...icon} />} clue={words.last} />
          {words.vehicle && <ClueRow icon={<IconCar {...icon} />} clue={words.vehicle} />}
          <ClueRow
            icon={<IconPhone {...icon} />}
            clue={
              phoneNumber
                ? {
                    title: `Call or text ${phoneWords(phoneNumber)}`,
                    about: 'A text can get through when a call can’t',
                  }
                : { title: `${first} gave no phone number here`, about: null }
            }
          />
          {sightings.map((sg) => (
            <ClueRow
              key={sg.id}
              icon={<IconEye {...icon} />}
              clue={{
                title: `${sg.who || 'Another hunter'} saw ${sg.saw === 'person' ? first : 'the vehicle'}${sg.place_words ? ` at ${sg.place_words}` : ''}`,
                about: `${tripClock(sg.at, now)}${sg.note ? ` · ${sg.note}` : ''}`,
              }}
            />
          ))}
          {nearbyAsk?.status === 'open' && (
            <ClueRow
              icon={<IconBroadcast {...icon} />}
              clue={{
                title: `Asked ${String(nearbyAsk.recipient_count)} opted-in ${nearbyAsk.recipient_count === 1 ? 'hunter' : 'hunters'} nearby`,
                about: `${String(nearbyAsk.answered_count)} answered · ${String(nearbyAsk.sighting_count)} ${nearbyAsk.sighting_count === 1 ? 'sighting' : 'sightings'}`,
              }}
            />
          )}
          <li className={classes.clue}>
            <IconUrgent {...icon} />
            <Text size="sm">
              Can’t find {first}? Call{' '}
              <Anchor href="tel:911" inherit fw={600}>
                911
              </Anchor>{' '}
              and{' '}
              {words.where ? (
                <>
                  say it’s for <strong>{words.where}</strong>
                </>
              ) : (
                `tell them where ${first} was going`
              )}
              . Don’t wait for morning.
            </Text>
          </li>
        </Stack>
        <Group gap="xs">
          {phoneNumber && (
            <Button component="a" href={`tel:${phoneNumber}`} leftSection={<IconPhoneCall size={18} />} style={touch}>
              Call {first}
            </Button>
          )}
          {phoneNumber && (
            <Button component="a" href={`sms:${phoneNumber}`} variant="default" style={touch}>
              Text {first}
            </Button>
          )}
          <Button variant="default" style={touch} onClick={onHeard}>
            I’ve heard from {first}
          </Button>
          {trip.nearby_asks_enabled && canAsk && !nearbyAsk && (
            <Button
              variant="default"
              leftSection={<IconBroadcast size={18} />}
              style={touch}
              onClick={() => {
                setAskOpen(true);
              }}
            >
              Ask other groups
            </Button>
          )}
        </Group>
      </Stack>
      {askOpen && (
        <AskSheet
          firstName={first}
          loadPreview={() =>
            unwrap(
              api.trips[':tripId'].people[':userId'].ask.$get({
                param: { tripId: String(trip.id), userId: person.user.id },
              }),
            )
          }
          sendAsk={() =>
            unwrap(
              api.trips[':tripId'].people[':userId'].ask.$post({
                param: { tripId: String(trip.id), userId: person.user.id },
              }),
            )
          }
          onSent={() => {
            void queryClient.invalidateQueries({ queryKey: [...TRIP_KEY, trip.id] });
            setAskOpen(false);
          }}
          onClose={() => {
            setAskOpen(false);
          }}
        />
      )}
    </Paper>
  );
}
