import { Button, Drawer, Group, Skeleton, Stack, Text, TextInput, Title, UnstyledButton } from '@mantine/core';
import { IconArrowLeft, IconChevronRight, IconExternalLink, IconSearch } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useMemo, useState, type JSX } from 'react';
import type { CalendarSpanDto } from '../../api/client';
import { useCalendarSpans, useHuntSearch } from '../../api/queries';
import { isPausedWithoutData } from '../../api/queryState';
import { markSpan } from '../../calendar/conflicts';
import { plannedWithin, type FriendTrip } from '../../calendar/highlights';
import { spanCounts, spanHuntsBody, spanSearch, spansByAnimal, spanTitle, toCalendarBody } from '../../calendar/spans';
import { dayTitle } from '../../calendar/window';
import { daysSummary } from '../../marks/days';
import { huntOfMark, MARK_LABELS, type HuntMarkDto } from '../../marks/marks';
import { countLabel, huntTitle } from '../../search/format';
import type { ApiSearchBody } from '../../search/request';
import type { CalendarEventFilter, SearchState } from '../../search/schema';
import { withPatch } from '../../search/url';
import { useCalendarReturn } from '../../state/calendarReturn';
import { AnchorLink } from '../AnchorLink';
import { OfflineUnavailableState } from '../OfflineUnavailableState';
import { QueryErrorAlert } from '../QueryErrorAlert';
import { HuntCard } from '../results/HuntCard';
import classes from './Calendar.module.css';
import type { PlanRequest } from './usePlanSheet';

/** Above this many hunts on a day, the drawer lists groups (animal and weapon) to open, not hunts. */
const DIRECT_HUNTS = 15;
/** Hunts per page in a group, and per "Load more". */
const PAGE = 10;

/** What the drawer shows: a day (a month cell, a My hunts day) or a bar's days (a week's bar). */
export type DrawerTarget =
  { readonly kind: 'day'; readonly day: string } | { readonly kind: 'bar'; readonly span: CalendarSpanDto };

export interface CalendarDayDrawerProps {
  readonly target: DrawerTarget | null;
  readonly onClose: () => void;
  /** All hunts (the search's hunts, by group) or My hunts (only the user's and friends' plans). */
  readonly mode: 'all' | 'mine';
  /** The calendar's search, every match (All hunts); null until known. */
  readonly body: ApiSearchBody | null;
  readonly events: CalendarEventFilter | undefined;
  readonly marks: readonly HuntMarkDto[];
  readonly trips: readonly FriendTrip[];
  /** The hunt year's season (to plan a friend's hunt). */
  readonly season: number | null;
  /** The animals whose groups come first (big game). */
  readonly primary: ReadonlySet<string>;
  readonly wide: boolean;
  /** The calendar's search: "Open all in List" keeps its filters and remembers the way back. */
  readonly search: SearchState;
  readonly onPlan: (request: PlanRequest) => void;
  /** My hunts: switch to All hunts on that day. */
  readonly onBrowseDay: (day: string) => void;
}

const drawerTitle = (target: DrawerTarget): string =>
  target.kind === 'day'
    ? dayTitle(target.day)
    : `${spanTitle(target.span)} · ${daysSummary([{ from: target.span.from, to: target.span.to }])}`;

/**
 * The calendar's drawer (right on desktop, a bottom sheet on phones): the user's own plans and
 * friends' trips on the day or bar first, then, in All hunts, the hunts themselves. A busy day
 * (over `DIRECT_HUNTS` hunts) lists its groups first ("Deer · Firearms — 65 hunts"), big game
 * first; opening one shows its hunts ten at a time with a filter box, each with its star and Plan
 * button. A quieter day shows its hunts at once. Everything stays on the calendar; "Open all in
 * List" leaves for the List view with the way back remembered.
 */
