import { Alert, Button, Group, Paper, Stack, Text, Title } from '@mantine/core';
import { IconAlertTriangle, IconCalendarPlus, IconPlus } from '@tabler/icons-react';
import { useMemo, type JSX, type ReactNode } from 'react';
import { areaPageLink } from '../../app/addresses';
import { huntYear } from '../../calendar/free';
import { markSpan } from '../../calendar/conflicts';
import {
  companions,
  conflicts,
  joinableHunts,
  namesLabel,
  seasonSummary,
  type FriendHunt,
} from '../../calendar/highlights';
import { daysSummary } from '../../marks/days';
import { huntOfMark, type HuntMarkDto } from '../../marks/marks';
import { useGoingCalendar } from '../../marks/useGoingCalendar';
import { countLabel, huntTitle } from '../../search/format';
import { useMe } from '../../auth/session';
import { useTrips } from '../../trips/useTrips';
import { AnchorLink } from '../AnchorLink';
import { ButtonLink } from '../ButtonLink';
import type { PlanRequest } from './usePlanSheet';

export interface MySeasonPanelProps {
  readonly season: number;
  /** The user's Going and Interested marks in the hunt year. */
  readonly marks: readonly HuntMarkDto[];
  /** The shown friends' marks in the hunt year. */
  readonly friendHunts: readonly FriendHunt[];
  readonly onPlan: (request: PlanRequest) => void;
}

const byStart = (a: HuntMarkDto, b: HuntMarkDto): number =>
  (markSpan(a)?.[0]?.from ?? '9999').localeCompare(markSpan(b)?.[0]?.from ?? '9999') ||
  a.location_name.localeCompare(b.location_name);

const daysText = (mark: Pick<HuntMarkDto, 'days' | 'start_date' | 'end_date'>): string => {
  const span = markSpan(mark);
  return span ? daysSummary(span, 2) : 'no dates yet';
};

function Block({ title, children }: { readonly title: string; readonly children: ReactNode }): JSX.Element {
  return (
    <section aria-label={title}>
      <Title order={3} size="h6" mb={6}>
        {title}
      </Title>
      <Stack gap={6}>{children}</Stack>
    </section>
  );
}

/** The hunt's area name, linking to its area page (plain text for a hunt without a public land). */
function Place({
  mark,
}: {
  readonly mark: Pick<HuntMarkDto, 'location_name' | 'public_land_id' | 'season_start_year'>;
}): JSX.Element {
  if (mark.public_land_id === null) return <>{mark.location_name}</>;
  return (
    <AnchorLink
      {...areaPageLink(mark.public_land_id, mark.location_name)}
      search={{ season: mark.season_start_year }}
      size="sm"
      underline="always"
    >
      {mark.location_name}
    </AnchorLink>
  );
}

/** A row's button: never shrinks, so its words are never cut short ("Pla"). */
const NO_SHRINK = { flexShrink: 0 } as const;

function Row({ text, action }: { readonly text: ReactNode; readonly action: ReactNode }): JSX.Element {
  return (
    <Group justify="space-between" wrap="nowrap" gap="xs" mih={44}>
      <Text size="sm" style={{ minWidth: 0 }}>
        {text}
      </Text>
      {action}
    </Group>
  );
}

/** The user's trips in the hunt year that aren't over: invites first, then on now and coming up; and New trip. */
function Trips({ season }: { readonly season: number }): JSX.Element {
  const { data } = useTrips();
  const me = useMe().data?.user?.id;
  const year = huntYear(season);
  const trips = data
    ? [...data.invites, ...data.now, ...data.coming].filter((t) => t.from <= year.to && t.to >= year.from)
    : [];
  return (
    <Block title="Trips">
      {trips.map((t) => {
        const link = { to: '/trips/$tripId', params: { tripId: String(t.id) } } as const;
        const others = t.people.filter((p) => p.id !== me);
        const invited = t.status === 'invited';
        return (
          <Row
            key={t.id}
            text={
              <>
                <AnchorLink {...link} size="sm" underline="always">
                  {t.name}
                </AnchorLink>{' '}
                · {daysSummary([t])}
                {invited
                  ? ` · ${t.invited_by ? `${t.invited_by.name} invited you` : 'you’re invited'}`
                  : `${t.hunt_ids.length > 0 ? ` · ${countLabel(t.hunt_ids.length, 'hunt')}` : ''}${
                      others.length > 0 ? ` · w/ ${namesLabel(others)}` : ''
                    }`}
              </>
            }
            action={
              <ButtonLink
                {...link}
                size="compact-sm"
                variant={invited ? 'light' : 'default'}
                aria-label={`${invited ? 'Answer' : 'Open'} ${t.name}`}
                style={NO_SHRINK}
              >
                {invited ? 'Answer' : 'Open'}
              </ButtonLink>
            }
          />
        );
      })}
      <ButtonLink
        to="/trips/new"
        size="compact-sm"
        variant="default"
        leftSection={<IconPlus size={16} aria-hidden />}
        style={{ alignSelf: 'flex-start' }}
      >
        New trip
      </ButtonLink>
    </Block>
  );
}

/**
 * My season, beside My hunts (a tab of its own on phones): the season in numbers, any Going hunts
 * that clash (with "Fix" to change one), the trips, the Going hunts (names linking to their area pages), the
 * Interested ones ("Pick days", to go), and
 * friends' Going hunts the user can join in one step. "Export .ics" at the foot saves every Going
 * hunt as a calendar file (the account menu's file).
 */
