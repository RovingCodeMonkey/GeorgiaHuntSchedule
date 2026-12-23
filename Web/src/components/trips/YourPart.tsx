import '@mantine/dates/styles.layer.css';
import '@mantine/core/styles/Radio.layer.css';
import '@mantine/core/styles/RadioCard.layer.css';
import type { TripStay } from '@ga-hunts/api/rpc';
import type { DayRange } from '@ga-hunts/api/days';
import { addDays, MAX_OWN_DATES_SPREAD } from '@ga-hunts/api/trips';
import { Group, Radio, Stack, Text } from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import { IconCalendar, IconCar, IconCheck, IconMapPinPlus, IconTent } from '@tabler/icons-react';
import type { JSX, ReactNode } from 'react';
import { daysSummary } from '../../marks/days';
import { campChoice, ownDates, type TripDto } from '../../trips/plan';
import classes from './YourPart.module.css';

/** What someone says about their own part of a trip: their dates and where they stay. */
export interface MyPart extends DayRange {
  readonly stay: TripStay;
}

/** This user's part as the trip has it. */
export const myPart = (trip: TripDto): MyPart => ({ ...ownDates(trip, trip.me), stay: trip.me.stay });

/** The part as the API takes it: a one-day visit has no night to stay. */
export const partBody = (part: MyPart): MyPart => (part.from === part.to ? { ...part, stay: 'none' } : part);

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
            onChange({ ...value, stay: stay as TripStay });
          }}
        >
          <Stack gap={6} mt={4}>
            <StayCard value="camp" icon={<IconTent size={18} />} name={camp.name} about={camp.about} />
            <StayCard
              value="own"
              icon={<IconMapPinPlus size={18} />}
              name="My own place"
              about="Pin your tent, RV, hotel or cabin"
            />
            <StayCard value="none" icon={<IconCar size={18} />} name="Not staying the night" />
          </Stack>
        </Radio.Group>
      )}
    </Stack>
  );
}

function StayCard({
  value,
  icon,
  name,
  about,
}: {
  readonly value: TripStay;
  readonly icon: ReactNode;
  readonly name: string;
  readonly about?: string;
}): JSX.Element {
  return (
    <Radio.Card value={value} radius="md" className={classes.card} aria-label={about ? `${name}. ${about}` : name}>
      <Group wrap="nowrap" gap="sm" px="sm" py={6} mih={48}>
        <span className={classes.icon} aria-hidden>
          {icon}
        </span>
        <Stack gap={0} style={{ minWidth: 0, flex: 1 }}>
          <Text size="sm" fw={600} style={{ overflowWrap: 'anywhere' }}>
            {name}
          </Text>
          {about && (
            <Text size="xs" c="dimmed">
              {about}
            </Text>
          )}
        </Stack>
        <IconCheck size={18} className={classes.check} aria-hidden />
      </Group>
    </Radio.Card>
  );
}
