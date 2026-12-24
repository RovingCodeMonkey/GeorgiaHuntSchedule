import '@mantine/dates/styles.layer.css';
import '@mantine/core/styles/Radio.layer.css';
import '@mantine/core/styles/RadioCard.layer.css';
import '@mantine/core/styles/RadioIndicator.layer.css';
import { addDays, MAX_OWN_DATES_SPREAD } from '@ga-hunts/api/trips';
import { Radio, Stack } from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import { IconCalendar, IconCar, IconMapPinPlus, IconTent } from '@tabler/icons-react';
import type { JSX } from 'react';
import { daysSummary } from '../../marks/days';
import { campChoice, type MyPart, type TripDto } from '../../trips/core/plan';
import { ChoiceCard } from './ChoiceCard';

/**
 * "Your dates" and the page where someone answers an invite ask the same two things: which days they are there (the
 * trip's, part of them, or longer), and where they stay (the trip's camp, a place of their own, or not the night).
 */
export function YourPart({
  trip,
  value,
  onChange,
  datesLabel,
}: {
  readonly trip: TripDto;
  readonly value: MyPart;
  readonly onChange: (next: MyPart) => void;
  readonly datesLabel: string;
}): JSX.Element {
  const camp = campChoice(trip);
  return (
    <Stack gap="md">
      <DatePickerInput
        type="range"
        label={datesLabel}
        description={`The trip is ${daysSummary([trip])}. Come for part of it, or stay longer.`}
        leftSection={<IconCalendar size={16} aria-hidden />}
        value={[value.from, value.to]}
        onChange={([from, to]) => {
          if (from && to) onChange({ ...value, from, to });
        }}
        minDate={addDays(trip.from, -MAX_OWN_DATES_SPREAD)}
        maxDate={addDays(trip.to, MAX_OWN_DATES_SPREAD)}
        allowSingleDateInRange
        firstDayOfWeek={1}
        valueFormat="ddd, MMM D"
      />
      {value.from !== value.to && (
        <Radio.Group
          label="Where are you staying?"
          value={value.stay}
          onChange={(stay) => {
            onChange({ ...value, stay });
          }}
        >
          <Stack gap={6} mt={4}>
            <ChoiceCard value="camp" icon={<IconTent size={18} />} name={camp.name} about={camp.about} />
            <ChoiceCard
              value="own"
              icon={<IconMapPinPlus size={18} />}
              name="My own place"
              about="Pin your tent, RV, hotel or cabin"
            />
            <ChoiceCard value="none" icon={<IconCar size={18} />} name="Not staying the night" />
          </Stack>
        </Radio.Group>
      )}
    </Stack>
  );
}
