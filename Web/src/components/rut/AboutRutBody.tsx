import { Anchor, Group, Stack, Table, Text, Title } from '@mantine/core';
import dayjs from 'dayjs';
import type { JSX } from 'react';
import type { RutResponse } from '../../api/client';
import { RutSwatch } from './RutTags';

/** "4 weeks before the peak week": when a stage starts, in words. */
function offsetLabel(days: number): string {
  if (days === 0) return 'First day of the peak week';
  const weeks = Math.abs(days) / 7;
  const amount = Number.isInteger(weeks)
    ? `${String(weeks)} week${weeks === 1 ? '' : 's'}`
    : `${String(Math.abs(days))} days`;
  return `${amount} ${days < 0 ? 'before' : 'after'} the peak week`;
}

/** Counties grouped by peak week, earliest first. */
function byWeek(counties: RutResponse['counties']): { week: string; counties: RutResponse['counties'] }[] {
  const groups = new Map<string, RutResponse['counties'][number][]>();
  for (const c of counties) groups.set(c.peak_start, [...(groups.get(c.peak_start) ?? []), c]);
  return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([week, list]) => ({ week, counties: list }));
}

/** What "About the rut map" says. A file of its own, loaded once it is opened: the filter with its link is on the first page. */
export default function AboutRutBody({
  data,
  source,
}: {
  readonly data: RutResponse;
  readonly source: NonNullable<RutResponse['source']>;
}): JSX.Element {
  const lowSample = data.counties.filter((c) => c.low_sample).map((c) => c.county);
  return (
    <Stack gap="sm">
      <Text size="sm">
        Each county&apos;s week of peak deer movement comes from{' '}
        <Anchor href={source.url} target="_blank" rel="noopener noreferrer" size="sm">
          {source.name}
        </Anchor>
        {source.pdf && (
          <>
            {' '}
            (
            <Anchor href={source.pdf} target="_blank" rel="noopener noreferrer" size="sm">
              PDF
            </Anchor>
            )
          </>
        )}
        . The week is the same every year.
      </Text>
      {source.method && (
        <Text size="sm" c="dimmed">
          {source.method}
        </Text>
      )}
      <Text size="sm">
        The stages are our estimate, two weeks each, counted from the county&apos;s own peak week. Weather and the moon
        shift deer from year to year, so treat the dates as a guide. Always check the official regulations for season
        dates.
      </Text>
      <Table fz="sm" verticalSpacing={4}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Stage</Table.Th>
            <Table.Th>Starts</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {data.stages.map((s) => (
            <Table.Tr key={s.key}>
              <Table.Td>
                <Group gap={6} wrap="nowrap">
                  <RutSwatch stage={s.key} />
                  {s.label}
                </Group>
              </Table.Td>
              <Table.Td>{offsetLabel(s.from)}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      {lowSample.length > 0 && (
        <Text size="sm">
          <Text span fw={600} size="sm">
            Less certain:
          </Text>{' '}
          {lowSample.join(', ')}. DNR had few records for these counties, so their rut dates are rough estimates.
        </Text>
      )}
      <Title order={3} size="h5">
        Peak week by county
      </Title>
      <Table fz="sm" verticalSpacing={4}>
        <Table.Tbody>
          {byWeek(data.counties).map(({ week, counties }) => (
            <Table.Tr key={week}>
              <Table.Td style={{ whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                {dayjs(`2000-${week}`).format('MMM D')}
              </Table.Td>
              <Table.Td>
                {counties.map((c) => (c.low_sample ? `${c.county} (less certain)` : c.county)).join(', ')}
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Stack>
  );
}
