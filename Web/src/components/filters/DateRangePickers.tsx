import '@mantine/dates/styles.layer.css';
import { SimpleGrid } from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import { IconCalendar } from '@tabler/icons-react';
import type { JSX } from 'react';

export interface DateRangePickersProps {
  /** The URL's own dates. */
  readonly start: string | undefined;
  readonly end: string | undefined;
  /** Bounds of the hunt year's dates. */
  readonly min: string | null;
  readonly max: string | null;
  readonly onDatesChange: (dates: { start?: string; end?: string }) => void;
}

const PICKER_PROPS = {
  clearable: true,
  valueFormat: 'MMM D, YYYY',
  leftSection: <IconCalendar size={16} />,
  popoverProps: { shadow: 'md' },
} as const;

/**
 * The "Pick dates" start and end pickers. Kept in their own module and loaded lazily by
 * `DateFilter`: Mantine's date components are a large share of the bundle and most visitors
 * never pick dates.
 */
export default function DateRangePickers({ start, end, min, max, onDatesChange }: DateRangePickersProps): JSX.Element {
  return (
    <SimpleGrid cols={2} spacing="xs">
      <DatePickerInput
        {...PICKER_PROPS}
        label="Start"
        placeholder="Any start"
        value={start ?? null}
        onChange={(next) => {
          onDatesChange({ ...(next ? { start: next } : {}), ...(end ? { end } : {}) });
        }}
        {...(min ? { minDate: min } : {})}
        {...((end ?? max) ? { maxDate: end ?? max ?? undefined } : {})}
        {...(min ? { defaultDate: min } : {})}
      />
      <DatePickerInput
        {...PICKER_PROPS}
        label="End"
        placeholder="Any end"
        value={end ?? null}
        onChange={(next) => {
          onDatesChange({ ...(start ? { start } : {}), ...(next ? { end: next } : {}) });
        }}
        {...((start ?? min) ? { minDate: start ?? min ?? undefined } : {})}
        {...(max ? { maxDate: max } : {})}
        {...((start ?? min) ? { defaultDate: start ?? min ?? undefined } : {})}
      />
    </SimpleGrid>
  );
}