export function MySeasonPanel({ season, marks, friendHunts, onPlan }: MySeasonPanelProps): JSX.Element {
  const summary = useMemo(() => seasonSummary(marks, friendHunts), [marks, friendHunts]);
  const clashes = useMemo(() => conflicts(marks), [marks]);
  const going = useMemo(() => marks.filter((m) => m.status === 'going').sort(byStart), [marks]);
  const shortlist = useMemo(() => marks.filter((m) => m.status === 'interested').sort(byStart), [marks]);
  const joinable = useMemo(() => joinableHunts(friendHunts, marks), [friendHunts, marks]);
  const goingCalendar = useGoingCalendar();
  const plan = (mark: HuntMarkDto, extra: Partial<PlanRequest> = {}): void => {
    onPlan({ hunt: huntOfMark(mark, season), mark, ...extra });
  };
  return (
    <Paper withBorder radius="md" p="md" component="aside" aria-label="My season">
      <Stack gap="md">
        <Title order={2} size="h5">
          My season
        </Title>
        <Text size="sm">
          {[
            `${String(summary.going)} going`,
            countLabel(summary.days, 'day'),
            `${String(summary.withFriends)} with friends`,
            `${String(summary.shortlisted)} interested`,
          ].join(' · ')}
        </Text>

        {clashes.map((c) => (
          <Alert
            key={`${String(c.first.hunt_id)}|${String(c.second.hunt_id)}`}
            color="yellow"
            variant="light"
            icon={<IconAlertTriangle size={18} />}
            title={`⚠ Overlap ${daysSummary(c.days, 2)}`}
          >
            <Stack gap={6}>
              <Text size="sm">
                {c.first.location_name} · {huntTitle(c.first)} and {c.second.location_name} · {huntTitle(c.second)}
              </Text>
              <Button
                size="compact-sm"
                variant="default"
                style={{ alignSelf: 'flex-start' }}
                aria-label={`Fix: change ${c.second.location_name}, ${huntTitle(c.second)}`}
                onClick={() => {
                  plan(c.second);
                }}
              >
                Fix
              </Button>
            </Stack>
          </Alert>
        ))}

        <Trips season={season} />

        <Block title="Going">
          {going.length === 0 && (
            <Text size="sm" c="dimmed">
              No Going hunts yet.
            </Text>
          )}
          {going.map((m) => {
            const withFriends = companions(m, friendHunts);
            return (
              <Row
                key={m.hunt_id}
                text={
                  <>
                    ✓ <Place mark={m} /> · {huntTitle(m)} · {daysText(m)}
                    {withFriends.length > 0 ? ` · w/ ${namesLabel(withFriends)}` : ''}
                  </>
                }
                action={
                  <Button
                    size="compact-sm"
                    variant="default"
                    aria-label={`Plan ${m.location_name}, ${huntTitle(m)}`}
                    style={NO_SHRINK}
                    onClick={() => {
                      plan(m);
                    }}
                  >
                    Plan
                  </Button>
                }
              />
            );
          })}
        </Block>

        <Block title="Interested">
          {shortlist.length === 0 && (
            <Text size="sm" c="dimmed">
              Star hunts to shortlist them.
            </Text>
          )}
          {shortlist.map((m) => (
            <Row
              key={m.hunt_id}
              text={
                <>
                  ★ <Place mark={m} /> · {huntTitle(m)} · {daysText(m)}
                </>
              }
              action={
                <Button
                  size="compact-sm"
                  variant="light"
                  aria-label={`Pick days and go: ${m.location_name}, ${huntTitle(m)}`}
                  style={NO_SHRINK}
                  onClick={() => {
                    plan(m, { initialStatus: 'going' });
                  }}
                >
                  Pick days
                </Button>
              }
            />
          ))}
        </Block>

        {joinable.length > 0 && (
          <Block title="Friends’ hunts you can join">
            {joinable.map((t) => (
              <Row
                key={`${t.friend.id}|${String(t.mark.hunt_id)}`}
                text={
                  <>
                    👥 {t.friend.name} · <Place mark={{ ...t.mark, season_start_year: season }} /> · {huntTitle(t.mark)}{' '}
                    · {daysText(t.mark)}
                  </>
                }
                action={
                  <Button
                    size="compact-sm"
                    variant="light"
                    aria-label={`Join ${t.friend.name} at ${t.mark.location_name}, ${huntTitle(t.mark)}`}
                    style={NO_SHRINK}
                    onClick={() => {
                      onPlan({
                        hunt: huntOfMark(t.mark, season),
                        mark: marks.find((m) => m.hunt_id === t.mark.hunt_id) ?? null,
                        initialDays: t.mark.days,
                        initialStatus: 'going',
                      });
                    }}
                  >
                    Join
                  </Button>
                }
              />
            ))}
          </Block>
        )}

        <Group gap="xs" wrap="wrap">
          <Button
            size="compact-sm"
            variant="default"
            leftSection={<IconCalendarPlus size={16} aria-hidden />}
            aria-label="Export .ics: add my Going hunts to my calendar"
            disabled={goingCalendar.going === 0}
            loading={goingCalendar.busy}
            onClick={() => void goingCalendar.download()}
          >
            Export .ics
          </Button>
          <Text size="xs" c="dimmed">
            Your Going hunts, as a file for your phone’s calendar
          </Text>
        </Group>
      </Stack>
    </Paper>
  );
}
