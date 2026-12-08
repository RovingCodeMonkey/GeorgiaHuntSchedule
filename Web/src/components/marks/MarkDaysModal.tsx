import '@mantine/dates/styles.css';
import { Button, Group, Modal, Stack, Text } from '@mantine/core';
import { DatePicker, type DatesRangeValue } from '@mantine/dates';
import { useState, type JSX } from 'react';
import type { HuntDto } from '../../api/client';
import { markDays, MARK_LABELS, type HuntMarkDto } from '../../marks/marks';
import { useSetMarks } from '../../marks/useMarks';
import { dateRangeLabel, daysLabel, huntTitle } from '../../search/format';

export interface MarkDaysModalProps {
  /** The hunt (a cluster's first; they share their dates). */
  readonly hunt: HuntDto;
  readonly mark: Pick<HuntMarkDto, 'status' | 'from' | 'to'>;
  /** Every hunt the days are for (a cluster card's); default just `hunt`. */
  readonly hunts?: readonly HuntDto[];
  /** The dialog's subject; default the hunt's animal and weapon. */
  readonly title?: string;
  readonly opened: boolean;
  readonly onClose: () => void;
}

/**
 * Picks the days of a hunt the user's mark covers, inside the hunt's own dates. Its own module,
 * loaded lazily by `MarkButton`: Mantine's date components are large and few people set days.
 */
export default function MarkDaysModal({ hunt, mark, hunts, title, opened, onClose }: MarkDaysModalProps): JSX.Element {
  const setMarks = useSetMarks();
  const current = markDays(mark);
  const [range, setRange] = useState<DatesRangeValue<string>>([current?.from ?? null, current?.to ?? null]);
  const [from, to] = range;
  const start = hunt.start_date ?? undefined;
  const end = hunt.end_date ?? undefined;
  const save = (days: { from: string; to: string } | null): void => {
    void setMarks(hunts ?? [hunt], mark.status, days);
    onClose();
  };
  return (
    <Modal opened={opened} onClose={onClose} title={`Your days: ${title ?? huntTitle(hunt)}`} centered>
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          {hunt.location_name} · {dateRangeLabel(hunt.start_date, hunt.end_date)}. Friends see the days you pick beside
          your {MARK_LABELS[mark.status].toLowerCase()} mark.
        </Text>
        <Group justify="center">
          <DatePicker
            type="range"
            allowSingleDateInRange
            value={range}
            onChange={(next) => {
              setRange([next[0] ?? null, next[1] ?? null]);
            }}
            {...(start ? { minDate: start, defaultDate: from ?? start } : {})}
            {...(end ? { maxDate: end } : {})}
          />
        </Group>
        <Text size="sm" aria-live="polite">
          {from && to ? `Picked: ${daysLabel(from, to)}` : from ? 'Now pick the last day.' : 'Pick the first day.'}
        </Text>
        <Group justify="space-between">
          <Button
            variant="subtle"
            color="gray"
            onClick={() => {
              save(null);
            }}
          >
            Whole hunt
          </Button>
          <Group gap="xs">
            <Button variant="default" onClick={onClose}>
              Cancel
            </Button>
            <Button
              disabled={!from || !to}
              onClick={() => {
                if (from && to) save({ from, to });
              }}
            >
              Save days
            </Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}
