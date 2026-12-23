import { Checkbox, Chip, Group, Input, Loader, Stack, Text } from '@mantine/core';
import { lazy, Suspense, type JSX } from 'react';
import { WHENS, type When } from '../../search/schema';
import { hasWindow, WHEN_LABELS, windowLabel, type DateWindow } from '../../search/when';

/** Mantine's date pickers load only when someone chooses "Pick dates". */
const DateRangePickers = lazy(() => import('./DateRangePickers'));

export interface DateFilterProps {
  /** The date mode in effect. */
  readonly when: When;
  /** The dates searched (shown under the quick choices). */
  readonly dates: DateWindow;
  /** The URL's own dates (used in "Pick dates" mode). */
  readonly start: string | undefined;
  readonly end: string | undefined;
  readonly includeUndated: boolean;
  /** Bounds of the hunt year's dates. */
  readonly min: string | null;
  readonly max: string | null;
  readonly onWhenChange: (when: When) => void;
  readonly onDatesChange: (dates: { start?: string; end?: string }) => void;
  readonly onIncludeUndatedChange: (include: boolean) => void;
}

/**
 * When the hunts are open: quick choices (open now, this weekend, open soon (next 14 days), any time), or
 * picked dates. Either picked date may be left empty: a start date alone means "open on or
 * after", an end date alone "open on or before". A hunt matches if it's open on any day in range.
 */
export function DateFilter(props: DateFilterProps): JSX.Element {
  const { when, dates, start, end, includeUndated, min, max } = props;
  const description = when === 'dates' || when === 'any' ? null : windowLabel(dates);

  return (
    <Stack gap="xs">
      <Input.Wrapper label="When" description="Hunts open on any day in the dates chosen">
        <Chip.Group<false, When>
          value={when}
          onChange={(next) => {
            props.onWhenChange(next);
          }}
        >
          <Group gap={6} mt={6} role="radiogroup" aria-label="When">
            {WHENS.map((w) => (
              <Chip key={w} value={w} size="sm">
                {WHEN_LABELS[w]}
              </Chip>
            ))}
          </Group>
        </Chip.Group>
      </Input.Wrapper>

      {description && (
        <Text size="xs" c="dimmed" aria-live="polite">
          {description}
        </Text>
      )}

      {when === 'dates' && (
        <Suspense fallback={<Loader size="sm" role="status" aria-label="Loading date pickers" />}>
          <DateRangePickers start={start} end={end} min={min} max={max} onDatesChange={props.onDatesChange} />
        </Suspense>
      )}

      {hasWindow(dates) && (
        <Checkbox
          size="sm"
          label="Also show hunts without published dates"
          checked={includeUndated}
          onChange={(event) => {
            props.onIncludeUndatedChange(event.currentTarget.checked);
          }}
        />
      )}
    </Stack>
  );
}
