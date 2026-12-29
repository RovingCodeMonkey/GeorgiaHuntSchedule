/**
 * What the site shows while no public-land season is open: the front page (`SeasonFront`, in the results' place) and
 * the calendar under an empty week or month (`SeasonBars`). Loaded only then. The year at a glance comes from
 * GET /api/hunts/season-overview, which is the same on every day: what depends on today is worked out here.
 */
import { huntYearLabel } from '@ga-hunts/api/addresses';
import type { OffSeason } from '@ga-hunts/api/season-phase';
import { beforeText, endedText, seasonHeading } from '@ga-hunts/api/season-words';
import { Anchor, Badge, Group, Paper, Skeleton, Stack, Text, Title, VisuallyHidden } from '@mantine/core';
import {
  IconCalendarEvent,
  IconChartBar,
  IconChevronRight,
  IconExternalLink,
  IconListDetails,
  IconMap2,
  IconPaw,
} from '@tabler/icons-react';
import dayjs from 'dayjs';
import type { JSX, ReactNode } from 'react';
import { HARVEST_LINK, SEARCH_LINK, SEASONS_LINK, STATE_NAME } from '../../app/addresses';
import type { SeasonOverviewDto, SeasonOverviewRowDto } from '../../api/client';
import { useAllFilterOptions, useSeasonOverview } from '../../api/queries';
import { isPausedWithoutData } from '../../api/queryState';
import { monthTicks, positionOf, timelineWindow, todayAt } from '../../area/timeline';
import { countLabel, dateRangeLabel, daysLabel } from '../../search/format';
import { quickFilterSearch } from '../../search/quickFilters';
import type { SearchState } from '../../search/schema';
import { barMeaning, countdown, openingLine, opensLabel, overviewOrder } from '../../search/seasonOverview';
import { noteUserSearchChange } from '../../search/useSavedSearch';
import { clearCalendarReturn } from '../../state/calendarReturn';
import { countUse } from '../../stats/count';
import { AnchorLink } from '../AnchorLink';
import { ButtonLink } from '../ButtonLink';
import { ANIMAL_ICONS } from '../icons/AnimalIcons';
import { OfficialNote } from '../OfficialNote';
import { OfflineUnavailableState } from '../OfflineUnavailableState';
import { QueryErrorAlert } from '../QueryErrorAlert';
import classes from './Overview.module.css';

interface PhaseProps {
  readonly phase: OffSeason;
  /** The user's date (YYYY-MM-DD). */
  readonly today: string;
}

/** The front page: the heading, a row for each header button, and where to go from here. */
export function SeasonFront({
  phase,
  today,
  view,
  mapLink,
}: PhaseProps & {
  /** The view in the URL, which the links keep. */
  readonly view: SearchState['view'];
  /** Offer the map: none is beside the list. */
  readonly mapLink: boolean;
}): JSX.Element {
  const options = useAllFilterOptions().data;
  const season = options?.latestDates?.season;
  return (
    <Stack gap="md">
      <WithOverview phase={phase} today={today}>
        {(overview) => (
          <Paper withBorder radius="md" className={classes.card}>
            <CardHead
              title={phase === 'ended' ? 'When each season was' : 'What opens first'}
              badge={phase === 'ended' ? `Last season · ${huntYearLabel(overview.dates.season)}` : null}
            />
            {overviewOrder(overview.rows, phase).map((row) => (
              <FrontRow key={row.key} row={row} phase={phase} today={today} view={view} />
            ))}
          </Paper>
        )}
      </WithOverview>
      <Stack gap="xs" component="section" aria-label="Plan ahead">
        <Text fw={600} size="sm">
          {phase === 'ended' ? 'Plan ahead with last season' : 'Plan ahead'}
        </Text>
        <Group gap="xs">
          <ButtonLink
            {...SEARCH_LINK}
            search={{ ...(view ? { view } : {}), when: 'any' }}
            variant="light"
            leftSection={<IconListDetails size={16} />}
            onClick={noteUserSearchChange}
          >
            {phase === 'ended'
              ? 'All of last season’s hunts'
              : `All ${season === undefined ? '' : `${huntYearLabel(season)} `}hunts`}
          </ButtonLink>
          <ButtonLink
            {...SEARCH_LINK}
            search={{ view: 'calendar' }}
            variant="default"
            leftSection={<IconCalendarEvent size={16} />}
          >
            Calendar
          </ButtonLink>
          <ButtonLink {...SEASONS_LINK} variant="default" leftSection={<IconPaw size={16} />}>
            Seasons by animal
          </ButtonLink>
          <ButtonLink {...HARVEST_LINK} variant="default" leftSection={<IconChartBar size={16} />}>
            Harvest results
          </ButtonLink>
          {mapLink && (
            <ButtonLink
              {...SEARCH_LINK}
              search={{ view: 'map' }}
              variant="default"
              leftSection={<IconMap2 size={16} />}
            >
              Map of areas
            </ButtonLink>
          )}
        </Group>
        {phase === 'ended' && options && (
          <Text size="sm" c="dimmed">
            Dates change every year. Don’t hunt by these.{' '}
            <Anchor
              href={options.regulations.url}
              target="_blank"
              rel="noopener noreferrer"
              size="sm"
              underline="always"
            >
              {STATE_NAME} DNR’s regulations page{' '}
              <IconExternalLink size={14} aria-hidden style={{ verticalAlign: -2 }} />
            </Anchor>
          </Text>
        )}
        {phase === 'before' && <OfficialNote />}
      </Stack>
    </Stack>
  );
}

