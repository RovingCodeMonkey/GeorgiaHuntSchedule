import { Badge, Button, Card, Collapse, Group, Skeleton, Stack, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconCalendarEvent, IconChartBar, IconMapPin, IconStack2, IconTarget } from '@tabler/icons-react';
import { lazy, Suspense, useState, type JSX } from 'react';
import { areaPageLink } from '../../app/addresses';
import type { HuntDto } from '../../api/client';
import { dateRangeLabel, huntTitle, milesLabel } from '../../search/format';
import { typeBadgeProps } from '../../map/typeBadge';
import { useMarkLookup } from '../../marks/useMarks';
import { FriendBubbles } from '../friends/FriendBubbles';
import { NoticeBadges } from '../notices/NoticeBadges';
import { LandChangeBadge } from './LandChangeBadge';
import { MapLinks } from './MapLinks';
import { noticePlaceOf } from '../../notices/notices';
import { MarkButton } from '../marks/MarkButton';
import { AnchorLink } from '../AnchorLink';
import { ButtonLink } from '../ButtonLink';
import type { DateWindow } from '../../search/when';
import { HuntRutLine } from '../rut/RutTags';
import { LastSeasonBadge } from '../season/LastSeason';
import { NearbyHarvestLine } from '../nearby/NearbyHarvest';
import { AcornsLine } from '../mast/Acorns';
import { hogRuleLine, hogSeasonLines } from '../../hogs/hogs';
import { CorpsDetails, CorpsLine } from '../corps/CorpsProject';
import { isPlainCardClick } from './cardClick';
import { useMapPreview } from './useMapPreview';
import { AntlerBadge } from './AntlerBadge';
import { countyLabel, spokenLabel } from '../../antlers/antlers';
import { averageHint, buckHistoryLine, historyLine } from './harvest';
import { TagBadges } from './TagBadges';

const HuntSource = lazy(() => import('../booklet/HuntSource'));

const NO_DATES: DateWindow = {};

/** Data lines a card shows below its dates ("Line budget" in docs/design/screens/results.md). */
const CARD_DATA_LINES = 2;

/**
 * One hunt, compact; tap "Details" for counties, notes, the booklet's own listing ("From the booklet",
 * loaded when Details opens; today's one line for hunts without one) and "Report a problem".
 * `areaLink` (default on) links to the hunt's area page; the area page itself turns it off.
 * Signed in, the user's mark (Interested, Going) shows at the bottom right and changes from there.
 * Deer hunts at a land with rut data get a rut line for `searchDates` (absent = the whole hunt), or
 * the user's Going days; `rutFiltered` (a rut stage is picked) puts it before harvest history.
 * Bear and Turkey hunts at a land with DNR figures get a harvest-nearby line ("Bears taken nearby",
 * "Gobblers reported on this WMA") after harvest history, then Bear hunts the acorn survey line.
 * A feral hog hunt made by DNR's rule says which seasons it follows ("During deer archery season")
 * and lists them in Details.
 * With `onShowOnMap` (Both view, a land on the map beside the list), a click on the card or its
 * "Show on map" link brings the land into view there, and `onPreviewOnMap` marks the land there while
 * a mouse rests on the card (`useMapPreview`).
 */
