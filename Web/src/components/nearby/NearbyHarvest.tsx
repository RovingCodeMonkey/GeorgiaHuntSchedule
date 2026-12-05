import { Anchor, Badge, Group, Popover, Stack, Text, Title, UnstyledButton } from '@mantine/core';
import { IconFeather, IconInfoCircle, IconPaw } from '@tabler/icons-react';
import { useId, type JSX, type ReactNode } from 'react';
import type { HarvestLevel, NearbyBearHarvest, NearbyHarvest, NearbyTurkeyHarvest } from '../../api/client';
import {
  aboutCount,
  animalNoun,
  BEAR_LEVEL_MEANINGS,
  broodLine,
  COUNTY_WIDE_NOTE,
  LEVEL_COLORS,
  LEVEL_LABELS,
  levelRangeLabel,
  nearbyLine,
  per100Label,
  perSqMiLabel,
  REGION_NAMES,
  REGION_WIDE_NOTE,
  SCOPE_LABELS,
  seasonsList,
  seasonsSpan,
  springsList,
  springsSpan,
  TURKEY_LEVEL_MEANINGS,
  ZONE_WIDE_NOTE,
} from '../../nearby/nearby';
import classes from './nearby.module.css';

/** A level's dot, always beside its name. */
export function LevelDot({ level }: { readonly level: HarvestLevel }): JSX.Element {
  return <span className={classes.dot} style={{ backgroundColor: LEVEL_COLORS[level] }} aria-hidden />;
}

/** "● Moderate": dot and word, with what the level means as its title. */
function LevelName({ level, meaning }: { readonly level: HarvestLevel; readonly meaning: string }): JSX.Element {
  return (
    <Group gap={4} wrap="nowrap" component="span" title={meaning}>
      <LevelDot level={level} />
      <Text span size="sm" fw={500}>
        {LEVEL_LABELS[level]}
      </Text>
    </Group>
  );
}

/** A heading with the "County-wide" (or "Zone-wide", "Region-wide") badge beside it. */
function WideHeading({ children, badge }: { readonly children: ReactNode; readonly badge: string }): JSX.Element {
  return (
    <Group gap={6}>
      <Text size="sm" fw={600}>
        {children}
      </Text>
      <Badge size="xs" variant="outline" color="gray">
        {badge}
      </Badge>
    </Group>
  );
}

/** One county: its name and level, then its figure and seasons. */
function CountyRow({
  name,
  level,
  meaning,
  detail,
}: {
  readonly name: string;
  readonly level: HarvestLevel;
  readonly meaning: string;
  readonly detail: string;
}): JSX.Element {
  return (
    <Stack gap={0}>
      <Group gap={6} wrap="wrap">
        <Text span size="sm">
          {name} County
        </Text>
        <LevelName level={level} meaning={meaning} />
      </Group>
      <Text size="xs" c="dimmed">
        {detail}
      </Text>
    </Stack>
  );
}

function SourceNote({ nearby, lead }: { readonly nearby: NearbyHarvest; readonly lead: string }): JSX.Element {
  return (
    <Text size="xs" c="dimmed">
      {lead}{' '}
      <Anchor href={nearby.source.url} target="_blank" rel="noopener noreferrer" size="xs">
        {nearby.source.name} ↗
      </Anchor>
    </Text>
  );
}

/**
 * Everything behind a bear line: the WMA's own seasons, each county's level and figure, the zone's
 * total, what "County-wide" means, and DNR's source.
 */
function BearDetail({ nearby }: { readonly nearby: NearbyBearHarvest }): JSX.Element {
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
          <WideHeading badge="County-wide">In its counties</WideHeading>
          {counted.map((c) =>
            c.level === null || c.per_100_sq_mi === null ? null : (
              <CountyRow
                key={c.name}
                name={c.name}
                level={c.level}
                meaning={BEAR_LEVEL_MEANINGS[c.level]}
                detail={`${per100Label(c.per_100_sq_mi)} · ${seasonsList(c.seasons)}`}
              />
            ),
          )}
          <Text size="xs" c="dimmed">
            {COUNTY_WIDE_NOTE}
          </Text>
        </Stack>
      )}
      {nearby.zone && (
        <Stack gap={2}>
          <WideHeading badge="Zone-wide">
            {REGION_NAMES[nearby.zone.region]}: {aboutCount(nearby.zone.per_year)} bears a year (
            {seasonsSpan(nearby.zone.seasons)})
          </WideHeading>
          <Text size="xs" c="dimmed">
            {nearby.counties
              .filter((c) => c.level === null)
              .map((c) => `${c.name} County`)
              .join(', ')}
            . {ZONE_WIDE_NOTE}
          </Text>
        </Stack>
      )}
      <SourceNote nearby={nearby} lead="Legal harvest as DNR reports it, never a chance of success." />
    </Stack>
  );
}