/** The calendar with nothing on the days shown: the heading, and the year as a bar for each header button. */
export function SeasonBars({ phase, today }: PhaseProps): JSX.Element {
  return (
    <Stack gap="md">
      <WithOverview phase={phase} today={today}>
        {(overview) => <Bars overview={overview} phase={phase} today={today} />}
      </WithOverview>
    </Stack>
  );
}

/** The heading and text of the phase, then what needs the overview, or why it can't be shown. */
function WithOverview({
  phase,
  today,
  children,
}: PhaseProps & { readonly children: (overview: SeasonOverviewDto) => ReactNode }): JSX.Element | null {
  const options = useAllFilterOptions().data;
  const result = useSeasonOverview();
  const overview = result.data?.overview;
  const retry = (): void => {
    void result.refetch();
  };
  if (!options?.latestDates) return null;
  const text =
    phase === 'ended'
      ? endedText(STATE_NAME, options.latestDates, options.regulations)
      : overview
        ? beforeText(overview.first, today)
        : 'Nothing is open on public land yet.';
  return (
    <>
      <Stack gap={4}>
        <Title order={2} size="h4">
          {seasonHeading(phase, options.latestDates.season)}
        </Title>
        <Text size="sm">{text}</Text>
      </Stack>
      {overview ? (
        children(overview)
      ) : isPausedWithoutData(result) ? (
        <OfflineUnavailableState onRetry={retry} />
      ) : result.error ? (
        <QueryErrorAlert title="Could not load the seasons" error={result.error} onRetry={retry} />
      ) : (
        result.isPending && <Skeleton height={400} radius="md" aria-busy />
      )}
    </>
  );
}

function CardHead({ title, badge }: { readonly title: string; readonly badge: string | null }): JSX.Element {
  return (
    <Group justify="space-between" gap="xs" px="sm" py="xs" className={classes.head}>
      <Title order={3} size="sm" fw={600}>
        {title}
      </Title>
      {badge !== null && (
        <Badge variant="outline" color="gray" size="sm">
          {badge}
        </Badge>
      )}
    </Group>
  );
}

/** A whole row is one link: that animal's hunts at any time, as its header button opens. */
function RowLink({
  row,
  phase,
  view,
  className,
  children,
}: {
  readonly row: SeasonOverviewRowDto;
  readonly phase: OffSeason;
  readonly view?: SearchState['view'];
  readonly className: string | undefined;
  readonly children: ReactNode;
}): JSX.Element {
  return (
    <AnchorLink
      {...SEARCH_LINK}
      search={quickFilterSearch(row, view ? { view } : {}, phase)}
      className={className}
      underline="never"
      c="inherit"
      onClick={() => {
        clearCalendarReturn();
        noteUserSearchChange();
        countUse((names) => names.quickFilterNames(row));
      }}
    >
      {children}
    </AnchorLink>
  );
}