export function CalendarDayDrawer(props: CalendarDayDrawerProps): JSX.Element {
  const { target, onClose, wide } = props;
  return (
    <Drawer
      opened={target !== null}
      onClose={onClose}
      position={wide ? 'right' : 'bottom'}
      size={wide ? 'lg' : '85%'}
      title={
        target ? (
          <Title order={2} size="h4">
            {drawerTitle(target)}
          </Title>
        ) : null
      }
      styles={{ content: wide ? undefined : { borderTopLeftRadius: 16, borderTopRightRadius: 16 } }}
    >
      {target && (
        <DrawerBody key={target.kind === 'day' ? target.day : spanKey(target.span)} {...props} target={target} />
      )}
    </Drawer>
  );
}

const spanKey = (s: CalendarSpanDto): string =>
  [s.animal, s.weapon_type, s.from, s.to, String(s.opens), String(s.closes)].join('|');

function DrawerBody(props: CalendarDayDrawerProps & { readonly target: DrawerTarget }): JSX.Element {
  const { target, mode } = props;
  const from = target.kind === 'day' ? target.day : target.span.from;
  const to = target.kind === 'day' ? target.day : target.span.to;
  return (
    <Stack gap="md">
      <PinnedPlans {...props} from={from} to={to} />
      {mode === 'mine' && target.kind === 'day' && (
        <Button
          variant="light"
          rightSection={<IconChevronRight size={16} />}
          style={{ alignSelf: 'flex-start' }}
          onClick={() => {
            props.onBrowseDay(target.day);
          }}
        >
          Browse available hunts on {dayjs(target.day).format('MMM D')}
        </Button>
      )}
      {mode === 'all' && target.kind === 'day' && <DayHunts {...props} day={target.day} />}
      {mode === 'all' && target.kind === 'bar' && <SpanHunts {...props} span={target.span} />}
    </Stack>
  );
}

/** The user's plans and friends' trips on the days, pinned first. */
function PinnedPlans({
  from,
  to,
  marks,
  trips,
  target,
  season,
  onPlan,
}: CalendarDayDrawerProps & {
  readonly from: string;
  readonly to: string;
  readonly target: DrawerTarget;
}): JSX.Element | null {
  const span = target.kind === 'bar' ? target.span : null;
  const mine = useMemo(() => marks.filter((m) => plannedWithin(m, from, to)), [marks, from, to]);
  const theirs = useMemo(() => trips.filter((t) => plannedWithin(t.mark, from, to)), [trips, from, to]);
  // A bar's drawer pins only plans on its own hunts' kind (its animal and weapon).
  const keep = (m: { readonly animal: string; readonly weapon_type: string }): boolean =>
    span === null ||
    ((span.group === null ? m.animal === span.animal : span.animals.includes(m.animal)) &&
      m.weapon_type === span.weapon_type);
  const shownMine = mine.filter(keep);
  const shownTheirs = theirs.filter((t) => keep(t.mark));
  if (shownMine.length === 0 && shownTheirs.length === 0) return null;
  const going = new Set(marks.filter((m) => m.status === 'going').map((m) => m.hunt_id));
  return (
    <section aria-label="Your plans and friends' trips">
      <Text size="sm" fw={700} mb={4}>
        Your plans and friends’ trips
      </Text>
      <Stack gap={6}>
        {shownMine.map((m) => (
          <Group key={`m${String(m.hunt_id)}`} justify="space-between" wrap="nowrap" gap="xs">
            <Text size="sm">
              {m.status === 'going' ? '✓' : '★'} {MARK_LABELS[m.status]} · {m.location_name} · {huntTitle(m)}
              {m.days ? ` · ${daysSummary(m.days, 2)}` : ''}
            </Text>
            <Button
              size="compact-sm"
              variant="default"
              aria-label={`Plan ${m.location_name}, ${huntTitle(m)}`}
              onClick={() => {
                onPlan({ hunt: huntOfMark(m, m.season_start_year), mark: m });
              }}
            >
              Plan
            </Button>
          </Group>
        ))}
        {shownTheirs.map((t) => {
          const days = markSpan(t.mark);
          return (
            <Group key={`f${t.friend.id}|${String(t.mark.hunt_id)}`} justify="space-between" wrap="nowrap" gap="xs">
              <Text size="sm">
                👥 {t.friend.name} · {MARK_LABELS[t.mark.status]} · {t.mark.location_name} · {huntTitle(t.mark)}
                {t.mark.days ? ` · ${daysSummary(t.mark.days, 2)}` : ''}
              </Text>
              {t.mark.status === 'going' && !going.has(t.mark.hunt_id) && season !== null && days !== null && (
                <Button
                  size="compact-sm"
                  variant="light"
                  aria-label={`Join ${t.friend.name} at ${t.mark.location_name}, ${huntTitle(t.mark)}`}
                  onClick={() => {
                    const own = marks.find((m) => m.hunt_id === t.mark.hunt_id) ?? null;
                    onPlan({
                      hunt: huntOfMark(t.mark, season),
                      mark: own,
                      initialDays: t.mark.days,
                      initialStatus: 'going',
                    });
                  }}
                >
                  Join
                </Button>
              )}
            </Group>
          );
        })}
      </Stack>
    </section>
  );
}

