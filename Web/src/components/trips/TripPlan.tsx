import { ActionIcon, Badge, Button, Group, Menu, Paper, Stack, Text, Title, UnstyledButton } from '@mantine/core';
import { IconCar, IconDots } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useId, type JSX } from 'react';
import { SEARCH_LINK, areaPageLink } from '../../app/addresses';
import { freeListSearch } from '../../calendar/free';
import { huntTitle } from '../../search/format';
import {
  canBeIn,
  dayButton,
  forEveryone,
  iAmOn,
  isExtraDay,
  isStay,
  namesOf,
  nightsLabel,
  othersOnHunt,
  ownDates,
  pageDays,
  pinName,
  pinWhat,
  stayNights,
  stopLabel,
  stopsOf,
  type Stop,
  type TripDto,
  type TripPlanDto,
} from '../../trips/core/plan';
import { useTouch } from '../../trips/useTouch';
import { AnchorLink } from '../AnchorLink';
import { ButtonLink } from '../ButtonLink';
import { Faces } from './Faces';
import { PinIcon } from './pinIcons';
import classes from './TripPlan.module.css';

/** What the plan's buttons do; the page owns the sheets. */
export interface TripPlanActions {
  readonly onPin: (plan: TripPlanDto) => void;
  readonly onHuntDays: (plan: TripPlanDto) => void;
  readonly onRemoveHunt: (plan: TripPlanDto) => void;
  /** "I'm in" or "Not for me" for a hunt for everyone. */
  readonly onHuntAnswer: (plan: TripPlanDto, on: boolean) => void;
  /** "Pin where you're staying" for a stop's nights. */
  readonly onStay: (stop: Stop) => void;
  /** "Driving home": not staying any night. */
  readonly onNoStay: () => void;
  /** "Add a hike or stop" on an open day. */
  readonly onAddStop: (stop: Stop) => void;
}

/**
 * The day row: All, then each day, with this user's own days outside the trip dashed ("only you"). It filters the map
 * and the plan.
 */
export function DayRow({
  trip,
  day,
  today,
  onDay,
}: {
  readonly trip: Pick<TripDto, 'from' | 'to' | 'me'>;
  readonly day: string | null;
  /** Georgia's day, for the button that says Today. */
  readonly today: string;
  readonly onDay: (day: string | null) => void;
}): JSX.Element {
  const labelId = useId();
  const days = pageDays(trip);
  const all = `All ${String(days.length)} ${days.length === 1 ? 'day' : 'days'}`;
  return (
    <div role="group" aria-labelledby={labelId} className={classes.rail}>
      <span id={labelId} className={classes.hidden}>
        Days
      </span>
      <UnstyledButton
        className={`${classes.railDay} ${day === null ? classes.railActive : ''}`}
        aria-pressed={day === null}
        onClick={() => {
          onDay(null);
        }}
      >
        {all}
      </UnstyledButton>
      {days.map((d) => {
        const { text, name } = dayButton(d, today);
        const extra = isExtraDay(trip, d);
        return (
          <UnstyledButton
            key={d}
            className={`${classes.railDay} ${extra ? classes.railExtra : ''} ${day === d ? classes.railActive : ''}`}
            aria-pressed={day === d}
            aria-label={extra ? `${name}, only you` : name}
            onClick={() => {
              onDay(d);
            }}
          >
            {text}
          </UnstyledButton>
        );
      })}
    </div>
  );
}

/**
 * The plan: days with the same plans grouped into one stop. Inside a stop, Everyone (who is there, the hunts with
 * the pins in their area, then where they sleep), then Own plans ("You · Hunting spot"). With one person on the
 * trip there are no headings. Gaps ask for one thing: a place to stay, or what to do on an open day.
 */
