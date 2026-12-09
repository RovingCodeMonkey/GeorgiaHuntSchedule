import { Badge, Group, Stack, Text, Tooltip } from '@mantine/core';
import { IconDeer } from '@tabler/icons-react';
import type { JSX } from 'react';
import type { HuntDto, LandRut } from '../../api/client';
import { daysSummary, SUMMARY_RUNS } from '../../marks/days';
import { markDays } from '../../marks/marks';
import { useMarkLookup } from '../../marks/useMarks';
import {
  LESS_CERTAIN_NOTE,
  partLabel,
  RUT_COLORS,
  rutCellRows,
  rutLines,
  rutWindow,
  stagesLabel,
  type RutPartLine,
  type RutStageKey,
  type RutWindow,
} from '../../rut/rut';
import { daysLabel } from '../../search/format';
import type { DateWindow } from '../../search/when';
import classes from './rut.module.css';

/** A stage's colour, always beside its name. */
export function RutSwatch({ stage }: { readonly stage: RutStageKey }): JSX.Element {
  return <span className={classes.swatch} style={{ backgroundColor: RUT_COLORS[stage] }} aria-hidden />;
}

/** "▪▪ Seeking & chasing → Peak breeding": a swatch per stage covered, then their names. */
export function RutStages({ stages }: { readonly stages: readonly RutStageKey[] }): JSX.Element {
  return (
    <Group gap={4} wrap="nowrap" component="span">
      {stages.map((s) => (
        <RutSwatch key={s} stage={s} />
      ))}
      <Text span size="sm">
        {stagesLabel(stages)}
      </Text>
    </Group>
  );
}

/** The low-sample note: a tag whose tooltip (hover, focus or tap) says why. */
export function LessCertainTag(): JSX.Element {
  return (
    <Tooltip label={LESS_CERTAIN_NOTE} multiline w={260} withArrow events={{ hover: true, focus: true, touch: true }}>
      <Badge size="xs" variant="outline" color="gray" tabIndex={0} className={classes.lessCertain}>
        Less certain
      </Badge>
    </Tooltip>
  );
}

/** The line's name for screen readers: which days it describes. */
const WINDOW_LABELS: Readonly<Record<RutWindow['source'], string>> = {
  mark: 'Rut on your days',
  search: 'Rut on your dates',
  hunt: 'Rut during the hunt',
};

/** The visible lead-in: "Your days:", "Nov 10:", nothing for the whole hunt, "Peak:" without days. */
function leadIn(window: RutWindow | null): string | null {
  if (!window) return 'Peak:';
  if (window.source === 'mark') return 'Your days:';
  return window.source === 'search' ? `${daysLabel(window.from, window.to)}:` : null;
}

/** One part: "▪ Peak breeding (Jones Co.)", or "▪ Nov 3" (its peak week) without days. */
function PartText({ line, named }: { readonly line: RutPartLine; readonly named: boolean }): JSX.Element {
  return (
    <Group gap={4} wrap="wrap" component="span">
      {line.stages.length > 0 ? (
        <RutStages stages={line.stages} />
      ) : (
        <Group gap={4} wrap="nowrap" component="span">
          <RutSwatch stage="peak" />
          <Text span size="sm">
            {daysLabel(line.peak, line.peak)}
          </Text>
        </Group>
      )}
      {named && (
        <Text span size="sm" c="dimmed">
          ({partLabel(line.part)})
        </Text>
      )}
      {line.part.low_sample && <LessCertainTag />}
    </Group>
  );
}

export interface RutLineProps {
  readonly rut: LandRut;
  /** The hunt year the dates fall in. */
  readonly season: number;
  /** The days described; null shows each part's peak week instead. */
  readonly window: RutWindow | null;
}

/**
 * The rut line, one data line on a card (DESIGN.md's line budget): every part of the area, never an
 * average, each named by its counties when there are several.
 */
export function RutLine({ rut, season, window }: RutLineProps): JSX.Element {
  const lines = rutLines(rut, season, window);
  const name = window
    ? `${WINDOW_LABELS[window.source]} (${window.ranges ? daysSummary(window.ranges, SUMMARY_RUNS) : daysLabel(window.from, window.to)})`
    : 'Deer rut peak weeks';
  const lead = leadIn(window);
  return (
    <Group gap={4} wrap="nowrap" align="flex-start" role="group" aria-label={name}>
      <IconDeer size={15} aria-hidden style={{ flexShrink: 0, marginTop: 3 }} />
      <Group gap={6} wrap="wrap">
        {lead && (
          <Text span size="sm" c="dimmed">
            {lead}
          </Text>
        )}
        {lines.map((line, i) => (
          <Group key={`${line.part.peak_start}:${String(line.part.low_sample)}`} gap={6} wrap="nowrap">
            {i > 0 && (
              <Text span size="sm" c="dimmed" aria-hidden>
                ·
              </Text>
            )}
            <PartText line={line} named={lines.length > 1} />
          </Group>
        ))}
      </Group>
    </Group>
  );
}

/** The days a hunt's rut line describes: the user's Going days, else the search's dates, else the hunt. */
function useHuntRutWindow(hunt: HuntDto, dates: DateWindow): RutWindow | null {
  const mark = useMarkLookup().markOf(hunt.id);
  return rutWindow(hunt, mark?.status === 'going' ? markDays(mark) : null, dates);
}

/** A card's rut line (Deer hunts at a land with rut data; nothing otherwise). */
export function HuntRutLine({
  hunt,
  dates,
}: {
  readonly hunt: HuntDto;
  readonly dates: DateWindow;
}): JSX.Element | null {
  const window = useHuntRutWindow(hunt, dates);
  if (!hunt.rut) return null;
  return <RutLine rut={hunt.rut} season={hunt.season_start_year} window={window} />;
}

/** Parts listed in a table cell; more are summed up as "+N more parts". */
const CELL_PARTS = 3;

/**
 * The table's Rut cell: a short row per distinct reading of the area's parts (their counties in a
 * tooltip), so a hunt that matched through one county never shows only another county's stage.
 */
export function RutCell({ hunt, dates }: { readonly hunt: HuntDto; readonly dates: DateWindow }): JSX.Element | null {
  const window = useHuntRutWindow(hunt, dates);
  if (!hunt.rut) return null;
  const rows = rutCellRows(rutLines(hunt.rut, hunt.season_start_year, window), window !== null);
  const hidden = rows.length - CELL_PARTS;
  return (
    <Stack gap={2}>
      {rows.slice(0, CELL_PARTS).map((row) => (
        <Group key={row.counties.join(',')} gap={6} wrap="nowrap">
          <Tooltip label={partLabel(row)} withArrow events={{ hover: true, focus: true, touch: true }}>
            <span tabIndex={0} style={{ whiteSpace: 'nowrap' }}>
              {window ? (
                <RutStages stages={row.stages} />
              ) : (
                <Group gap={4} wrap="nowrap" component="span">
                  <RutSwatch stage="peak" />
                  <Text span size="sm">
                    Peak from {daysLabel(row.peak, row.peak)}
                  </Text>
                </Group>
              )}
            </span>
          </Tooltip>
          {row.lowSample && <LessCertainTag />}
        </Group>
      ))}
      {hidden > 0 && (
        <Text size="xs" c="dimmed">
          +{hidden} more {hidden === 1 ? 'part' : 'parts'}
        </Text>
      )}
    </Stack>
  );
}
