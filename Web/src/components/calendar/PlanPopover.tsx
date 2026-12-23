import { Alert, Button, CloseButton, Group, SegmentedControl, Stack, Text } from '@mantine/core';
import { IconAlertTriangle } from '@tabler/icons-react';
import type { JSX } from 'react';
import { areaPageLink } from '../../app/addresses';
import { MAX_DAY_RANGES } from '../../marks/days';
import { huntOfMark, type HuntMarkDto } from '../../marks/marks';
import { dateRangeLabel, huntTitle } from '../../search/format';
import { todayIso } from '../../search/when';
import { AnchorLink } from '../AnchorLink';
import { DaysPicker } from '../marks/DaysPicker';
import { usePlanForm } from '../marks/usePlanForm';
import type { PlanRequest } from './usePlanSheet';

export interface PlanPopoverProps {
  /** The user's mark on the hunt (Going or Interested). */
  readonly mark: HuntMarkDto;
  /** The hunt year (to rebuild the hunt from the mark). */
  readonly season: number;
  /** The clicked bar's first day: the calendar opens on its month. */
  readonly month: string;
  /** Phone sizes: 44 px targets. */
  readonly touch: boolean;
  /** Closes without saving. */
  readonly onClose: () => void;
  /** Closes, then saves: resolves once the save is done (focus goes back to the bar then). */
  readonly onSave: (save: () => Promise<boolean>) => void;
  /** "Invite friends, more…": the full plan sheet, with the choice and days not saved yet. */
  readonly onMore: (request: PlanRequest) => void;
}

const CHOICES = [
  { value: 'interested', label: 'Interested' },
  { value: 'going', label: 'Going' },
];

/**
 * My hunts' small calendar, opened from a hunt's bar: the area (a link) with the hunt and its dates,
 * Interested | Going, one month of the hunt's days (Whole hunt, All weekends), the picked days in words,
 * the overlap warning, Save, and "Invite friends, more…" for the full plan sheet with what is picked so
 * far (Ignore, Not marked, the other quick picks, invites). A hunt without dates shows only the choice.
 * Its own module, loaded lazily: Mantine's date components are large. The plan's rules are
 * `usePlanForm`'s, the plan sheet's too.
 */
export default function PlanPopover({
  mark,
  season,
  month,
  touch,
  onClose,
  onSave,
  onMore,
}: PlanPopoverProps): JSX.Element {
  const hunt = huntOfMark(mark, season);
  const form = usePlanForm({ hunt, mark });
  const { start, end, choice, picked, warning, tooMany } = form;
  const style = touch ? { minHeight: 44 } : undefined;
  return (
    <Stack gap="xs">
      <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
        <div style={{ minWidth: 0 }}>
          {mark.public_land_id !== null ? (
            <AnchorLink
              {...areaPageLink(mark.public_land_id, mark.location_name)}
              search={{ season: mark.season_start_year }}
              fw={600}
              size="sm"
            >
              {mark.location_name}
            </AnchorLink>
          ) : (
            <Text fw={600} size="sm">
              {mark.location_name}
            </Text>
          )}
          <Text size="xs" c="dimmed">
            {huntTitle(mark)} · {dateRangeLabel(start, end) ?? 'dates not published'}
          </Text>
        </div>
        <CloseButton aria-label="Close without saving" onClick={onClose} />
      </Group>
      <SegmentedControl
        aria-label="Your mark"
        fullWidth
        size="sm"
        value={choice === 'interested' ? 'interested' : 'going'}
        onChange={(value) => {
          form.setChoice(value === 'interested' ? 'interested' : 'going');
        }}
        data={CHOICES}
        styles={
          touch
            ? { label: { minHeight: 44, display: 'flex', alignItems: 'center', justifyContent: 'center' } }
            : undefined
        }
      />
      {start !== null && end !== null && (
        <DaysPicker
          start={start}
          end={end}
          value={picked}
          onChange={form.setPicked}
          emptyText="No days picked: the whole hunt."
          booked={form.bookedOn}
          today={todayIso()}
          wide={false}
          touch={touch}
          compact
          month={month}
        />
      )}
      {warning && (
        <Alert color="yellow" icon={<IconAlertTriangle size={18} />} p="xs" role="status">
          <Text size="sm">{warning}</Text>
        </Alert>
      )}
      {tooMany && (
        <Text size="sm" c="red">
          Pick at most {MAX_DAY_RANGES} runs of days.
        </Text>
      )}
      <Group justify="space-between" gap="xs" wrap="nowrap">
        <Button
          variant="subtle"
          size="sm"
          px={4}
          style={style}
          onClick={() => {
            onMore({ hunt, mark, ...form.handOff() });
          }}
        >
          Invite friends, more…
        </Button>
        <Button
          size="sm"
          disabled={tooMany}
          style={{ ...style, flexShrink: 0 }}
          onClick={() => {
            onSave(() => form.save());
          }}
        >
          Save
        </Button>
      </Group>
    </Stack>
  );
}
