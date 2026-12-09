import { Button, Group, Modal, Stack, Text } from '@mantine/core';
import { useState, type JSX } from 'react';
import type { HuntDto } from '../../api/client';
import { daysOf, MAX_DAY_RANGES, rangesOf } from '../../marks/days';
import { markDays, MARK_LABELS, type HuntMarkDto } from '../../marks/marks';
import { useSetMarks } from '../../marks/useMarks';
import { dateRangeLabel, huntTitle } from '../../search/format';
import { DaysPicker } from './DaysPicker';

export interface MarkDaysModalProps {
  /** The hunt (a cluster's first; they share their dates). */
  readonly hunt: HuntDto;
  readonly mark: Pick<HuntMarkDto, 'status' | 'days'>;
  /** Every hunt the days are for (a cluster card's); default just `hunt`. */
  readonly hunts?: readonly HuntDto[];
  /** The dialog's subject; default the hunt's animal and weapon. */
  readonly title?: string;
  readonly opened: boolean;
  readonly onClose: () => void;
}

/**
 * Picks the days of a hunt the user's mark covers, in as many batches as they like (the first five
 * days, then every weekend), inside the hunt's own dates. Its own module, loaded lazily by
 * `MarkButton`: Mantine's date components are large and few people set days.
 */
export default function MarkDaysModal({ hunt, mark, hunts, title, opened, onClose }: MarkDaysModalProps): JSX.Element {
  const setMarks = useSetMarks();
  const [picked, setPicked] = useState<readonly string[]>(() => daysOf(markDays(mark) ?? []));
  const start = hunt.start_date;
  const end = hunt.end_date;
  const ranges = rangesOf(picked);
  const whole = start !== null && end !== null ? daysOf([{ from: start, to: end }]).length : 0;
  const tooMany = ranges.length > MAX_DAY_RANGES;
  const save = (days: ReturnType<typeof rangesOf> | null): void => {
    void setMarks(hunts ?? [hunt], mark.status, days);
    onClose();
  };
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={`Your days: ${title ?? huntTitle(hunt)}`}
      centered
      size="auto"
      styles={{ content: { maxWidth: 'calc(100vw - 16px)' } }}
    >
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          {hunt.location_name} · {dateRangeLabel(start, end)}. Tap the days you’ll hunt, or use a quick pick. Friends
          see your days beside your {MARK_LABELS[mark.status].toLowerCase()} mark.
        </Text>
        {start && end && (
          <DaysPicker
            start={start}
            end={end}
            value={picked}
            onChange={setPicked}
            emptyText="Nothing picked yet: tap a day."
          />
        )}
        {tooMany && (
          <Text size="sm" c="red">
            Pick at most {MAX_DAY_RANGES} runs of days.
          </Text>
        )}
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
              disabled={picked.length === 0 || tooMany}
              onClick={() => {
                // Every day of the hunt is the whole hunt.
                save(picked.length === whole ? null : ranges);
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
