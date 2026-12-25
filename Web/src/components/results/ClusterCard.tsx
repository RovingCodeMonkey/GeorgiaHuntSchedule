import { Badge, Button, Card, Collapse, Divider, Group, Stack, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconCalendarEvent, IconChartBar, IconMapPin, IconTarget } from '@tabler/icons-react';
import { Fragment, type JSX } from 'react';
import { areaPageLink } from '../../app/addresses';
import type { HuntDto } from '../../api/client';
import { typeBadgeProps } from '../../map/typeBadge';
import { useMarkLookup } from '../../marks/useMarks';
import { noticePlaceOf } from '../../notices/notices';
import { clusterTitle, sharedValue } from '../../search/clusters';
import { dateRangeLabel, milesLabel } from '../../search/format';
import type { DateWindow } from '../../search/when';
import { AnchorLink } from '../AnchorLink';
import { ButtonLink } from '../ButtonLink';
import { BookletButton } from '../booklet/BookletButton';
import { FriendBubbles } from '../friends/FriendBubbles';
import { ClusterMarkButton } from '../marks/ClusterMarkButton';
import { MarkButton } from '../marks/MarkButton';
import { AcornsLine } from '../mast/Acorns';
import { NearbyHarvestLine } from '../nearby/NearbyHarvest';
import { NoticeBadges } from '../notices/NoticeBadges';
import { LandChangeBadge } from './LandChangeBadge';
import { MapLinks } from './MapLinks';
import { HuntRutLine } from '../rut/RutTags';
import { LastSeasonBadge } from '../season/LastSeason';
import { isPlainCardClick } from './cardClick';
import { useMapPreview } from './useMapPreview';
import { AntlerBadge } from './AntlerBadge';
import { averageHint, historyLine } from './harvest';
import { TagBadges } from './TagBadges';

const NO_DATES: DateWindow = {};

/**
 * Hunts of one picked animal group at one place, on the same dates, with the same weapon and tags:
 * one card titled "Small game: Squirrel, Raccoon, Opossum · Small Game Weapons". Data lines show on
 * the card only when every species has the same one; Details lists each species with its own lines,
 * booklet text and Mark button. The card's Mark button marks them all. `onShowOnMap` and
 * `onPreviewOnMap` work as on `HuntCard` (the species share one place).
 */
export function ClusterCard({
  label,
  hunts,
  searchDates = NO_DATES,
  lastSeason = false,
  onShowOnMap,
  onPreviewOnMap,
}: {
  readonly label: string;
  readonly hunts: readonly [HuntDto, ...HuntDto[]];
  readonly searchDates?: DateWindow;
  /** As on `HuntCard`. */
  readonly lastSeason?: boolean;
  readonly onShowOnMap?: (() => void) | undefined;
  readonly onPreviewOnMap?: ((on: boolean) => void) | undefined;
}): JSX.Element {
  const [opened, { toggle }] = useDisclosure(false);
  const preview = useMapPreview(onPreviewOnMap);
  const marks = useMarkLookup();
  const first = hunts[0];
  const title = clusterTitle(label, hunts);
  const dates = dateRangeLabel(first.start_date, first.end_date);
  const distance = milesLabel(first.distance_miles);
  const history = sharedValue(hunts, historyLine);
  const notices = hunts.find((h) => h.notices.length > 0)?.notices ?? [];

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
          {first.public_land_id !== null ? (
            <AnchorLink
              {...areaPageLink(first.public_land_id, first.location_name)}
              search={{ season: first.season_start_year }}
              fw={600}
              size="sm"
              lh={1.3}
            >
              {first.location_name}
            </AnchorLink>
          ) : (
            <Text fw={600} size="sm" lh={1.3}>
              {first.location_name}
            </Text>
          )}
          <Group gap={4} justify="flex-end" style={{ flex: '0 1 auto' }} maw="65%">
            <AntlerBadge antlers={hunts.find((h) => h.antlers)?.antlers ?? null} />
            <LandChangeBadge change={first.land_change} />
            <NoticeBadges notices={notices} place={noticePlaceOf(first.location_type)} />
            <Badge size="sm" {...typeBadgeProps(first.location_type)}>
              {first.location_type}
            </Badge>
          </Group>
        </Group>
        <Group gap="xs">
          <Group gap={4} wrap="nowrap" align="flex-start">
            <IconTarget size={15} aria-hidden style={{ flexShrink: 0, marginTop: 3 }} />
            <Text size="sm">{title}</Text>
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
        {history && (
          <Group gap={4} wrap="nowrap" align="flex-start">
            <IconChartBar size={15} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
            <Text size="sm" c="dimmed">
              {history}
            </Text>
          </Group>
        )}
        <TagBadges tags={first.specifications} />
        <Group gap="xs" wrap="wrap">
          <Button variant="subtle" size="compact-sm" onClick={toggle} aria-expanded={opened}>
            {opened ? 'Hide details' : 'Details'}
          </Button>
          {first.public_land_id !== null && (
            <ButtonLink
              {...areaPageLink(first.public_land_id, first.location_name)}
              search={{ season: first.season_start_year }}
              variant="subtle"
              size="compact-sm"
            >
              Area page
            </ButtonLink>
          )}
          {/* Every hunt in a cluster is at the same land: the first one's target serves them all. */}
          <MapLinks target={first.land_map} />
          {onShowOnMap && (
            <Button variant="subtle" size="compact-sm" onClick={onShowOnMap}>
              Show on map
            </Button>
          )}
          {marks.canMark && (
            <Group ml="auto" gap="xs" wrap="nowrap">
              <FriendBubbles hunts={hunts} />
              <ClusterMarkButton hunts={hunts} title={title} />
            </Group>
          )}
        </Group>
        <Collapse expanded={opened}>
          <Stack gap={6}>
            {first.counties.length > 0 && <Detail label="Counties" value={first.counties.join(', ')} />}
            {hunts.map((hunt) => {
              const own = historyLine(hunt);
              return (
                <Fragment key={hunt.id}>
                  <Divider />
                  <Stack gap={4} role="group" aria-label={hunt.animal}>
                    <Group justify="space-between" wrap="nowrap" gap="xs">
                      <Text size="sm" fw={600}>
                        {hunt.animal}
                      </Text>
                      {marks.canMark && (
                        <Group gap="xs" wrap="nowrap">
                          <FriendBubbles hunt={hunt} />
                          <MarkButton hunt={hunt} mark={marks.markOf(hunt.id)} />
                        </Group>
                      )}
                    </Group>
                    {!history && own && (
                      <Text size="xs" c="dimmed" title={averageHint(hunt) ?? undefined}>
                        {own}
                      </Text>
                    )}
                    {hunt.rut && <HuntRutLine hunt={hunt} dates={searchDates} />}
                    {hunt.nearby_harvest && <NearbyHarvestLine nearby={hunt.nearby_harvest} />}
                    {hunt.acorns && <AcornsLine acorns={hunt.acorns} />}
                    {hunt.specifications_text && <Detail label="Specifications" value={hunt.specifications_text} />}
                    {hunt.bag_limit_notes && <Detail label="Notes" value={hunt.bag_limit_notes} />}
                    {hunt.has_excerpt ? (
                      <BookletButton hunt={hunt} variant="link" />
                    ) : (
                      <Detail label={`Booklet (PDF page ${String(hunt.source_page)})`} value={hunt.source_text} />
                    )}
                  </Stack>
                </Fragment>
              );
            })}
          </Stack>
        </Collapse>
      </Stack>
    </Card>
  );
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