function FrontRow({
  row,
  phase,
  today,
  view,
}: PhaseProps & { readonly row: SeasonOverviewRowDto; readonly view: SearchState['view'] }): JSX.Element {
  const Icon = ANIMAL_ICONS[row.icon];
  const ended = phase === 'ended';
  const wait = ended ? null : countdown(row.from, today);
  return (
    <RowLink row={row} phase={phase} view={view} className={classes.row}>
      <span className={classes.icon} aria-hidden>
        <Icon size={20} />
      </span>
      <Stack gap={0} flex={1} miw={0}>
        <Group justify="space-between" gap="xs" wrap="nowrap">
          <Text fw={600} size="sm">
            {row.label}
          </Text>
          <Text size="sm" ta="right">
            {ended ? dateRangeLabel(row.from, row.to) : opensLabel(row.from, today)}
          </Text>
        </Group>
        <Group justify="space-between" gap="xs" wrap="nowrap" align="flex-start">
          <Text size="xs" c="dimmed">
            {ended ? countLabel(row.areas, 'area') : openingLine(row.opening)}
          </Text>
          {wait !== null && (
            <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
              {wait}
            </Text>
          )}
        </Group>
      </Stack>
      <IconChevronRight size={18} opacity={0.6} aria-hidden />
    </RowLink>
  );
}

const percent = (fraction: number): string => `${String(fraction * 100)}%`;

function Bars({ overview, phase, today }: PhaseProps & { readonly overview: SeasonOverviewDto }): JSX.Element {
  const ended = phase === 'ended';
  const window = timelineWindow(overview.dates.season, [
    { start_date: overview.dates.opens, end_date: overview.dates.closes },
  ]);
  const month = (iso: string): string => dayjs(iso).format('MMM YYYY');
  const now = ended ? null : todayAt(window, today);
  return (
    <Paper withBorder radius="md" className={classes.card}>
      <CardHead
        title={`Seasons, ${month(window.start)} to ${month(window.end)}`}
        badge={ended ? 'Last season' : null}
      />
      <div className={classes.months} aria-hidden>
        {monthTicks(window).map((tick) => (
          <span key={tick.at} className={classes.month} style={{ left: percent(tick.at) }}>
            {tick.label}
          </span>
        ))}
      </div>
      {overviewOrder(overview.rows, phase).map((row) => {
        const Icon = ANIMAL_ICONS[row.icon];
        return (
          <RowLink key={row.key} row={row} phase={phase} className={classes.barRow}>
            <Group justify="space-between" gap="xs" wrap="nowrap">
              <Group gap={6} wrap="nowrap">
                <Icon size={18} />
                <Text fw={600} size="sm">
                  {row.label}
                </Text>
                <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
                  {countLabel(ended ? row.areas : row.opening.areas, 'area')}
                </Text>
              </Group>
              <Text size="xs" c="dimmed" ta="right">
                {ended ? daysLabel(row.from, row.to) : opensLabel(row.from, today)}
                <VisuallyHidden>, {barMeaning(row, phase)}</VisuallyHidden>
              </Text>
            </Group>
            <div className={classes.track}>
              {row.runs.map((run) => {
                const left = positionOf(window, run.from);
                return (
                  <span
                    key={run.from}
                    className={ended ? `${classes.bar ?? ''} ${classes.past ?? ''}` : classes.bar}
                    style={{
                      left: percent(left),
                      // The bar covers its last day too.
                      width: percent(positionOf(window, run.to) + 1 / window.days - left),
                    }}
                  />
                );
              })}
              {now !== null && <span className={classes.today} style={{ left: percent(now) }} />}
            </div>
          </RowLink>
        );
      })}
    </Paper>
  );
}
