import { Button, Group, Skeleton, Stack, Text, TextInput } from '@mantine/core';
import { IconExternalLink, IconSearch } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useMemo, type JSX } from 'react';
import { SEARCH_LINK, areaPageLink } from '../../app/addresses';
import type { CalendarSpanDto, HuntDto } from '../../api/client';
import { isPausedWithoutData } from '../../api/queryState';
import { inSpan, plannedWithin, type SpanHighlight } from '../../calendar/highlights';
import { spanSearch, spanTitle } from '../../calendar/spans';
import { useMarkLookup } from '../../marks/useMarks';
import { lastSeasonLabel } from '../../harvest/labels';
import { noticePlaceOf } from '../../notices/notices';
import { countLabel, milesLabel } from '../../search/format';
import type { ApiSearchBody } from '../../search/request';
import type { SearchState } from '../../search/schema';
import { withPatch } from '../../search/url';
import { useCalendarReturn } from '../../state/calendarReturn';
import { AnchorLink } from '../AnchorLink';
import { CorpsLine } from '../corps/CorpsProject';
import { FriendBubbles } from '../friends/FriendBubbles';
import { MarkButton } from '../marks/MarkButton';
import { NoticeBadges } from '../notices/NoticeBadges';
import { OfflineUnavailableState } from '../OfflineUnavailableState';
import { QueryErrorAlert } from '../QueryErrorAlert';
import { LandChangeBadge } from '../results/LandChangeBadge';
import classes from './Calendar.module.css';
import { FriendHuntLine } from './FriendHuntLine';
import type { CalendarPlans } from './useCalendarPlans';
import type { PlanRequest } from './usePlanSheet';
import { SPAN_PAGE, useSpanHunts } from './useSpanHunts';

export interface SpanHuntRowsProps {
  /** The region's id (the bar's `aria-controls`). */
  readonly id: string;
  readonly span: CalendarSpanDto;
  /** The calendar's search, every match; null until known. */
  readonly body: ApiSearchBody | null;
  /** The calendar's search: "Open all in List" keeps its filters and remembers the way back. */
  readonly search: SearchState;
  readonly wide: boolean;
  readonly plans: CalendarPlans;
  readonly highlight: SpanHighlight | null;
  readonly season: number | null;
  readonly onPlan: (request: PlanRequest) => void;
}

const shortDate = (day: string): string => dayjs(day).format('MMM D');

/** Where the hunt is: "12 mi · Bartow, Cherokee" (the distance only with a location set). */
function whereLabel(hunt: Pick<HuntDto, 'distance_miles' | 'counties'>): string {
  return [milesLabel(hunt.distance_miles), hunt.counties.join(', ')].filter(Boolean).join(' · ');
}

/**
 * A bar's hunts, opened in place under it: slim rows (the area's name linking to its page, where,
 * until when, last season, then the star and Plan), the user's own marked hunts first, ten at a time
 * with "Show 10 more", a filter by area over ten hunts, and "Open all in List". A shown friend's
 * Going hunt on the bar keeps its line with Join above the rows. Closures and other notices stay on
 * each row, and so does a Corps permit line: the row is small, but nothing that stops a hunt is lost.
 */
