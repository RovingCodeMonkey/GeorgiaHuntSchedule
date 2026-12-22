import { ActionIcon, Button, Group, SegmentedControl, Title } from '@mantine/core';
import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import type { JSX, ReactNode } from 'react';
import { holdsDay, holdsMonth, monthTitle, rangeTitle, step, stepMonth } from '../../calendar/window';
import type { CalendarPeriod } from '../../search/schema';

const PERIOD_CHOICES = [
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
];

export interface PeriodNavProps {
  readonly on: string;
  readonly today: string;
  readonly period: CalendarPeriod;
  readonly onGo: (on: string | undefined) => void;
  readonly onPeriod: (period: CalendarPeriod) => void;
  /** More controls after Week / Month (Show, Friends). */
  readonly children?: ReactNode;
}

/** The calendar's header: previous and next, the week or month shown, "This week" / "This month", Week / Month. */
export function PeriodNav({ on, today, period, onGo, onPeriod, children }: PeriodNavProps): JSX.Element {
  const month = period === 'month';
  const unit = month ? 'month' : 'week';
  return (
    <Group justify="space-between" gap="xs">
      <Group gap={4} wrap="nowrap">
        <ActionIcon
          variant="default"
          size={44}
          aria-label={`Previous ${unit}`}
          onClick={() => {
            onGo(month ? stepMonth(on, -1) : step(on, -1));
          }}
        >
          <IconChevronLeft size={20} />
        </ActionIcon>
        <ActionIcon
          variant="default"
          size={44}
          aria-label={`Next ${unit}`}
          onClick={() => {
            onGo(month ? stepMonth(on, 1) : step(on, 1));
          }}
        >
          <IconChevronRight size={20} />
        </ActionIcon>
        {/* Focus lands here when a saved plan leaves no bar of its hunt in the period (`focusPlanBar`). */}
        <Title order={2} size="h4" px="xs" aria-live="polite" tabIndex={-1} data-period-heading>
          {month ? monthTitle(on) : rangeTitle(on)}
        </Title>
      </Group>
      <Group gap="xs">
        <Button
          variant="default"
          size="sm"
          disabled={month ? holdsMonth(on, today) : holdsDay(on, today)}
          onClick={() => {
            onGo(undefined);
          }}
        >
          {month ? 'This month' : 'This week'}
        </Button>
        <SegmentedControl
          size="sm"
          aria-label="Period"
          value={period}
          onChange={(value) => {
            onPeriod(value === 'month' ? 'month' : 'week');
          }}
          data={PERIOD_CHOICES}
        />
        {children}
      </Group>
    </Group>
  );
}
