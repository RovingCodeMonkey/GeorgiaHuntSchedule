import { GEORGIA_SEASON_ANIMALS } from '@ga-hunts/api/season-animals';
import { Box, Button, Group, Paper, Stack, Text, Title } from '@mantine/core';
import dayjs from 'dayjs';
import { useId, useState, type JSX, type ReactNode } from 'react';
import type { HuntDto } from '../../api/client';
import { seasonPageLink } from '../../app/addresses';
import { buildTimeline } from '../../area/timeline';
import { dateRangeLabel, weekdayLabel } from '../../search/format';
import { AnchorLink } from '../AnchorLink';
import { useBreakpoints } from '../layout/useBreakpoints';
import { BarTip } from './BarTip';
import classes from './SeasonTimeline.module.css';

/** Rows a phone shows before "Show all": the stacked rows are twice as tall. */
const PHONE_ROWS = 6;

/**
 * The year's seasons as bars, one row per animal · weapon, with a "today" line. Every bar has a
 * tooltip and an accessible name with its dates; the same hunts are listed under Seasons. On phones
 * each row's name sits above its bar, and only the first rows show until "Show all".
 */
export function SeasonTimeline({
  season,
  hunts,
  today,
  linkSeason,
}: {
  readonly season: number;
  readonly hunts: readonly HuntDto[];
  readonly today: string;
  /** The hunt year for the links, when it isn't the latest. */
  readonly linkSeason?: number | undefined;
}): JSX.Element {
  const timeline = buildTimeline(season, hunts, today);
  const { window } = timeline;
  const pct = (x: number): string => `${(x * 100).toFixed(3)}%`;
  const headingId = useId();
  const { isTablet } = useBreakpoints();
  const [showAll, setShowAll] = useState(false);
  const folded = !isTablet && !showAll && timeline.rows.length > PHONE_ROWS + 1;
  const rows = folded ? timeline.rows.slice(0, PHONE_ROWS) : timeline.rows;

  return (
    <Paper withBorder radius="md" p="md" component="section" aria-labelledby={headingId}>
      <Stack gap="xs">
        <Group justify="space-between" align="baseline" gap="xs">
          <Title order={2} size="h5" id={headingId}>
            Seasons, {dayjs(window.start).format('MMM YYYY')} to {dayjs(window.end).format('MMM YYYY')}
          </Title>
          <Text size="xs" c="dimmed">
            Bars from the booklet
          </Text>
        </Group>
        {timeline.rows.length === 0 ? (
          <Text size="sm" c="dimmed">
            No dated seasons this year.
          </Text>
        ) : (
          <Box pos="relative">
            <div className={`${classes.grid} ${classes.stacked}`}>
              <span />
              <div className={classes.months} aria-hidden>
                {timeline.months.map((m) => (
                  <span key={`${m.label}-${String(m.at)}`} className={classes.month} style={{ left: pct(m.at) }}>
                    {m.label}
                  </span>
                ))}
              </div>
              {rows.map((row) => (
                <Row key={row.label} label={row.label} animal={row.bars[0]?.hunt.animal} season={linkSeason}>
                  {row.bars.map(({ hunt, left, width }) => {
                    const label = `${row.label}: ${dateRangeLabel(hunt.start_date, hunt.end_date) ?? ''}${
                      hunt.specifications.length > 0 ? ` (${hunt.specifications.join(', ')})` : ''
                    }`;
                    return (
                      <BarTip
                        key={hunt.id}
                        label={label}
                        className={classes.bar}
                        style={{ left: pct(left), width: pct(width) }}
                      />
                    );
                  })}
                  {timeline.today !== null && (
                    <span className={classes.today} style={{ left: pct(timeline.today) }} aria-hidden />
                  )}
                </Row>
              ))}
            </div>
          </Box>
        )}
        {folded && (
          <Button
            variant="subtle"
            size="compact-sm"
            style={{ alignSelf: 'flex-start' }}
            onClick={() => {
              setShowAll(true);
            }}
          >
            Show all {timeline.rows.length} rows
          </Button>
        )}
        <Text size="xs" c="dimmed">
          {timeline.today !== null && (
            <>
              <Text span c="orange.6" fw={700}>
                |
              </Text>{' '}
              Today, {weekdayLabel(today)}
              {timeline.undated > 0 && ' · '}
            </>
          )}
          {timeline.undated > 0 &&
            `${String(timeline.undated)} ${timeline.undated === 1 ? 'season has' : 'seasons have'} no published dates (listed under Seasons)`}
        </Text>
      </Stack>
    </Paper>
  );
}

/** The row's name leads to its animal's season page, when it has one. */
function Row({
  label,
  animal,
  season,
  children,
}: {
  readonly label: string;
  readonly animal: string | undefined;
  readonly season: number | undefined;
  readonly children: ReactNode;
}): JSX.Element {
  const page = GEORGIA_SEASON_ANIMALS.find((a) => animal !== undefined && a.animals.includes(animal));
  return (
    <>
      <Text size="sm" truncate title={label} className={classes.label}>
        {page ? (
          <AnchorLink {...seasonPageLink(page.key)} search={{ season }} size="sm">
            {label}
          </AnchorLink>
        ) : (
          label
        )}
      </Text>
      <div className={classes.track}>{children}</div>
    </>
  );
}
