import { Badge, Button, Card, Group, Skeleton, Stack, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconMapPin } from '@tabler/icons-react';
import { lazy, Suspense, useId, type JSX } from 'react';
import type { AreaCardDto, AreaLineDto } from '../../api/client';
import { areaPageLink } from '../../app/addresses';
import { typeBadgeProps } from '../../map/typeBadge';
import { noticePlaceOf } from '../../notices/notices';
import { lineDays, lineNames } from '../../search/areas';
import { countLabel, milesLabel } from '../../search/format';
import type { ApiSearchBody } from '../../search/request';
import type { DateWindow } from '../../search/when';
import { AnchorLink } from '../AnchorLink';
import { ButtonLink } from '../ButtonLink';
import { ANIMAL_ICONS } from '../icons/AnimalIcons';
import { NoticeBadges } from '../notices/NoticeBadges';
import { LastSeasonBadge } from '../season/LastSeason';
import { isPlainCardClick } from './cardClick';
import { LandChangeBadge } from './LandChangeBadge';
import { MapLinks } from './MapLinks';
import { useMapPreview } from './useMapPreview';

// Only an opened card needs it.
const AreaHunts = lazy(() => import('./AreaHunts'));

/**
 * One area with a line for each animal or group in season there, shown while no animal is picked. "15 hunts" opens its
 * hunts in place, asked for only then. `onShowOnMap` and `onPreviewOnMap` work as on `HuntCard`.
 */
export function AreaCard({
  area,
  body,
  searchDates,
  lastSeason = false,
  onShowOnMap,
  onPreviewOnMap,
}: {
  readonly area: AreaCardDto;
  /** The search that found it. */
  readonly body: ApiSearchBody | null;
  readonly searchDates: DateWindow;
  /** The latest hunt year is over: a badge says so. */
  readonly lastSeason?: boolean;
  readonly onShowOnMap?: (() => void) | undefined;
  readonly onPreviewOnMap?: ((on: boolean) => void) | undefined;
}): JSX.Element {
  const [opened, { toggle }] = useDisclosure(false);
  const preview = useMapPreview(onPreviewOnMap);
  const huntsId = useId();
  const distance = milesLabel(area.distance_miles);
  const page =
    area.public_land_id === null
      ? null
      : { ...areaPageLink(area.public_land_id, area.name), search: { season: area.season_start_year } };
  const hunts = countLabel(area.hunt_count, 'hunt');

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
          {page ? (
            <AnchorLink {...page} fw={600} size="sm" lh={1.3}>
              {area.name}
            </AnchorLink>
          ) : (
            <Text fw={600} size="sm" lh={1.3}>
              {area.name}
            </Text>
          )}
          <Group gap={4} justify="flex-end" style={{ flex: '0 1 auto' }} maw="65%">
            {lastSeason && <LastSeasonBadge />}
            <LandChangeBadge change={area.land_change} />
            <NoticeBadges notices={area.notices} place={noticePlaceOf(area.location_type)} />
            <Badge size="sm" {...typeBadgeProps(area.location_type)}>
              {area.location_type}
            </Badge>
          </Group>
        </Group>
        {distance && (
          <Group gap={4}>
            <IconMapPin size={15} aria-hidden />
            <Text size="sm" c="dimmed">
              {distance}
            </Text>
          </Group>
        )}
        {area.lines.map((line) => (
          <Line key={line.key} line={line} firstDay={searchDates.start} />
        ))}
        <Group gap="xs" wrap="wrap">
          <Button
            variant="subtle"
            size="compact-sm"
            onClick={toggle}
            aria-expanded={opened}
            aria-controls={opened ? huntsId : undefined}
            aria-label={`${hunts} at ${area.name}`}
          >
            {hunts}
          </Button>
          {page && (
            <ButtonLink {...page} variant="subtle" size="compact-sm">
              Area page
            </ButtonLink>
          )}
          <MapLinks target={area.land_map} />
          {onShowOnMap && (
            <Button variant="subtle" size="compact-sm" onClick={onShowOnMap}>
              Show on map
            </Button>
          )}
        </Group>
        {opened && body && (
          <div id={huntsId} role="region" aria-label={`Hunts at ${area.name}`}>
            <Suspense fallback={<Skeleton height={44 * Math.min(area.hunt_count, 5)} radius="md" aria-busy />}>
              <AreaHunts area={area} body={body} />
            </Suspense>
          </div>
        )}
      </Stack>
    </Card>
  );
}

/** "Deer · Archery · until Jan 10". */
function Line({
  line,
  firstDay,
}: {
  readonly line: AreaLineDto;
  readonly firstDay: string | undefined;
}): JSX.Element {
  const Icon = ANIMAL_ICONS[line.icon];
  const names = lineNames(line);
  return (
    <Group gap={6} wrap="nowrap" align="flex-start">
      <span style={{ flexShrink: 0, lineHeight: 0, marginTop: 1 }}>
        <Icon size={18} />
      </span>
      <Text size="sm">
        <b>{line.label}</b>
        {names !== null && line.named === 'weapons' && ` · ${names}`}
        <Text span size="sm" c="dimmed">
          {names !== null && line.named === 'animals' && ` · ${names}`} · {lineDays(line.days, firstDay)}
        </Text>
      </Text>
    </Group>
  );
}