/** A day's hunts in All hunts: groups when busy, else the hunts at once. */
function DayHunts(props: CalendarDayDrawerProps & { readonly day: string }): JSX.Element {
  const { body, day, events, primary } = props;
  const calendarBody = useMemo(() => (body ? toCalendarBody(body, { from: day, to: day }) : null), [body, day]);
  const result = useCalendarSpans(calendarBody);
  const [open, setOpen] = useState<CalendarSpanDto | null>(null);
  const spans = useMemo(() => {
    const kept = spansByAnimal(result.data?.spans ?? [], events).flatMap((s) => s.spans);
    const first = (s: CalendarSpanDto): number => (primary.has(s.animal) ? 0 : 1);
    return kept.sort((a, b) => first(a) - first(b) || b.hunts - a.hunts);
  }, [result.data, events, primary]);
  if (isPausedWithoutData(result)) {
    return (
      <OfflineUnavailableState
        onRetry={() => {
          void result.refetch();
        }}
      />
    );
  }
  if (result.error) {
    return (
      <QueryErrorAlert
        title="Could not load this day's hunts"
        error={result.error}
        onRetry={() => {
          void result.refetch();
        }}
      />
    );
  }
  if (!result.data) return <Skeleton height={200} radius="md" aria-busy />;
  if (spans.length === 0) {
    return (
      <Text size="sm" c="dimmed">
        {events === 'open'
          ? 'Nothing opens this day.'
          : events === 'close'
            ? 'Nothing closes this day.'
            : 'No matching hunts open this day.'}
      </Text>
    );
  }
  if (open) {
    return (
      <Stack gap="sm">
        <Button
          variant="subtle"
          size="compact-sm"
          leftSection={<IconArrowLeft size={14} />}
          style={{ alignSelf: 'flex-start' }}
          onClick={() => {
            setOpen(null);
          }}
        >
          All of {dayjs(day).format('MMM D')}
        </Button>
        <SpanHunts {...props} span={open} />
      </Stack>
    );
  }
  const { hunts } = spanCounts(spans);
  if (hunts <= DIRECT_HUNTS) {
    return (
      <Stack gap="lg">
        {spans.map((s) => (
          <SpanHunts key={spanKey(s)} {...props} span={s} heading />
        ))}
      </Stack>
    );
  }
  return (
    <section aria-label="Hunts by kind">
      <Text size="sm" c="dimmed" mb="xs">
        {countLabel(hunts, 'hunt')} {events === 'open' ? 'open' : events === 'close' ? 'close' : 'are open'} this day.
        Pick a kind to see its hunts.
      </Text>
      <Stack gap={4}>
        {spans.map((s) => (
          <UnstyledButton
            key={spanKey(s)}
            className={classes.groupRow}
            onClick={() => {
              setOpen(s);
            }}
          >
            <Text size="sm">
              <strong>{spanTitle(s)}</strong> — {countLabel(s.hunts, 'hunt')} · {countLabel(s.areas, 'area')}
              {s.opens ? ' · opens' : ''}
              {s.closes ? ' · closes' : ''}
            </Text>
            <IconChevronRight size={16} aria-hidden />
          </UnstyledButton>
        ))}
      </Stack>
    </section>
  );
}

