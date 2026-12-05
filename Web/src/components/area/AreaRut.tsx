import { Anchor, Group, Paper, Stack, Table, Text, Title, Tooltip } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import dayjs from 'dayjs';
import { useId, type JSX, type ReactNode } from 'react';
import type { HuntDto, LandRut } from '../../api/client';
import { rutBands, rutMonths } from '../../area/rut';
import { monthTicks, timelineWindow, todayAt } from '../../area/timeline';
import { useBreakpoints } from '../layout/useBreakpoints';
import { partLabel, RUT_COLORS, RUT_STAGES } from '../../rut/rut';
import { daysLabel, weekdayLabel } from '../../search/format';
import { AboutRutModal } from '../rut/AboutRutModal';
import { LessCertainTag, RutSwatch } from '../rut/RutTags';
import timeline from './SeasonTimeline.module.css';
import classes from './AreaRut.module.css';

/**
 * The land's deer rut: a strip of stage bands per part of the area, then every stage's dates per
 * part. Stages are estimates; the panel says so. Where the season timeline shows (tablets and up)
 * the strip uses its axis, so the two line up; on phones it spans only the rut's own months.
 */
export function AreaRut({
  rut,
  season,
  hunts,
  today,
}: {
  readonly rut: LandRut;
  readonly season: number;
  readonly hunts: readonly HuntDto[];
  readonly today: string;
}): JSX.Element {
  const headingId = useId();
  const [about, { open, close }] = useDisclosure(false);
  const { isTablet } = useBreakpoints();
  const window = (isTablet ? null : rutMonths(rut, season)) ?? timelineWindow(season, hunts);
  const axis = { months: monthTicks(window), today: todayAt(window, today) };
  const strips = rutBands(window, rut, season);
  const pct = (x: number): string => `${(x * 100).toFixed(3)}%`;
  const named = strips.length > 1;

  return (
    <Paper withBorder radius="md" p="md" component="section" aria-labelledby={headingId}>
      <Stack gap="xs">
        <Group justify="space-between" align="baseline" gap="xs">
          <Title order={2} size="h5" id={headingId}>
            Deer rut
          </Title>
          <Text size="xs" c="dimmed">
            Estimates from DNR&apos;s county rut map ·{' '}
            <Anchor component="button" type="button" size="xs" onClick={open}>
              About the rut map
            </Anchor>
          </Text>
        </Group>
        <Group gap="sm" role="group" aria-label="Rut stages">
          {RUT_STAGES.map((s) => (
            <Group key={s.key} gap={4} wrap="nowrap">
              <RutSwatch stage={s.key} />
              <Text span size="xs">
                {s.label}
              </Text>
            </Group>
          ))}
        </Group>
        <div className={timeline.grid}>
          <span />
          <div className={timeline.months} aria-hidden>
            {axis.months.map((m) => (
              <span key={`${m.label}-${String(m.at)}`} className={timeline.month} style={{ left: pct(m.at) }}>
                {m.label}
              </span>
            ))}
          </div>
          {strips.map(({ part, bands }) => {
            const label = named ? partLabel(part) : 'Whole area';
            return (
              <StripRow key={`${part.peak_start}:${String(part.low_sample)}`} label={label}>
                {bands.map(({ stage, left, width }) => {
                  const name = `${label}, ${stage.label}: ${daysLabel(stage.from, stage.to)}`;
                  return (
                    <Tooltip key={stage.key} label={name} withArrow>
                      <span
                        className={classes.band}
                        style={{ left: pct(left), width: pct(width), backgroundColor: RUT_COLORS[stage.key] }}
                        role="img"
                        aria-label={name}
                        tabIndex={0}
                      />
                    </Tooltip>
                  );
                })}
                {axis.today !== null && (
                  <span className={timeline.today} style={{ left: pct(axis.today) }} aria-hidden />
                )}
              </StripRow>
            );
          })}
        </div>
        {axis.today !== null && (
          <Text size="xs" c="dimmed">
            <Text span c="orange.6" fw={700}>
              |
            </Text>{' '}
            Today, {weekdayLabel(today)}
          </Text>
        )}
        <Table.ScrollContainer minWidth={strips.length > 2 ? 140 + strips.length * 110 : 0}>
          <Table fz="sm" verticalSpacing={4} aria-label="Stage dates">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Stage</Table.Th>
                {strips.map(({ part }) => (
                  <Table.Th key={`${part.peak_start}:${String(part.low_sample)}`}>
                    <Group gap={6}>
                      {named ? partLabel(part) : 'Dates'}
                      {part.low_sample && <LessCertainTag />}
                    </Group>
                  </Table.Th>
                ))}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {RUT_STAGES.map((s, i) => (
                <Table.Tr key={s.key}>
                  <Table.Td>
                    <Group gap={6} wrap="nowrap">
                      <RutSwatch stage={s.key} />
                      {s.label}
                    </Group>
                  </Table.Td>
                  {strips.map(({ part, stages }) => {
                    const dates = stages[i];
                    return (
                      <Table.Td key={`${part.peak_start}:${String(part.low_sample)}`} style={{ whiteSpace: 'nowrap' }}>
                        {dates ? daysLabel(dates.from, dates.to) : '—'}
                      </Table.Td>
                    );
                  })}
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
        <Text size="xs" c="dimmed">
          Peak breeding starts {peakSentence(strips.map((s) => s.stages.find((d) => d.key === 'peak')?.from ?? null))}.
          Weather and the moon shift deer from year to year, so treat these dates as a guide.
        </Text>
      </Stack>
      <AboutRutModal opened={about} onClose={close} />
    </Paper>
  );
}

/** "Nov 3" or "between Oct 27 and Nov 3". */
function peakSentence(peaks: readonly (string | null)[]): string {
  const dates = peaks.filter((p): p is string => p !== null).sort();
  const first = dates[0];
  const last = dates.at(-1);
  if (first === undefined || last === undefined) return 'at no known date';
  const label = (iso: string): string => dayjs(iso).format('MMM D');
  return first === last ? `on ${label(first)}` : `between ${label(first)} and ${label(last)}`;
}

function StripRow({ label, children }: { readonly label: string; readonly children: ReactNode }): JSX.Element {
  return (
    <>
      <Text size="sm" truncate title={label}>
        {label}
      </Text>
      <div className={timeline.track}>{children}</div>
    </>
  );
}
