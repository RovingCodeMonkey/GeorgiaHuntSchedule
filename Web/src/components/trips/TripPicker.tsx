import '@mantine/dates/styles.layer.css';
import type { DayRange } from '@ga-hunts/api/days';
import { Button, Checkbox, Group, Stack, Text } from '@mantine/core';
import { useState, type JSX } from 'react';
import { rangeKey } from '../../calendar/free';
import { daysOf, daysSummary, rangesOf } from '../../marks/days';
import { huntOfMark } from '../../marks/marks';
import { countLabel, huntTitle } from '../../search/format';
import { todayIso } from '../../search/when';
import type { TripHuntChoice, TripPicks } from '../../trips/core/newTrip';
import { PlanSheet } from '../calendar/PlanSheet';
import { usePlanSheet } from '../calendar/usePlanSheet';
import { DaysPicker } from '../marks/DaysPicker';
import { useTouch } from '../../trips/useTouch';
import { TripSheet } from './TripSheet';

/**
 * Hunts you're going on and your free days, each with a tick box and Change days. A hunt's days are its mark's
 * (Change days opens the plan sheet, so the calendar agrees); a free set's days are picked here. Without `free` (a
 * plan for just this user) there are only hunts.
 */
export function TripPicker({
  hunts,
  free,
  picks,
  onChange,
  noHunts = 'No Going hunts coming up. Mark hunts Going on the search or the calendar, or use your free days.',
}: {
  readonly hunts: readonly TripHuntChoice[];
  readonly free: readonly DayRange[] | null;
  readonly picks: TripPicks;
  readonly onChange: (next: TripPicks) => void;
  /** What to say with no hunts to tick. */
  readonly noHunts?: string;
}): JSX.Element {
  const plan = usePlanSheet();
  const [freeDays, setFreeDays] = useState<DayRange | null>(null);
  const { touch } = useTouch();

  return (
    <Stack gap="md">
      <Stack gap="xs" role="group" aria-label="Hunts you’re going on">
        <Text fw={600} size="sm">
          Hunts you’re going on
        </Text>
        {hunts.length === 0 ? (
          <Text size="sm" c="dimmed">
            {noHunts}
          </Text>
        ) : (
          hunts.map(({ mark, days }) => {
            const on = picks.hunts.includes(mark.hunt_id);
            const when = days.length > 0 ? daysSummary(days, 3) : 'Dates not published';
            return (
              <Group key={mark.hunt_id} justify="space-between" wrap="nowrap" align="flex-start">
                <Checkbox
                  checked={on}
                  onChange={(e) => {
                    const checked = e.currentTarget.checked;
                    onChange({
                      ...picks,
                      hunts: checked ? [...picks.hunts, mark.hunt_id] : picks.hunts.filter((id) => id !== mark.hunt_id),
                    });
                  }}
                  label={mark.location_name}
                  description={`${huntTitle(mark)} · ${when}`}
                />
                <Button
                  variant="subtle"
                  size="compact-sm"
                  style={{ ...touch, flexShrink: 0 }}
                  aria-label={`Change days for ${mark.location_name}`}
                  onClick={() => {
                    plan.open({ hunt: huntOfMark(mark, mark.season_start_year), mark });
                  }}
                >
                  Change days
                </Button>
              </Group>
            );
          })
        )}
      </Stack>
      {free !== null && (
        <Stack gap="xs" role="group" aria-label="Your free days">
          <Text fw={600} size="sm">
            Your free days
          </Text>
          {free.length === 0 ? (
            <Text size="sm" c="dimmed">
              No free days saved. Add them on the calendar’s Availability tab.
            </Text>
          ) : (
            free.map((set) => {
              const key = rangeKey(set);
              const on = key in picks.free;
              const days = picks.free[key] ?? null;
              const label = daysSummary(days ?? [set]);
              const all = daysOf([set]).length;
              const picked = days ? daysOf(days).length : all;
              const description =
                picked === all
                  ? countLabel(all, 'day')
                  : `${String(picked)} of the ${String(all)} days you’re free, ${daysSummary([set])}`;
              return (
                <Group key={key} justify="space-between" wrap="nowrap" align="flex-start">
                  <Checkbox
                    checked={on}
                    onChange={(e) => {
                      const checked = e.currentTarget.checked;
                      const next = Object.fromEntries(Object.entries(picks.free).filter(([k]) => k !== key));
                      onChange({ ...picks, free: checked ? { ...next, [key]: days } : next });
                    }}
                    label={label}
                    description={description}
                  />
                  <Button
                    variant="subtle"
                    size="compact-sm"
                    style={{ ...touch, flexShrink: 0 }}
                    aria-label={`Change days for ${label}`}
                    onClick={() => {
                      setFreeDays(set);
                    }}
                  >
                    Change days
                  </Button>
                </Group>
              );
            })
          )}
        </Stack>
      )}
      <PlanSheet request={plan.request} onClose={plan.close} trips={false} />
      {freeDays && (
        <FreeDaysSheet
          set={freeDays}
          value={picks.free[rangeKey(freeDays)] ?? null}
          onClose={() => {
            setFreeDays(null);
          }}
          onSave={(days) => {
            onChange({ ...picks, free: { ...picks.free, [rangeKey(freeDays)]: days } });
            setFreeDays(null);
          }}
        />
      )}
    </Stack>
  );
}

/** Which of a set of free days go in the trip. */
function FreeDaysSheet({
  set,
  value,
  onClose,
  onSave,
}: {
  readonly set: DayRange;
  readonly value: readonly DayRange[] | null;
  readonly onClose: () => void;
  readonly onSave: (days: readonly DayRange[] | null) => void;
}): JSX.Element {
  const { phone, touch } = useTouch();
  const [days, setDays] = useState<string[]>(() => daysOf(value ?? [set]));
  const all = daysOf([set]);
  return (
    <TripSheet
      title={`Free days: ${daysSummary([set])}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="default" style={touch} onClick={onClose}>
            Cancel
          </Button>
          <Button
            style={touch}
            disabled={days.length === 0}
            onClick={() => {
              onSave(days.length === all.length ? null : rangesOf(days));
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <DaysPicker
        start={set.from}
        end={set.to}
        value={days}
        onChange={setDays}
        emptyText="Pick at least one day."
        today={todayIso()}
        wide={!phone}
        touch={phone}
        compact
      />
    </TripSheet>
  );
}