export function SpanHuntRows({
  id,
  span,
  body,
  search,
  wide,
  plans,
  highlight,
  season,
  onPlan,
}: SpanHuntRowsProps): JSX.Element {
  const ownFirst = plans.signedIn && highlight !== null && (highlight.going || highlight.interested);
  const list = useSpanHunts(body, span, ownFirst);
  const { result } = list;
  const remember = useCalendarReturn((s) => s.set);
  const friendHunts = useMemo(
    () =>
      plans.friendHunts.filter(
        (t) => t.mark.status === 'going' && inSpan(span, t.mark) && plannedWithin(t.mark, span.from, span.to),
      ),
    [plans.friendHunts, span],
  );
  const title = spanTitle(span);
  return (
    <div id={id} role="region" aria-label={`${title} hunts`} className={classes.spanRows}>
      {friendHunts.length > 0 && (
        <Stack gap={4} className={classes.spanFriends}>
          {friendHunts.map((t) => (
            <FriendHuntLine
              key={`${t.friend.id}|${String(t.mark.hunt_id)}`}
              friendHunt={t}
              marks={plans.marks}
              season={season}
              onPlan={onPlan}
            />
          ))}
        </Stack>
      )}
      <Group justify="space-between" gap="xs" className={classes.spanRowsHead}>
        {span.hunts > SPAN_PAGE ? (
          <TextInput
            size="sm"
            aria-label={`Filter ${title} hunts by area`}
            placeholder="Filter by area"
            leftSection={<IconSearch size={14} />}
            value={list.filter}
            onChange={(e) => {
              list.setFilter(e.currentTarget.value);
            }}
            style={{ flex: '0 1 16rem' }}
          />
        ) : (
          <Text size="sm" c="dimmed">
            {countLabel(span.hunts, 'hunt')} at {countLabel(span.areas, 'area')}
          </Text>
        )}
        <AnchorLink
          {...SEARCH_LINK}
          search={withPatch<SearchState>(search, spanSearch(span))}
          size="sm"
          fw={600}
          onClick={() => {
            remember(search);
          }}
        >
          Open all in List <IconExternalLink size={14} aria-hidden style={{ verticalAlign: 'middle' }} />
        </AnchorLink>
      </Group>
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
      ) : !result.data ? (
        <Skeleton height={120} radius="md" aria-busy />
      ) : (
        <>
          <ul className={classes.huntRows}>
            {list.hunts.map((hunt) => (
              <HuntRow key={hunt.id} hunt={hunt} wide={wide} />
            ))}
          </ul>
          {list.hunts.length === 0 && (
            <Text size="sm" c="dimmed" px="sm" py="xs">
              No hunts loaded so far match “{list.filter}”.
            </Text>
          )}
          {list.more && (
            <Button variant="subtle" loading={result.isFetching} className={classes.showMore} onClick={list.loadMore}>
              Show {SPAN_PAGE} more of {span.hunts.toLocaleString()}
            </Button>
          )}
        </>
      )}
    </div>
  );
}

/** One hunt of an opened bar. */
function HuntRow({ hunt, wide }: { readonly hunt: HuntDto; readonly wide: boolean }): JSX.Element {
  const marks = useMarkLookup();
  const where = whereLabel(hunt);
  const until = hunt.end_date ? `until ${shortDate(hunt.end_date)}` : null;
  const last = lastSeasonLabel(hunt);
  // A Corps lake's line only when its permit is needed (everywhere or in some areas).
  const needed = hunt.corps?.permit.needed;
  const permit = hunt.corps && (needed === 'yes' || needed === 'some') ? hunt.corps : null;
  const name =
    hunt.public_land_id !== null ? (
      <AnchorLink
        {...areaPageLink(hunt.public_land_id, hunt.location_name)}
        search={{ season: hunt.season_start_year }}
        fw={600}
        size="sm"
      >
        {hunt.location_name}
      </AnchorLink>
    ) : (
      <Text span fw={600} size="sm">
        {hunt.location_name}
      </Text>
    );
  const badges = (
    <>
      <LandChangeBadge change={hunt.land_change} />
      <NoticeBadges notices={hunt.notices} place={noticePlaceOf(hunt.location_type)} />
    </>
  );
  const actions = marks.canMark && (
    <Group gap="xs" wrap="nowrap" className={classes.huntActions}>
      <FriendBubbles hunt={hunt} />
      <MarkButton hunt={hunt} mark={marks.markOf(hunt.id)} />
    </Group>
  );
  if (wide) {
    return (
      <li className={classes.huntRow}>
        <span className={classes.huntName}>
          {name}
          {badges}
        </span>
        <Text size="sm" c="dimmed" truncate>
          {where}
        </Text>
        <Text size="sm">{until}</Text>
        <Text size="sm" c="dimmed">
          {last ? `${last} last season` : ''}
        </Text>
        {actions || <span />}
        {permit && (
          <div className={classes.huntRowLine}>
            <CorpsLine corps={permit} />
          </div>
        )}
      </li>
    );
  }
  return (
    <li className={classes.huntRow}>
      <div className={classes.huntMain}>
        <span className={classes.huntName}>
          {name}
          {badges}
        </span>
        <Text size="xs" c="dimmed">
          {[until, where].filter(Boolean).join(' · ')}
        </Text>
        {permit && <CorpsLine corps={permit} />}
      </div>
      {actions}
    </li>
  );
}