/** What Game Check counts on the WMA itself, in words (the plan's decision 10). */
function turkeyLandHeading(land: NonNullable<NearbyTurkeyHarvest['land']>): string {
  if (land.kind === 'count') return `On this WMA: ${aboutCount(land.per_year)} gobblers a spring`;
  if (land.kind === 'few') return 'On this WMA: a few gobblers a spring';
  return `On this WMA: no gobblers reported (${springsSpan(land.springs)})`;
}

/**
 * Everything behind a turkey line: Game Check on the WMA (springs; per sq mi only with enough birds
 * on enough land), each county's level and figure, the regions' brood survey, and the source.
 */
function TurkeyDetail({ nearby }: { readonly nearby: NearbyTurkeyHarvest }): JSX.Element {
  const counted = nearby.counties.filter((c) => c.level !== null);
  const { land } = nearby;
  return (
    <Stack gap="xs">
      {land && (
        <Stack gap={2}>
          <Text size="sm" fw={600}>
            {turkeyLandHeading(land)}
          </Text>
          <Text size="xs" c="dimmed">
            {land.per_sq_mi === null ? '' : `${perSqMiLabel(land.per_sq_mi)} · `}
            {springsList(land.springs)} (Game Check: {land.source_names.join(', ')})
          </Text>
        </Stack>
      )}
      {counted.length > 0 && (
        <Stack gap={4}>
          <WideHeading badge="County-wide">In its counties</WideHeading>
          {counted.map((c) =>
            c.level === null || c.per_sq_mi === null ? null : (
              <CountyRow
                key={c.name}
                name={c.name}
                level={c.level}
                meaning={TURKEY_LEVEL_MEANINGS[c.level]}
                detail={`${perSqMiLabel(c.per_sq_mi)} · ${springsList(c.springs)}`}
              />
            ),
          )}
          <Text size="xs" c="dimmed">
            {COUNTY_WIDE_NOTE}
          </Text>
        </Stack>
      )}
      {nearby.brood.length > 0 && (
        <Stack gap={2}>
          <WideHeading badge="Region-wide">Brood survey</WideHeading>
          {nearby.brood.map((b) => (
            <Text key={b.region} size="sm">
              {broodLine(b)}
            </Text>
          ))}
          <Text size="xs" c="dimmed">
            {REGION_WIDE_NOTE}
          </Text>
        </Stack>
      )}
      <SourceNote nearby={nearby} lead="Gobblers hunters reported through Game Check, never a chance of success." />
    </Stack>
  );
}

/** Everything behind the line, for either animal. */
export function NearbyHarvestDetail({ nearby }: { readonly nearby: NearbyHarvest }): JSX.Element {
  return nearby.animal === 'Bear' ? <BearDetail nearby={nearby} /> : <TurkeyDetail nearby={nearby} />;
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
  const noun = animalNoun(nearby);
  const Icon = nearby.animal === 'Bear' ? IconPaw : IconFeather;
  // A line without a value ("A few gobblers reported on this WMA") keeps its lead in the table.
  const showLead = !compact || line.value === '';
  return (
    <Group gap={4} wrap="nowrap" align="flex-start" role="group" aria-label={`${noun} harvest around this area`}>
      {!compact && <Icon size={15} aria-hidden style={{ flexShrink: 0, marginTop: 3 }} />}
      <Group gap={6} wrap="wrap">
        {showLead && (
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
          line.value !== '' && (
            <Text span size="sm">
              {line.value}
            </Text>
          )
        )}
        <Popover position="bottom" shadow="md" withinPortal withArrow width={340}>
          <Popover.Target>
            <UnstyledButton
              className={classes.info}
              aria-label={`${label}: ${noun.toLowerCase()} harvest details`}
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

/** The area page's panel (Harvest tab, Bear or Turkey): the detail, always open, under a heading. */
export function AreaNearbyPanel({ nearby }: { readonly nearby: NearbyHarvest }): JSX.Element {
  const headingId = useId();
  return (
    <Stack gap={6} component="section" aria-labelledby={headingId}>
      <Title order={2} size="h5" id={headingId}>
        {animalNoun(nearby)} harvest around this area
      </Title>
      <NearbyHarvestDetail nearby={nearby} />
    </Stack>
  );
}