/** A bar's (or a day's group's) hunts, ten at a time, with a filter box and the way to the List. */
function SpanHunts({
  body,
  span,
  search,
  heading = false,
}: CalendarDayDrawerProps & { readonly span: CalendarSpanDto; readonly heading?: boolean }): JSX.Element {
  const [limit, setLimit] = useState(PAGE);
  const [filter, setFilter] = useState('');
  const remember = useCalendarReturn((s) => s.set);
  const huntsBody = useMemo(() => (body ? spanHuntsBody(body, span, limit) : null), [body, span, limit]);
  const result = useHuntSearch(huntsBody);
  const data = result.data;
  const needle = filter.trim().toLowerCase();
  const shown = (data?.hunts ?? []).filter((h) => needle === '' || h.location_name.toLowerCase().includes(needle));
  const pageCount = data ? (data.clusters?.length ?? data.hunts.length) : 0;
  const more = data !== undefined && data.total > data.offset + pageCount;
  return (
    <section aria-label={`${spanTitle(span)} hunts`}>
      <Group justify="space-between" gap="xs" mb="xs">
        {heading ? (
          <Text size="sm" fw={700}>
            {spanTitle(span)} — {countLabel(span.hunts, 'hunt')}
          </Text>
        ) : (
          <Text size="sm" c="dimmed">
            {countLabel(span.hunts, 'hunt')} at {countLabel(span.areas, 'area')}
          </Text>
        )}
        <AnchorLink
          to="/"
          search={withPatch<SearchState>(search, spanSearch(span))}
          size="sm"
          onClick={() => {
            remember(search);
          }}
        >
          Open all in List <IconExternalLink size={14} aria-hidden style={{ verticalAlign: 'middle' }} />
        </AnchorLink>
      </Group>
      {span.hunts > PAGE && (
        <TextInput
          size="sm"
          mb="xs"
          aria-label={`Filter ${spanTitle(span)} hunts by area`}
          placeholder="Filter by area"
          leftSection={<IconSearch size={14} />}
          value={filter}
          onChange={(e) => {
            setFilter(e.currentTarget.value);
          }}
        />
      )}
      {isPausedWithoutData(result) ? (
        <OfflineUnavailableState
          onRetry={() => {
            void result.refetch();
          }}
        />
      ) : result.error ? (
        <QueryErrorAlert
          title="Could not load these hunts"
          error={result.error}
          onRetry={() => {
            void result.refetch();
          }}
        />
      ) : !data ? (
        <Skeleton height={160} radius="md" aria-busy />
      ) : (
        <Stack gap="sm">
          {shown.map((hunt) => (
            <HuntCard key={hunt.id} hunt={hunt} searchDates={{ start: span.from, end: span.to }} />
          ))}
          {shown.length === 0 && (
            <Text size="sm" c="dimmed">
              No hunts loaded so far match “{filter}”.
            </Text>
          )}
          {more && (
            <Button
              variant="default"
              loading={result.isFetching}
              style={{ alignSelf: 'flex-start' }}
              onClick={() => {
                setLimit((n) => n + PAGE);
              }}
            >
              Load {PAGE} more
            </Button>
          )}
        </Stack>
      )}
    </section>
  );
}
