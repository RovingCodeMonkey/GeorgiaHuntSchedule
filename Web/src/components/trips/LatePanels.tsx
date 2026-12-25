import type { TripPersonDto, TripQuestionDto } from '@ga-hunts/api/rpc';
import { firstName, phoneWords, type DueAnswer } from '@ga-hunts/api/trip-events';
import { Anchor, Button, Group, Paper, Stack, Text, Title, VisuallyHidden } from '@mantine/core';
import { IconCar, IconDeviceMobile, IconMapPin, IconPhone, IconPhoneCall, IconUrgent } from '@tabler/icons-react';
import { useId, useState, type JSX, type ReactNode } from 'react';
import { overdueFor, statusFor } from '../../trips/core/checkIn';
import { followersTold } from '../../trips/core/follow';
import { questionWords, searchWords, type Clue } from '../../trips/core/late';
import type { TripDto } from '../../trips/core/plan';
import { useAnswerDue } from '../../trips/useCheckIn';
import { useTouch } from '../../trips/useTouch';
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
  const title = useId();
  const status = statusFor(trip, person.user.id);
  const words = status && searchWords(person, status, trip.plans, now);
  if (!status?.late?.search || !words) return null;
  const first = firstName(person.user.name);
  const { phone } = status.late.search.contact;
  const icon = { size: 20, 'aria-hidden': true } as const;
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
          {words.phoneHome && <ClueRow icon={<IconDeviceMobile {...icon} />} clue={words.phoneHome} />}
          <ClueRow icon={<IconMapPin {...icon} />} clue={words.last} />
          {words.vehicle && <ClueRow icon={<IconCar {...icon} />} clue={words.vehicle} />}
          <ClueRow
            icon={<IconPhone {...icon} />}
            clue={
              phone
                ? { title: `Call or text ${phoneWords(phone)}`, about: 'A text can get through when a call can’t' }
                : { title: `${first} gave no phone number here`, about: null }
            }
          />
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
          {phone && (
            <Button component="a" href={`tel:${phone}`} leftSection={<IconPhoneCall size={18} />} style={touch}>
              Call {first}
            </Button>
          )}
          {phone && (
            <Button component="a" href={`sms:${phone}`} variant="default" style={touch}>
              Text {first}
            </Button>
          )}
          <Button variant="default" style={touch} onClick={onHeard}>
            I’ve heard from {first}
          </Button>
        </Group>
      </Stack>
    </Paper>
  );
}
