import '@mantine/dates/styles.css';
import { Button, Group, NumberInput, Stack, Text } from '@mantine/core';
import { DatePicker } from '@mantine/dates';
import { useMediaQuery } from '@mantine/hooks';
import { useState, type JSX } from 'react';
import { daysSummary, firstDays, rangesOf, SUMMARY_RUNS, weekendDays, type DayRange } from '../../marks/days';

/** The "First N days" quick pick: 1 to this many, 5 to begin with. */
const MAX_FIRST_DAYS = 14;
const DEFAULT_FIRST_DAYS = 5;

export interface DaysPickerProps {
  /** The hunt's own dates: nothing outside them can be picked. */
  readonly start: string;
  readonly end: string;
  /** The picked days (ISO, any order). */
  readonly value: readonly string[];
  readonly onChange: (days: string[]) => void;
  /** Only these days can be picked (an invite inside the sender's days); null or absent: every day of the hunt. */
  readonly allowed?: readonly DayRange[] | null;
  /** What the picked line says with nothing picked ("Nothing picked yet."). */
  readonly emptyText: string;
}

/**
 * Days on a calendar, tapped one by one, plus quick picks that add to what is picked: the first N days, every
 * weekend, or clear. Two months side by side from 48em, one on phones. Lazy only (`@mantine/dates`): used by the
 * mark days and invite dialogs.
 */
export function DaysPicker({ start, end, value, onChange, allowed, emptyText }: DaysPickerProps): JSX.Element {
  const wide = useMediaQuery('(min-width: 48em)');
  const [count, setCount] = useState(DEFAULT_FIRST_DAYS);
  const inAllowed = (day: string): boolean => !allowed || allowed.some((r) => day >= r.from && day <= r.to);
  const add = (days: readonly string[]): void => {
    onChange([...new Set([...value, ...days.filter(inAllowed)])].sort());
  };
  const ranges = rangesOf(value);
  return (
    <Stack gap="xs">
      <Group gap="xs" wrap="wrap" role="group" aria-label="Quick picks">
        <Group gap={4} wrap="nowrap">
          <Button
            size="compact-sm"
            variant="light"
            onClick={() => {
              add(firstDays(start, end, count));
            }}
          >
            First {count} {count === 1 ? 'day' : 'days'}
          </Button>
          <NumberInput
            size="xs"
            w={64}
            min={1}
            max={MAX_FIRST_DAYS}
            clampBehavior="strict"
            allowDecimal={false}
            aria-label="How many first days"
            value={count}
            onChange={(next) => {
              const n = typeof next === 'number' ? next : Number.parseInt(next, 10);
              if (Number.isFinite(n)) setCount(Math.min(MAX_FIRST_DAYS, Math.max(1, n)));
            }}
          />
        </Group>
        <Button
          size="compact-sm"
          variant="light"
          onClick={() => {
            add(weekendDays(start, end));
          }}
        >
          Weekends
        </Button>
        <Button
          size="compact-sm"
          variant="subtle"
          color="gray"
          disabled={value.length === 0}
          onClick={() => {
            onChange([]);
          }}
        >
          Clear
        </Button>
      </Group>
      <Group justify="center">
        <DatePicker
          type="multiple"
          value={[...value]}
          onChange={(next) => {
            onChange([...next].sort());
          }}
          minDate={start}
          maxDate={end}
          defaultDate={value[0] ?? start}
          numberOfColumns={wide ? 2 : 1}
          firstDayOfWeek={1}
          {...(allowed ? { excludeDate: (day: string) => !inAllowed(day) } : {})}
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
