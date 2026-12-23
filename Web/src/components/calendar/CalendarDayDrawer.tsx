import { Button, Drawer, Group, Skeleton, Stack, Text, TextInput, Title, UnstyledButton } from '@mantine/core';
import { IconArrowLeft, IconChevronRight, IconExternalLink, IconSearch } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useMemo, useState, type JSX } from 'react';
import { SEARCH_LINK } from '../../app/addresses';
import type { CalendarSpanDto } from '../../api/client';
import { useCalendarSpans } from '../../api/queries';
import { isPausedWithoutData } from '../../api/queryState';
import { plannedWithin, type FriendHunt } from '../../calendar/highlights';
import { spanCounts, spanKey, spanSearch, spansByAnimal, spanTitle, toCalendarBody } from '../../calendar/spans';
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
import { FriendHuntLine } from './FriendHuntLine';
import type { PlanRequest } from './usePlanSheet';
import { SPAN_PAGE, useSpanHunts } from './useSpanHunts';

/** Above this many hunts on a day, the drawer lists groups (animal and weapon) to open, not hunts. */
const DIRECT_HUNTS = 15;

/** What the drawer shows: a day (an All hunts month's cell, a My hunts day). A week's bars open in place. */
export interface DrawerTarget {
  readonly kind: 'day';
  readonly day: string;
}

export interface CalendarDayDrawerProps {
  readonly target: DrawerTarget | null;
  readonly onClose: () => void;
  /** All hunts (the search's hunts, by group) or My hunts (only the user's and friends' plans). */
  readonly mode: 'all' | 'mine';
  /** The calendar's search, every match (All hunts); null until known. */
  readonly body: ApiSearchBody | null;
  readonly events: CalendarEventFilter | undefined;
  readonly marks: readonly HuntMarkDto[];
  readonly friendHunts: readonly FriendHunt[];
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

const drawerTitle = (target: DrawerTarget): string => dayTitle(target.day);

/**
 * The calendar's day drawer (right on desktop, a bottom sheet on phones): the user's own plans and
 * friends' hunts on the day first, then, in All hunts, the hunts themselves. A busy day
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
      {target && <DrawerBody key={target.day} {...props} target={target} />}
    </Drawer>
  );
}

function DrawerBody(props: CalendarDayDrawerProps & { readonly target: DrawerTarget }): JSX.Element {
  const { target, mode } = props;
  return (
    <Stack gap="md">
      <PinnedPlans {...props} from={target.day} to={target.day} />
      {mode === 'mine' && (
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
      {mode === 'all' && <DayHunts {...props} day={target.day} />}
    </Stack>
  );
}

/** The user's plans and friends' hunts on the day, pinned first. */
function PinnedPlans({
  from,
  to,
  marks,
  friendHunts,
  season,
  onPlan,
}: CalendarDayDrawerProps & {
  readonly from: string;
  readonly to: string;
}): JSX.Element | null {
  const mine = useMemo(() => marks.filter((m) => plannedWithin(m, from, to)), [marks, from, to]);
  const theirs = useMemo(() => friendHunts.filter((t) => plannedWithin(t.mark, from, to)), [friendHunts, from, to]);
  if (mine.length === 0 && theirs.length === 0) return null;
  return (
    <section aria-label="Your plans and friends' hunts">
      <Text size="sm" fw={700} mb={4}>
        Your plans and friends’ hunts
      </Text>
      <Stack gap={6}>
        {mine.map((m) => (
          <Group key={`m${String(m.hunt_id)}`} justify="space-between" wrap="nowrap" gap="xs">
            <Text size="sm">
              {m.status === 'going' ? '✓' : '★'} {MARK_LABELS[m.status]} · {m.location_name} · {huntTitle(m)}
              {m.days ? ` · ${daysSummary(m.days, 2)}` : ''}
            </Text>
            <Button
              size="compact-sm"
              variant="default"
              aria-label={`Plan ${m.location_name}, ${huntTitle(m)}`}
              style={{ flexShrink: 0 }}
              onClick={() => {
                onPlan({ hunt: huntOfMark(m, m.season_start_year), mark: m });
              }}
            >
              Plan
            </Button>
          </Group>
        ))}
        {theirs.map((t) => (
          <FriendHuntLine
            key={`f${t.friend.id}|${String(t.mark.hunt_id)}`}
            friendHunt={t}
            marks={marks}
            season={season}
            onPlan={onPlan}
          />
        ))}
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

/** A busy day's group's hunts (or each kind of a quieter day), ten at a time, with a filter box and the way to the List. */
function SpanHunts({
  body,
  span,
  search,
  heading = false,
}: CalendarDayDrawerProps & { readonly span: CalendarSpanDto; readonly heading?: boolean }): JSX.Element {
  const list = useSpanHunts(body, span, false);
  const { result } = list;
  const data = result.data;
  const remember = useCalendarReturn((s) => s.set);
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
          {...SEARCH_LINK}
          search={withPatch<SearchState>(search, spanSearch(span))}
          size="sm"
          onClick={() => {
            remember(search);
          }}
        >
          Open all in List <IconExternalLink size={14} aria-hidden style={{ verticalAlign: 'middle' }} />
        </AnchorLink>
      </Group>
      {span.hunts > SPAN_PAGE && (
        <TextInput
          size="sm"
          mb="xs"
          aria-label={`Filter ${spanTitle(span)} hunts by area`}
          placeholder="Filter by area"
          leftSection={<IconSearch size={14} />}
          value={list.filter}
          onChange={(e) => {
            list.setFilter(e.currentTarget.value);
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
          {list.hunts.map((hunt) => (
            <HuntCard key={hunt.id} hunt={hunt} searchDates={{ start: span.from, end: span.to }} />
          ))}
          {list.hunts.length === 0 && (
            <Text size="sm" c="dimmed">
              No hunts loaded so far match “{list.filter}”.
            </Text>
          )}
          {list.more && (
            <Button
              variant="default"
              loading={result.isFetching}
              style={{ alignSelf: 'flex-start' }}
              onClick={list.loadMore}
            >
              Load {SPAN_PAGE} more
            </Button>
          )}
        </Stack>
      )}
    </section>
  );
}
