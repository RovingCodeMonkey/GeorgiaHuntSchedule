/** A season page's statewide side: the zones as a table (phones: a card for each), and the other dates as rows. */
import { Group, Paper, Stack, Table, Text, Title } from '@mantine/core';
import { useId, type JSX } from 'react';
import type { SeasonDays, SeasonLine, ZoneTable } from '../../api/client';
import { SEARCH_LINK } from '../../app/addresses';
import classes from '../../pages/Seasons.module.css';
import type { SearchState } from '../../search/schema';
import { AnchorLink } from '../AnchorLink';
import { useBreakpoints } from '../layout/useBreakpoints';
import { DaysList } from './DaysList';

/** The statewide search for the animal, where each hunt's own rules are. */
interface SearchProps {
  readonly search: SearchState;
}

const anyVaries = (days: readonly SeasonDays[]): boolean => days.some((d) => d.varies);

export function ZoneDates({ zones, search }: { readonly zones: ZoneTable } & SearchProps): JSX.Element {
  const headingId = useId();
  const { isTablet } = useBreakpoints();
  const { weapons, rows, notes } = zones;
  return (
    <Stack gap="xs" component="section" aria-labelledby={headingId}>
      <Title order={3} size="h4" id={headingId}>
        Dates by zone
      </Title>
      <Paper withBorder radius="md" className={classes.card}>
        {isTablet ? (
          <Table verticalSpacing="xs" aria-labelledby={headingId}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th scope="col">Zone</Table.Th>
                {weapons.map((weapon) => (
                  <Table.Th key={weapon} scope="col">
                    {weapon}
                  </Table.Th>
                ))}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows.map((row) => (
                <Table.Tr key={row.zone} style={{ verticalAlign: 'top' }}>
                  <Table.Th scope="row">
                    {row.zone}
                    <Notes notes={row.notes} />
                  </Table.Th>
                  {row.cells.map((days, i) => (
                    <Table.Td key={weapons[i]}>
                      <ZoneDays days={days} />
                    </Table.Td>
                  ))}
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        ) : (
          rows.map((row) => (
            <div key={row.zone} className={classes.row}>
              <Text fw={600}>{row.zone} Zone</Text>
              {row.cells.map((days, i) =>
                days.length === 0 ? null : (
                  <Group key={weapons[i]} justify="space-between" align="flex-start" wrap="nowrap" gap="sm">
                    <Text size="sm">{weapons[i]}</Text>
                    <DaysList days={days} align="right" />
                  </Group>
                ),
              )}
              <Notes notes={row.notes} />
            </div>
          ))
        )}
      </Paper>
      <Notes notes={notes} />
      <Text size="sm" c="dimmed">
        {rows.some((r) => r.cells.some(anyVaries)) &&
          'Where it says “rules differ”, the rules change within the season: see the hunts. '}
        <AnchorLink {...SEARCH_LINK} search={{ ...search, view: 'map' }} size="sm" underline="always">
          Find your county’s zone
        </AnchorLink>
      </Text>
    </Stack>
  );
}

function ZoneDays({ days }: { readonly days: readonly SeasonDays[] }): JSX.Element {
  if (days.length > 0) return <DaysList days={days} />;
  return (
    <Text size="sm" c="dimmed">
      Not listed
    </Text>
  );
}

export function StatewideDates({
  title,
  lines,
  search,
}: { readonly title: string; readonly lines: readonly SeasonLine[] } & SearchProps): JSX.Element {
  const headingId = useId();
  const severalAnimals = new Set(lines.map((l) => l.animal)).size > 1;
  return (
    <Stack gap="xs" component="section" aria-labelledby={headingId}>
      <Title order={3} size="h4" id={headingId}>
        {title}
      </Title>
      <Paper withBorder radius="md" className={classes.card}>
        {lines.map((line, i) => (
          <Group key={i} justify="space-between" align="flex-start" wrap="nowrap" gap="sm" className={classes.row}>
            <div>
              <Text size="sm" fw={500}>
                {[
                  ...(severalAnimals ? [line.animal] : []),
                  ...(line.place === '' ? (severalAnimals && line.weapon === null ? [] : ['Statewide']) : [line.place]),
                  ...(line.weapon === null ? [] : [line.weapon]),
                ].join(' · ')}
              </Text>
              <Notes notes={line.notes} />
            </div>
            <DaysList days={line.days} align="right" />
          </Group>
        ))}
      </Paper>
      <AnchorLink {...SEARCH_LINK} search={{ ...search, view: 'list' }} size="sm">
        These hunts in the search
      </AnchorLink>
    </Stack>
  );
}

/** The booklet's own words. */
function Notes({ notes }: { readonly notes: readonly string[] }): JSX.Element {
  return (
    <>
      {notes.map((note) => (
        <Text key={note} size="xs" c="dimmed" fw={400}>
          {note}
        </Text>
      ))}
    </>
  );
}