export function TripPlan({
  trip,
  me,
  day,
  today,
  sun,
  actions,
}: {
  readonly trip: TripDto;
  readonly me: string;
  readonly day: string | null;
  readonly today: string;
  /** Sunrise and sunset for the day picked, when known. */
  readonly sun: string | null;
  readonly actions: TripPlanActions;
}): JSX.Element {
  const stops = stopsOf(trip, me, day ?? undefined);
  const going = trip.people.filter((p) => p.status === 'going');
  const alone = going.length <= 1;
  // "Driving home" is for someone with no place to stay on any night: it says they need none.
  const stays = trip.plans.some((p) => isStay(p) && iAmOn(p, me));
  return (
    <Stack gap="md">
      {stops.map((stop) => (
        <StopSection
          key={stop.from}
          trip={trip}
          me={me}
          stop={stop}
          alone={alone}
          canGoHome={!stays}
          oneDay={day !== null}
          today={today}
          sun={day !== null ? sun : null}
          actions={actions}
        />
      ))}
      {trip.private_spots.length > 0 && (
        <Text size="sm" c="dimmed">
          Others have plans of their own
          {trip.private_spots.some((s) => s.area)
            ? `: in ${[...new Set(trip.private_spots.map((s) => s.area).filter((a): a is string => a !== null))].join(', ')}`
            : ''}
          .
        </Text>
      )}
    </Stack>
  );
}

function StopSection({
  trip,
  me,
  stop,
  alone,
  canGoHome,
  oneDay,
  today,
  sun,
  actions,
}: {
  readonly trip: TripDto;
  readonly me: string;
  readonly stop: Stop;
  readonly alone: boolean;
  readonly canGoHome: boolean;
  readonly oneDay: boolean;
  readonly today: string;
  readonly sun: string | null;
  readonly actions: TripPlanActions;
}): JSX.Element {
  const label = stopLabel(stop.from, stop.to);
  const shared = stop.hunts.length + stop.pins.length + stop.stays.length > 0;
  const there = trip.people.filter((p) => stop.there.includes(p.user.id)).map((p) => p.user);
  // Everyone going home on the trip's last day needs no line: it is the trip's end.
  const leaving = alone ? [] : stop.leaving.filter(({ day }) => day !== trip.to);
  const find = freeListSearch({}, { from: stop.from, to: stop.to }, today);
  return (
    <Paper component="section" aria-label={label} withBorder radius="md" p="sm">
      <Stack gap="sm">
        <Stack gap={0}>
          <Group gap="xs">
            <Title order={3} size="h5">
              {label}
            </Title>
            {stop.from === today && stop.to === today && (
              <Badge variant="light" size="sm">
                Today
              </Badge>
            )}
          </Group>
          {sun && (
            <Text size="xs" c="dimmed">
              {sun}
            </Text>
          )}
        </Stack>
        {shared && (
          <Stack gap="xs">
            {!alone && (
              <Group gap="xs">
                <Text size="sm" fw={600}>
                  Everyone
                </Text>
                <Faces people={there} size={22} />
              </Group>
            )}
            {stop.hunts.map(({ plan, pins }) => (
              <Stack key={plan.id} gap={4}>
                <HuntLine trip={trip} me={me} plan={plan} actions={actions} />
                {pins.map((pin) => (
                  <PinLine
                    key={pin.id}
                    trip={trip}
                    me={me}
                    plan={pin}
                    day={oneDay ? stop.from : null}
                    onPin={actions.onPin}
                    indent
                  />
                ))}
              </Stack>
            ))}
            {stop.pins.map((pin) => (
              <PinLine
                key={pin.id}
                trip={trip}
                me={me}
                plan={pin}
                day={oneDay ? stop.from : null}
                onPin={actions.onPin}
              />
            ))}
            {stop.stays.map((pin) => (
              <PinLine
                key={pin.id}
                trip={trip}
                me={me}
                plan={pin}
                day={oneDay ? stop.from : null}
                onPin={actions.onPin}
              />
            ))}
          </Stack>
        )}
        {stop.own.length > 0 && (
          <Stack gap="xs">
            {!alone && (
              <Text size="sm" fw={600}>
                Own plans
              </Text>
            )}
            {stop.own.map((plan) =>
              plan.hunt ? (
                <HuntLine key={plan.id} trip={trip} me={me} plan={plan} actions={actions} />
              ) : (
                <PinLine
                  key={plan.id}
                  trip={trip}
                  me={me}
                  plan={plan}
                  day={oneDay ? stop.from : null}
                  onPin={actions.onPin}
                />
              ),
            )}
          </Stack>
        )}
        {leaving.map(({ day, people }) => (
          <Group key={day} gap="xs" wrap="nowrap" mih={32}>
            <span className={classes.icon} aria-hidden>
              <IconCar size={16} />
            </span>
            <Text size="sm" c="dimmed">
              {namesOf(people, trip.people, me)} · Driving home
              {stop.days.length > 1 ? ` ${dayjs(day).format('ddd, MMM D')}` : ''}
            </Text>
          </Group>
        ))}
        {stop.open && (
          <Paper className={classes.gap} radius="md" p="sm">
            <Stack gap={6}>
              <Text size="sm" fw={600}>
                {stop.days.length === 1 ? 'Open day' : 'Open days'}
              </Text>
              <Text size="sm" c="dimmed">
                Nothing planned yet.
              </Text>
              <Group gap="xs">
                <ButtonLink {...SEARCH_LINK} search={find} variant="light" size="compact-sm">
                  {stop.days.length === 1 ? 'Find hunts for this day' : 'Find hunts for these days'}
                </ButtonLink>
                <Button
                  variant="subtle"
                  size="compact-sm"
                  onClick={() => {
                    actions.onAddStop(stop);
                  }}
                >
                  Add a hike or stop
                </Button>
              </Group>
            </Stack>
          </Paper>
        )}
        {stop.nightsWithoutStay > 0 && (
          <Paper className={classes.gap} radius="md" p="sm">
            <Group justify="space-between" gap="xs">
              <Stack gap={0}>
                <Text size="sm" fw={600}>
                  No place to stay yet
                </Text>
                <Text size="sm" c="dimmed">
                  {nightsLabel(stop.nightsWithoutStay)}
                </Text>
              </Stack>
              <Group gap="xs">
                <Button
                  variant="light"
                  size="compact-sm"
                  onClick={() => {
                    actions.onStay(stop);
                  }}
                >
                  Pin where you’re staying
                </Button>
                {canGoHome && (
                  <Button variant="subtle" size="compact-sm" onClick={actions.onNoStay}>
                    Driving home
                  </Button>
                )}
              </Group>
            </Group>
          </Paper>
        )}
      </Stack>
    </Paper>
  );
}

