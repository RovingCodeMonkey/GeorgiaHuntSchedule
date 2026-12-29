/** A season page's areas, A to Z: a table, or on phones a card with a row for each area. */
import type { GEORGIA_SEASON_ANIMALS } from '@ga-hunts/api/season-animals';
import { Button, Paper, Stack, Table, Text, Title, VisuallyHidden } from '@mantine/core';
import { useId, useState, type JSX } from 'react';
import type { SeasonArea, SeasonLine } from '../../api/client';
import { areaPageLink, SEARCH_LINK } from '../../app/addresses';
import { areaSearchLink } from '../../area/seasons';
import classes from '../../pages/Seasons.module.css';
import { AnchorLink } from '../AnchorLink';
import { useBreakpoints } from '../layout/useBreakpoints';
import { DaysList } from './DaysList';

/** Areas shown before "Show all": the rest are for someone who looks for one, and make a long page. */
const FIRST_AREAS = 20;

export function SeasonAreas({
  animal,
  areas,
  season,
}: {
  readonly animal: (typeof GEORGIA_SEASON_ANIMALS)[number];
  readonly areas: readonly SeasonArea[];
  /** The hunt year for the links, when it isn't the latest. */
  readonly season: number | undefined;
}): JSX.Element {
  const headingId = useId();
  const { isTablet } = useBreakpoints();
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? areas : areas.slice(0, FIRST_AREAS);
  const severalAnimals = animal.animals.length > 1;
  const rowProps = { animal, severalAnimals, season };

  return (
    <Stack gap="xs" component="section" aria-labelledby={headingId}>
      <Title order={3} size="h4" id={headingId}>
        Dates by area
      </Title>
      <Text size="sm" c="dimmed">
        {areas.length === 0
          ? `No public land has ${animal.word} hunting in the booklet.`
          : `Public land with ${animal.word} hunting in the booklet, A to Z. Sign-in and other rules are on each area’s page.`}
      </Text>
      {areas.length > 0 && (
        <Paper withBorder radius="md" className={classes.card}>
          {isTablet ? (
            <Table verticalSpacing="xs" aria-labelledby={headingId}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th scope="col">Area</Table.Th>
                  <Table.Th scope="col">County</Table.Th>
                  <Table.Th scope="col">Dates</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {shown.map((area) => (
                  <Table.Tr key={area.id ?? area.name} style={{ verticalAlign: 'top' }}>
                    <Table.Td>
                      <AreaName area={area} season={season} />
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">{area.counties.join(', ')}</Text>
                    </Table.Td>
                    <Table.Td>
                      <Lines area={area} {...rowProps} />
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          ) : (
            shown.map((area) => (
              <div key={area.id ?? area.name} className={classes.row}>
                <AreaName area={area} season={season} />
                {area.counties.length > 0 && (
                  <Text size="xs" c="dimmed" mb={4}>
                    {area.counties.join(', ')} Co.
                  </Text>
                )}
                <Lines area={area} {...rowProps} />
              </div>
            ))
          )}
        </Paper>
      )}
      {!showAll && areas.length > FIRST_AREAS && (
        <Button
          variant="light"
          style={{ alignSelf: 'flex-start' }}
          onClick={() => {
            setShowAll(true);
          }}
        >
          Show all {areas.length} areas
        </Button>
      )}
    </Stack>
  );
}

function AreaName({ area, season }: { readonly area: SeasonArea; readonly season: number | undefined }): JSX.Element {
  if (area.id === null) return <Text fw={500}>{area.name}</Text>;
  return (
    <AnchorLink {...areaPageLink(area.id, area.name)} search={{ season }} fw={500}>
      {area.name}
    </AnchorLink>
  );
}

function Lines({
  area,
  animal,
  severalAnimals,
  season,
}: {
  readonly area: SeasonArea;
  readonly animal: (typeof GEORGIA_SEASON_ANIMALS)[number];
  readonly severalAnimals: boolean;
  readonly season: number | undefined;
}): JSX.Element {
  const differ =
    area.id === null ? undefined : (
      <AnchorLink
        {...SEARCH_LINK}
        search={{ ...areaSearchLink(area.id, season), animal: [...animal.animals] }}
        size="xs"
      >
        rules differ <VisuallyHidden>at {area.name}: see the hunts</VisuallyHidden>
      </AnchorLink>
    );
  return (
    <Stack gap={6}>
      {byPlace(area.lines).map(({ place, lines }) => (
        <Stack key={place} gap={6}>
          {place !== '' && lettersOf(place) !== lettersOf(area.name) && (
            <Text size="xs" fw={500}>
              {place}
            </Text>
          )}
          {lines.map((line, i) => (
            <div key={i}>
              <LineName line={line} severalAnimals={severalAnimals} />
              <DaysList days={line.days} differ={differ} />
            </div>
          ))}
        </Stack>
      ))}
    </Stack>
  );
}

/** The booklet writes a name's spaces and dashes in more ways than one. */
const lettersOf = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** The lines of each part of an area together, so its name, often long, is said once. The whole area's come first. */
function byPlace(lines: readonly SeasonLine[]): { place: string; lines: SeasonLine[] }[] {
  const places = [...new Set(lines.map((l) => l.place))].sort((a, b) => Number(a !== '') - Number(b !== ''));
  return places.map((place) => ({ place, lines: lines.filter((l) => l.place === place) }));
}

/** "Archery", "Duck"; nothing when the page's own animal is all there is to say. */
function LineName({
  line,
  severalAnimals,
}: {
  readonly line: SeasonLine;
  readonly severalAnimals: boolean;
}): JSX.Element | null {
  const name = [
    ...(severalAnimals ? [line.animal] : []),
    ...(line.weapon === null ? [] : [line.weapon]),
  ].join(' · ');
  if (name === '') return null;
  return (
    <Text size="xs" c="dimmed">
      {name}
    </Text>
  );
}
