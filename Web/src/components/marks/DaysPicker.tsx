import '@mantine/core/styles/NumberInput.layer.css';
import '@mantine/dates/styles.layer.css';
import { Button, Group, NumberInput, Stack, Text } from '@mantine/core';
import { DatePicker } from '@mantine/dates';
import { useState, type JSX } from 'react';
import {
  daysSummary,
  firstDays,
  nextWeekend,
  openingWeekend,
  rangesOf,
  SUMMARY_RUNS,
  weekendDays,
  wholeHunt,
} from '../../marks/days';

/** The "First N days" quick pick: 1 to this many, 5 to begin with. */
const MAX_FIRST_DAYS = 14;
const DEFAULT_FIRST_DAYS = 5;

/** A day booked by another Going hunt: an amber bar under the number, named in its title. */
const BOOKED_STYLE = { boxShadow: 'inset 0 -3px 0 var(--mantine-color-yellow-6)' } as const;

export interface DaysPickerProps {
  /** The hunt's own dates: nothing outside them can be picked. */
  readonly start: string;
  readonly end: string;
  /** The picked days (ISO, any order). */
  readonly value: readonly string[];
  readonly onChange: (days: string[]) => void;
  /** What the picked line says with nothing picked ("No days picked: the whole hunt."). */
  readonly emptyText: string;
  /** Days booked elsewhere → what they are booked for (marked on the calendar). */
  readonly booked?: (day: string) => string | null;
  /** Today (ISO), for "Next weekend". */
  readonly today: string;
  /** Two months side by side (wide screens), else one. */
  readonly wide: boolean;
  /** Phone sizes: at least 44 px tall targets. */
  readonly touch: boolean;
  /** The small calendar's form: one month and two quick picks (Whole hunt, All weekends). */
  readonly compact?: boolean;
  /** The month shown first (any day in it); default the first picked day, else the hunt's start. */
  readonly month?: string;
}

/**
 * Days on a calendar, tapped one by one, plus quick picks: the whole hunt, the opening or next
 * weekend, every weekend, the first N days (each adds to what is picked), or clear. Days booked by
 * another Going hunt carry an amber bar (the sheet's overlap line says which). `compact` (the
 * calendar's small calendar) keeps one month and the two quick picks Whole hunt and All weekends.
 * Lazy only (`@mantine/dates`): used by the plan sheet and the small calendar.
 */
export function DaysPicker({
  start,
  end,
  value,
  onChange,
  emptyText,
  booked,
  today,
  wide,
  touch,
  compact = false,
  month,
}: DaysPickerProps): JSX.Element {
  const [count, setCount] = useState(DEFAULT_FIRST_DAYS);
  const add = (days: readonly string[]): void => {
    onChange([...new Set([...value, ...days])].sort());
  };
  const size = touch ? 'sm' : 'compact-sm';
  const style = touch ? { minHeight: 44 } : undefined;
  const opening = openingWeekend(start, end);
  const next = nextWeekend(start, end, today);
  const pick = (label: string, days: readonly string[], replace = false): JSX.Element => (
    <Button
      size={size}
      style={style}
      variant="light"
      disabled={days.length === 0}
      onClick={() => {
        if (replace) onChange([...days]);
        else add(days);
      }}
    >
      {label}
    </Button>
  );
  const ranges = rangesOf(value);
  return (
    <Stack gap="xs">
      <Group gap="xs" wrap="wrap" role="group" aria-label="Quick picks">
        {pick('Whole hunt', wholeHunt(start, end), true)}
        {compact ? (
          pick('All weekends', weekendDays(start, end))
        ) : (
          <>
            {pick('Opening weekend', opening)}
            {next.length > 0 && next.join() !== opening.join() && pick('Next weekend', next)}
            {pick('All weekends', weekendDays(start, end))}
            <FirstDays count={count} setCount={setCount} pick={pick} start={start} end={end} touch={touch} />
            <Button
              size={size}
              style={style}
              variant="subtle"
              color="gray"
              disabled={value.length === 0}
              onClick={() => {
                onChange([]);
              }}
            >
              Clear
            </Button>
          </>
        )}
      </Group>
      <Group justify="center">
        <DatePicker
          type="multiple"
          value={[...value]}
          onChange={(picked) => {
            onChange([...picked].sort());
          }}
          minDate={start}
          maxDate={end}
          defaultDate={month ?? value[0] ?? start}
          numberOfColumns={wide && !compact ? 2 : 1}
          firstDayOfWeek={1}
          size={touch ? 'lg' : 'sm'}
          getDayProps={(day) => {
            const why = booked?.(day) ?? null;
            return why ? { style: BOOKED_STYLE, title: why } : {};
          }}
        />
      </Group>
      <Text size="sm" aria-live="polite">
        {value.length === 0
          ? emptyText
          : `Picked: ${String(value.length)} ${value.length === 1 ? 'day' : 'days'} · ${daysSummary(ranges, SUMMARY_RUNS)}`}
      </Text>
    </Stack>
  );
}

/** "First 5 days", with how many. */
function FirstDays({
  count,
  setCount,
  pick,
  start,
  end,
  touch,
}: {
  readonly count: number;
  readonly setCount: (n: number) => void;
  readonly pick: (label: string, days: readonly string[]) => JSX.Element;
  readonly start: string;
  readonly end: string;
  readonly touch: boolean;
}): JSX.Element {
  return (
    <Group gap={4} wrap="nowrap">
      {pick(`First ${String(count)} ${count === 1 ? 'day' : 'days'}`, firstDays(start, end, count))}
      <NumberInput
        size={touch ? 'sm' : 'xs'}
        w={64}
        min={1}
        max={MAX_FIRST_DAYS}
        clampBehavior="strict"
        allowDecimal={false}
        aria-label="How many first days"
        value={count}
        onChange={(n) => {
          const parsed = typeof n === 'number' ? n : Number.parseInt(n, 10);
          if (Number.isFinite(parsed)) setCount(Math.min(MAX_FIRST_DAYS, Math.max(1, parsed)));
        }}
      />
    </Group>
  );
}