/**
 * A hunt: its area (a link to the area page), the animal and weapon, others' days when they differ, and ⋯. A hunt for
 * everyone added since this user joined asks once whether they are in; ⋯ changes the answer.
 */
function HuntLine({
  trip,
  me,
  plan,
  actions,
}: {
  readonly trip: TripDto;
  readonly me: string;
  readonly plan: TripPlanDto;
  readonly actions: TripPlanActions;
}): JSX.Element | null {
  const { touch } = useTouch();
  const hunt = plan.hunt;
  if (!hunt) return null;
  const others = othersOnHunt(plan, trip.people, me);
  const canRemove = forEveryone(plan) ? trip.me.role === 'maker' || trip.me.role === 'editor' : plan.added_by === me;
  const place = hunt.location_name;
  const on = iAmOn(plan, me);
  const asked = plan.unanswered.includes(me);
  const canGo = canBeIn(plan, ownDates(trip, trip.me));
  const adder = trip.people.find((p) => p.user.id === plan.added_by && p.user.id !== me);
  const answer = (next: boolean): void => {
    actions.onHuntAnswer(plan, next);
  };
  const line = (
    <Group justify="space-between" wrap="nowrap" gap="xs" align="flex-start">
      <Group gap="xs" wrap="nowrap" align="flex-start" style={{ minWidth: 0 }}>
        <span className={classes.icon} aria-hidden>
          <PinIcon kind="hunt" size={16} />
        </span>
        <Stack gap={0} style={{ minWidth: 0 }}>
          {hunt.public_land_id !== null ? (
            <AnchorLink {...areaPageLink(hunt.public_land_id, hunt.location_name)} fw={600} size="sm">
              {place}
            </AnchorLink>
          ) : (
            <Text fw={600} size="sm">
              {place}
            </Text>
          )}
          <Text size="sm" c="dimmed">
            {huntTitle(hunt)}
            {others ? ` · ${others}` : ''}
            {!on && !asked && forEveryone(plan) ? ' · not for you' : ''}
          </Text>
        </Stack>
      </Group>
      <Menu position="bottom-end" withinPortal>
        <Menu.Target>
          <ActionIcon variant="subtle" color="gray" size={36} aria-label={`More for the hunt at ${place}`}>
            <IconDots size={18} />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          {on && (
            <Menu.Item
              onClick={() => {
                actions.onHuntDays(plan);
              }}
            >
              Change my days
            </Menu.Item>
          )}
          {forEveryone(plan) && (
            <Menu.Item
              disabled={!on && !canGo}
              onClick={() => {
                answer(!on);
              }}
            >
              {on ? 'Not for me' : 'I’m in'}
            </Menu.Item>
          )}
          {canRemove && (
            <Menu.Item
              color="red"
              onClick={() => {
                actions.onRemoveHunt(plan);
              }}
            >
              Take off the trip
            </Menu.Item>
          )}
        </Menu.Dropdown>
      </Menu>
    </Group>
  );
  if (!asked) return line;
  return (
    <Stack gap={6}>
      {line}
      <Group gap="xs" className={classes.indent} role="group" aria-label={`Are you in for ${place}?`}>
        <Text size="sm">
          {adder ? `${namesOf([adder.user.id], trip.people, me)} added this hunt: are you in?` : 'Are you in?'}
          {canGo ? '' : ' It’s outside your dates.'}
        </Text>
        <Button
          size="compact-sm"
          style={touch}
          disabled={!canGo}
          onClick={() => {
            answer(true);
          }}
        >
          I’m in
        </Button>
        <Button
          size="compact-sm"
          variant="default"
          style={touch}
          onClick={() => {
            answer(false);
          }}
        >
          Not for me
        </Button>
      </Group>
    </Stack>
  );
}

