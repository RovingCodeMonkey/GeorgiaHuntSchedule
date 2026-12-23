import { Button, Group, SimpleGrid, Stack, Text } from '@mantine/core';
import { useId, useState, type JSX, type ReactNode } from 'react';
import { SEARCH_LINK } from '../../app/addresses';
import type { HuntDto } from '../../api/client';
import { areaSearchLink, seasonSections } from '../../area/seasons';
import { HUNT_MARKS, MARK_LABELS } from '../../marks/marks';
import { useMarkLookup, useShowMarks } from '../../marks/useMarks';
import { countLabel, dateRangeLabel, huntTitle, seasonLabelShort, weekdayLabel } from '../../search/format';
import { AnchorLink } from '../AnchorLink';
import { AreaCalendarButton } from './AreaCalendarButton';
import { FriendBubbles } from '../friends/FriendBubbles';
import { MarkButton } from '../marks/MarkButton';
import { BookletButton } from '../booklet/BookletButton';
import { HuntCard } from '../results/HuntCard';
import { TagBadges } from '../results/TagBadges';

/** How many coming seasons to list before pointing to the full list in the search. */
const COMING_UP = 6;

/**
 * The year's seasons at one land: open today (as cards, with their harvest history), coming up,
 * then the undated ones; a past year lists every season. The full list opens in the search, and
 * "Add to my calendar" saves the openings as an `.ics`.
 */
export function AreaSeasons({
  landId,
  landName,
  season,
  hunts,
  today,
}: {
  readonly landId: number;
  readonly landName: string;
  readonly season: number;
  readonly hunts: readonly HuntDto[];
  readonly today: string;
}): JSX.Element {
  const { open, upcoming, past, undated } = seasonSections(hunts, today);
  const [showAllUpcoming, setShowAllUpcoming] = useState(false);
  const show = useShowMarks();
  // Only marked hunts show: say which.
  const marked = show.includes('none')
    ? null
    : HUNT_MARKS.filter((m) => show.includes(m))
        .map((m) => MARK_LABELS[m].toLowerCase())
        .join(' or ');
  const current = open.length + upcoming.length > 0;
  const all = (
    <AnchorLink {...SEARCH_LINK} search={areaSearchLink(landId, season)} size="sm">
      All {countLabel(hunts.length, 'season')} in {seasonLabelShort(season)} in the search
    </AnchorLink>
  );

  if (hunts.length === 0) {
    return (
      <Text size="sm" c="dimmed">
        {marked
          ? `None of your ${marked} hunts are at this area in ${seasonLabelShort(season)}.`
          : `No seasons at this area in ${seasonLabelShort(season)}.`}
      </Text>
    );
  }

  return (
    <Stack gap="sm">
      {current && (
        <Section
          title={`Open now · ${weekdayLabel(today)}`}
          color="light-dark(var(--mantine-color-green-8), var(--mantine-color-green-4))"
        >
          {open.length === 0 ? (
            <Text size="sm" c="dimmed">
              Nothing is open here today.
            </Text>
          ) : (
            <SimpleGrid cols={{ base: 1, md: 2 }} spacing="sm">
              {open.map((h) => (
                <HuntCard key={h.id} hunt={h} areaLink={false} />
              ))}
            </SimpleGrid>
          )}
        </Section>
      )}
      {current && upcoming.length > 0 && (
        <Section title="Coming up">
          {(showAllUpcoming ? upcoming : upcoming.slice(0, COMING_UP)).map((h) => (
            <SeasonRow key={h.id} hunt={h} landName={landName} />
          ))}
          {upcoming.length > COMING_UP && (
            <Button
              variant="subtle"
              size="compact-sm"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => {
                setShowAllUpcoming((v) => !v);
              }}
            >
              {showAllUpcoming ? 'Show fewer upcoming seasons' : `Show all ${String(upcoming.length)} upcoming seasons`}
            </Button>
          )}
        </Section>
      )}
      {!current && (
        <Section title={`Seasons in ${seasonLabelShort(season)}`}>
          {past.map((h) => (
            <SeasonRow key={h.id} hunt={h} landName={landName} />
          ))}
        </Section>
      )}
      {undated.length > 0 && (
        <Section title="Dates not published">
          {undated.map((h) => (
            <SeasonRow key={h.id} hunt={h} landName={landName} />
          ))}
        </Section>
      )}
      {all}
      <AreaCalendarButton hunts={hunts} landName={landName} season={season} />
    </Stack>
  );
}

function Section({
  title,
  color,
  children,
}: {
  readonly title: string;
  readonly color?: string;
  readonly children: ReactNode;
}): JSX.Element {
  const headingId = useId();
  return (
    <Stack gap={6} component="section" aria-labelledby={headingId}>
      <Text
        id={headingId}
        size="xs"
        fw={700}
        c={color ? undefined : 'dimmed'}
        tt="uppercase"
        style={{ letterSpacing: '0.04em', ...(color ? { color } : {}) }}
      >
        {title}
      </Text>
      {children}
    </Stack>
  );
}

/** One season on a line: animal · weapon (and the sub-area when listed under another name), tags, dates. */
function SeasonRow({ hunt, landName }: { readonly hunt: HuntDto; readonly landName: string }): JSX.Element {
  const dates = dateRangeLabel(hunt.start_date, hunt.end_date);
  const marks = useMarkLookup();
  return (
    <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
      <Stack gap={2}>
        <Text size="sm">
          {huntTitle(hunt)}
          {hunt.location_name !== landName && (
            <Text span size="xs" c="dimmed">
              {' '}
              · {hunt.location_name}
            </Text>
          )}
        </Text>
        <TagBadges tags={hunt.specifications} />
      </Stack>
      <Group gap="xs" wrap="nowrap" align="center">
        <Text size="sm" c="dimmed" fs={dates ? undefined : 'italic'} style={{ whiteSpace: 'nowrap' }}>
          {dates ?? 'Dates not published'}
        </Text>
        <BookletButton hunt={hunt} />
        {marks.canMark && <FriendBubbles hunt={hunt} />}
        {marks.canMark && <MarkButton hunt={hunt} mark={marks.markOf(hunt.id)} />}
      </Group>
    </Group>
  );
}