export function HuntCard({
  hunt,
  areaLink = true,
  searchDates = NO_DATES,
  rutFiltered = false,
  bucks = false,
  lastSeason = false,
  onShowOnMap,
  onPreviewOnMap,
}: {
  readonly hunt: HuntDto;
  readonly areaLink?: boolean;
  readonly searchDates?: DateWindow;
  readonly rutFiltered?: boolean;
  /** "Trophy bucks + success" is on: the harvest line counts bucks only. */
  readonly bucks?: boolean;
  /** The latest hunt year is over: a badge beside the dates says so. */
  readonly lastSeason?: boolean;
  readonly onShowOnMap?: (() => void) | undefined;
  readonly onPreviewOnMap?: ((on: boolean) => void) | undefined;
}): JSX.Element {
  const [opened, { toggle }] = useDisclosure(false);
  /** Details have been open: what they load stays, so closing them again folds it away smoothly. */
  const [seen, setSeen] = useState(false);
  const preview = useMapPreview(onPreviewOnMap);
  const dates = dateRangeLabel(hunt.start_date, hunt.end_date);
  const distance = milesLabel(hunt.distance_miles);
  const buckLine = bucks ? buckHistoryLine(hunt) : null;
  const history = buckLine ?? historyLine(hunt);
  // The hint describes the all-deer average, so the buck line goes without.
  const historyHint = buckLine ? undefined : (averageHint(hunt) ?? undefined);
  const marks = useMarkLookup();

  // Data lines below the dates, by priority: the rut first while a rut stage is picked, else harvest
  // history first. At most CARD_DATA_LINES show; the rest go in Details (the line budget).
  const historyNode = history && (
    <Group key="history" gap={4} wrap="nowrap" align="flex-start" title={historyHint}>
      <IconChartBar size={15} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
      <Text size="sm" c="dimmed">
        {history}
      </Text>
    </Group>
  );
  const rutNode = hunt.rut && <HuntRutLine key="rut" hunt={hunt} dates={searchDates} />;
  // Bear and Turkey hunts only (the API sends it for nothing else), so it never competes with the rut line.
  const nearbyNode = hunt.nearby_harvest && <NearbyHarvestLine key="nearby" nearby={hunt.nearby_harvest} />;
  // Bear hunts only: DNR's acorn survey on the land in the hunt's own year.
  const acornsNode = hunt.acorns && <AcornsLine key="acorns" acorns={hunt.acorns} />;
  // At a Corps lake: whether the project's permit is needed (first: it decides whether you may go).
  const corpsNode = hunt.corps && <CorpsLine key="corps" corps={hunt.corps} />;
  // Hog-rule hunts only: the seasons it follows (they have no history, rut or nearby figures).
  const hogLine = hogRuleLine(hunt.hog_rule);
  const hogNode = hogLine && (
    <Group key="hogs" gap={4} wrap="nowrap" align="flex-start">
      <IconStack2 size={15} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
      <Text size="sm" c="dimmed">
        {hogLine}
      </Text>
    </Group>
  );
  const lines = (
    rutFiltered
      ? [corpsNode, hogNode, rutNode, historyNode, nearbyNode, acornsNode]
      : [corpsNode, hogNode, historyNode, rutNode, nearbyNode, acornsNode]
  ).filter((node): node is JSX.Element => Boolean(node));
  const shown = lines.slice(0, CARD_DATA_LINES);
  const overflow = lines.slice(CARD_DATA_LINES);

  return (
    <Card
      withBorder
      padding="sm"
      radius="md"
      style={onShowOnMap ? { cursor: 'pointer' } : undefined}
      {...preview}
      onClick={
        onShowOnMap &&
        ((event) => {
          if (isPlainCardClick(event)) onShowOnMap();
        })
      }
    >
      <Stack gap={6}>
        <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
          {areaLink && hunt.public_land_id !== null ? (
            <AnchorLink
              {...areaPageLink(hunt.public_land_id, hunt.location_name)}
              search={{ season: hunt.season_start_year }}
              fw={600}
              size="sm"
              lh={1.3}
            >
              {hunt.location_name}
            </AnchorLink>
          ) : (
            <Text fw={600} size="sm" lh={1.3}>
              {hunt.location_name}
            </Text>
          )}
          <Group gap={4} justify="flex-end" style={{ flex: '0 1 auto' }} maw="65%">
            <AntlerBadge antlers={hunt.antlers} />
            <LandChangeBadge change={hunt.land_change} />
            <NoticeBadges notices={hunt.notices} place={noticePlaceOf(hunt.location_type)} />
            <Badge size="sm" {...typeBadgeProps(hunt.location_type)}>
              {hunt.location_type}
            </Badge>
          </Group>
        </Group>
        <Group gap="xs">
          <Group gap={4}>
            <IconTarget size={15} aria-hidden />
            <Text size="sm">{huntTitle(hunt)}</Text>
          </Group>
          {distance && (
            <Group gap={4}>
              <IconMapPin size={15} aria-hidden />
              <Text size="sm" c="dimmed">
                {distance}
              </Text>
            </Group>
          )}
        </Group>
        <Group gap={4}>
          <IconCalendarEvent size={15} aria-hidden />
          <Text size="sm" c={dates ? undefined : 'dimmed'} fs={dates ? undefined : 'italic'}>
            {dates ?? 'Dates not published'}
          </Text>
          {lastSeason && <LastSeasonBadge />}
        </Group>
        {shown}
        <TagBadges tags={hunt.specifications} />
        <Group gap="xs" wrap="wrap">
          <Button
            variant="subtle"
            size="compact-sm"
            onClick={() => {
              setSeen(true);
              toggle();
            }}
            aria-expanded={opened}
          >
            {opened ? 'Hide details' : 'Details'}
          </Button>
          {areaLink && hunt.public_land_id !== null && (
            <ButtonLink
              {...areaPageLink(hunt.public_land_id, hunt.location_name)}
              search={{ season: hunt.season_start_year }}
              variant="subtle"
              size="compact-sm"
            >
              Area page
            </ButtonLink>
          )}
          <MapLinks target={hunt.land_map} />
          {onShowOnMap && (
            <Button variant="subtle" size="compact-sm" onClick={onShowOnMap}>
              Show on map
            </Button>
          )}
          {marks.canMark && (
            <Group ml="auto" gap="xs" wrap="nowrap">
              <FriendBubbles hunt={hunt} />
              <MarkButton hunt={hunt} mark={marks.markOf(hunt.id)} />
            </Group>
          )}
        </Group>
        <Collapse expanded={opened}>
          <Stack gap={4}>
            {overflow}
            {hunt.antlers && <Detail label="Trophy" value={antlerDetail(hunt.antlers)} />}
            {hunt.counties.length > 0 && <Detail label="Counties" value={hunt.counties.join(', ')} />}
            {hunt.specifications_text && <Detail label="Specifications" value={hunt.specifications_text} />}
            {hunt.bag_limit_notes && <Detail label="Notes" value={hunt.bag_limit_notes} />}
            {hunt.corps && <CorpsDetails corps={hunt.corps} />}
            {seen && (
              <Suspense fallback={<Skeleton h={80} radius="sm" />}>
                <HuntSource hunt={hunt} enabled={opened}>
                  {hunt.hog_rule ? (
                    <Detail label="Seasons it follows" value={hogSeasonLines(hunt.hog_rule).join('; ')} />
                  ) : hunt.corps?.rule_made ? (
                    <Detail
                      label="Seasons it follows"
                      value={hunt.source_text.replace(/^Follows Georgia’s seasons: /, '')}
                    />
                  ) : undefined}
                </HuntSource>
              </Suspense>
            )}
          </Stack>
        </Collapse>
      </Stack>
    </Card>
  );
}

/** "Best buck on record 162 4/8 inches. County-wide record: Pulaski 189″." */
function antlerDetail(antlers: NonNullable<HuntDto['antlers']>): string {
  const county = antlers.county ? ` County-wide record: ${countyLabel(antlers.county)}.` : '';
  return `${spokenLabel(antlers)}.${county}`;
}

function Detail({ label, value }: { readonly label: string; readonly value: string }): JSX.Element {
  return (
    <Text size="xs">
      <Text span fw={600} size="xs">
        {label}:{' '}
      </Text>
      {value}
    </Text>
  );
}