/** A pin: its name, then what it is (for everyone) or whose it is ("You · Hunting spot"). A tap opens it. */
function PinLine({
  trip,
  me,
  plan,
  day,
  onPin,
  indent = false,
}: {
  readonly trip: TripDto;
  readonly me: string;
  readonly plan: TripPlanDto;
  readonly day: string | null;
  readonly onPin: (plan: TripPlanDto) => void;
  readonly indent?: boolean;
}): JSX.Element {
  const own = !forEveryone(plan);
  const what = isStay(plan) ? `${pinWhat(plan)} · ${stayNights(trip, plan, day ?? undefined)}` : pinWhat(plan);
  const line = own ? `${namesOf(plan.people, trip.people, me)} · ${what}` : plan.note ? `${what} · ${plan.note}` : what;
  const people = trip.people.filter((p) => plan.people.includes(p.user.id)).map((p) => p.user);
  return (
    <UnstyledButton
      className={`${classes.pinLine} ${indent ? classes.indent : ''}`}
      onClick={() => {
        onPin(plan);
      }}
    >
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
          <span className={classes.icon} aria-hidden>
            <PinIcon kind={plan.kind} size={16} />
          </span>
          <Stack gap={0} style={{ minWidth: 0 }}>
            <Text size="sm" fw={600} lineClamp={1}>
              {pinName(plan)}
            </Text>
            <Text size="sm" c="dimmed" lineClamp={2}>
              {line}
            </Text>
          </Stack>
        </Group>
        {own && people.length > 0 && <Faces people={people} size={22} />}
      </Group>
    </UnstyledButton>
  );
}
