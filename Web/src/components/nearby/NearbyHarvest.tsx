import { Anchor, Badge, Group, Popover, Stack, Text, Title, UnstyledButton } from '@mantine/core';
import { IconInfoCircle, IconPaw } from '@tabler/icons-react';
import { useId, type JSX } from 'react';
import type { HarvestLevel, NearbyHarvest } from '../../api/client';
import {
  aboutCount,
  COUNTY_WIDE_NOTE,
  LEVEL_COLORS,
  LEVEL_LABELS,
  LEVEL_MEANINGS,
  levelRangeLabel,
  nearbyLine,
  per100Label,
  REGION_NAMES,
  SCOPE_LABELS,
  seasonsList,
  seasonsSpan,
  ZONE_WIDE_NOTE,
} from '../../nearby/nearby';
import classes from './nearby.module.css';

/** A level's dot, always beside its name. */
export function LevelDot({ level }: { readonly level: HarvestLevel }): JSX.Element {
  return <span className={classes.dot} style={{ backgroundColor: LEVEL_COLORS[level] }} aria-hidden />;
}

/** "● Moderate": dot and word. */
function LevelName({ level }: { readonly level: HarvestLevel }): JSX.Element {
  return (
    <Group gap={4} wrap="nowrap" component="span" title={LEVEL_MEANINGS[level]}>
      <LevelDot level={level} />
      <Text span size="sm" fw={500}>
        {LEVEL_LABELS[level]}
      </Text>
    </Group>
  );
}

/**
 * Everything behind the line: the WMA's own seasons, each county's level and figure, the zone's
 * total, what "County-wide" means, and DNR's source.
 */
export function NearbyHarvestDetail({ nearby }: { readonly nearby: NearbyHarvest }): JSX.Element {
  const counted = nearby.counties.filter((c) => c.level !== null);
  return (
    <Stack gap="xs">
      {nearby.land && (
        <Stack gap={2}>
          <Text size="sm" fw={600}>
            On this WMA: {aboutCount(nearby.land.per_year)} bears a year
          </Text>
          <Text size="xs" c="dimmed">
            {seasonsList(nearby.land.seasons)} (DNR&apos;s WMA table: {nearby.land.source_names.join(', ')})
          </Text>
        </Stack>
      )}
      {counted.length > 0 && (
        <Stack gap={4}>
          <Group gap={6}>
            <Text size="sm" fw={600}>
              In its counties
            </Text>
            <Badge size="xs" variant="outline" color="gray">
              County-wide
            </Badge>
          </Group>
          {counted.map((c) =>
            c.level === null || c.per_100_sq_mi === null ? null : (
              <Stack key={c.name} gap={0}>
                <Group gap={6} wrap="wrap">
                  <Text span size="sm">
                    {c.name} County
                  </Text>
                  <LevelName level={c.level} />
                </Group>
                <Text size="xs" c="dimmed">
                  {per100Label(c.per_100_sq_mi)} · {seasonsList(c.seasons)}
                </Text>
              </Stack>
            ),
          )}
          <Text size="xs" c="dimmed">
            {COUNTY_WIDE_NOTE}
          </Text>
        </Stack>
      )}
      {nearby.zone && (
        <Stack gap={2}>
          <Group gap={6}>
            <Text size="sm" fw={600}>
              {REGION_NAMES[nearby.zone.region]}: {aboutCount(nearby.zone.per_year)} bears a year (
              {seasonsSpan(nearby.zone.seasons)})
            </Text>
            <Badge size="xs" variant="outline" color="gray">
              Zone-wide
            </Badge>
          </Group>
          <Text size="xs" c="dimmed">
            {nearby.counties
              .filter((c) => c.level === null)
              .map((c) => `${c.name} County`)
              .join(', ')}
            . {ZONE_WIDE_NOTE}
          </Text>
        </Stack>
      )}
      <Text size="xs" c="dimmed">
        Legal harvest as DNR reports it, never a chance of success.{' '}
        <Anchor href={nearby.source.url} target="_blank" rel="noopener noreferrer" size="xs">
          {nearby.source.name} ↗
        </Anchor>
      </Text>
    </Stack>
  );
}

/**
 * One data line (cards, table cell): the headline, and a visible "ⓘ County-wide" (or "Zone-wide",
 * or "More" for figures counted on the WMA) that opens the detail.
 */
export function NearbyHarvestLine({
  nearby,
  compact = false,
}: {
  readonly nearby: NearbyHarvest;
  /** The table cell: the value only, without the lead-in. */
  readonly compact?: boolean;
}): JSX.Element | null {
  const line = nearbyLine(nearby);
  if (!line) return null;
  const label = SCOPE_LABELS[line.scope] ?? 'More';
  return (
    <Group gap={4} wrap="nowrap" align="flex-start" role="group" aria-label="Bear harvest around this area">
      {!compact && <IconPaw size={15} aria-hidden style={{ flexShrink: 0, marginTop: 3 }} />}
      <Group gap={6} wrap="wrap">
        {!compact && (
          <Text span size="sm" c="dimmed">
            {line.lead}
          </Text>
        )}
        {line.scope === 'county' && nearby.level_range ? (
          <Group gap={4} wrap="nowrap" component="span">
            <LevelDot level={nearby.level_range[1]} />
            <Text span size="sm" fw={500}>
              {levelRangeLabel(nearby.level_range)}
            </Text>
          </Group>
        ) : (
          <Text span size="sm">
            {line.value}
          </Text>
        )}
        <Popover position="bottom" shadow="md" withinPortal withArrow width={340}>
          <Popover.Target>
            <UnstyledButton
              className={classes.info}
              aria-label={`${label}: bear harvest details`}
              title={line.scope === 'land' ? undefined : COUNTY_WIDE_NOTE}
            >
              <IconInfoCircle size={13} aria-hidden />
              <Text span size="xs">
                {label}
              </Text>
            </UnstyledButton>
          </Popover.Target>
          <Popover.Dropdown>
            <NearbyHarvestDetail nearby={nearby} />
          </Popover.Dropdown>
        </Popover>
      </Group>
    </Group>
  );
}

/** The area page's panel (Harvest tab, Bear): the detail, always open, under a heading. */
export function AreaBearPanel({ nearby }: { readonly nearby: NearbyHarvest }): JSX.Element {
  const headingId = useId();
  return (
    <Stack gap={6} component="section" aria-labelledby={headingId}>
      <Title order={2} size="h5" id={headingId}>
        Bear harvest around this area
      </Title>
      <NearbyHarvestDetail nearby={nearby} />
    </Stack>
  );
}
