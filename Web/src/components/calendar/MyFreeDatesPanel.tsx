import { Alert, Button, Group, Paper, Stack, Text, Title } from '@mantine/core';
import { IconAlertTriangle } from '@tabler/icons-react';
import type { JSX } from 'react';
import { useAllFilterOptions } from '../../api/queries';
import { SEARCH_LINK } from '../../app/addresses';
import type { AnimalGroup } from '../../api/client';
import {
  freeListSearch,
  freeSetLabel,
  huntsLabel,
  rangeKey,
  wholeHuntText,
  type WholeHuntCost,
} from '../../calendar/free';
import type { DayRange } from '../../marks/days';
import { countLabel } from '../../search/format';
import type { SearchState } from '../../search/schema';
import { AnchorLink } from '../AnchorLink';
import { ButtonLink } from '../ButtonLink';
import { ActiveChips } from '../filters/ActiveChips';
import { AnimalPicker } from '../filters/AnimalPicker';

export interface MyFreeDatesPanelProps {
  readonly search: SearchState;
  readonly update: (patch: Partial<SearchState>) => void;
  readonly today: string;
  /** The sets of free days shown (saved, from today, less booked days). */
  readonly sets: readonly DayRange[];
  /** Hunts per set (`rangeKey`); a set missing has no count yet, or the count failed. */
  readonly counts: ReadonlyMap<string, number>;
  readonly freeDays: number;
  readonly bookedDays: number;
  /** Whole-hunt Going marks that book free days. */
  readonly costs: readonly WholeHuntCost[];
  readonly onPickDays: (cost: WholeHuntCost) => void;
  /** The animal filter's choices (the filter options'). */
  readonly animals: readonly string[];
  readonly groups: readonly AnimalGroup[];
  readonly hasLocation: boolean;
  readonly landNames: ReadonlyMap<number, string>;
  /** Clears every filter but the animal. */
  readonly onClearFilters: () => void;
  /** Before leaving for the List: remember the calendar for "Back to Availability". */
  readonly onOpen: () => void;
}

/**
 * My free dates, beside Availability (a tab of its own on phones): free and booked days in numbers,
 * the search's animal (it changes the search, so All hunts, the List and the Map follow), the other
 * filters still on as the List's chips (they change the numbers), a card for each long hunt marked
 * Going as a whole, and a row per set of free days with the button that opens its hunts.
 */
export function MyFreeDatesPanel(props: MyFreeDatesPanelProps): JSX.Element {
  const { search, update, today, sets, counts, costs } = props;
  const assistantUrl = useAllFilterOptions().data?.assistantUrl ?? null;
  return (
    <Paper withBorder radius="md" p="md" component="aside" aria-label="My free dates">
      <Stack gap="md">
        <Title order={2} size="h5">
          My free dates
        </Title>
        <Text size="sm">
          {countLabel(props.freeDays, 'day')} free · {countLabel(props.bookedDays, 'day')} booked
        </Text>

        <AnimalPicker
          value={{ animal: search.animal, animal_group: search.animal_group }}
          onChange={({ animal, animal_group }) => {
            update({ animal, animal_group });
          }}
          animals={props.animals}
          groups={props.groups}
        />
        <ActiveChips
          search={search}
          datesLabel={null}
          hasLocation={props.hasLocation}
          landNames={props.landNames}
          update={update}
          onClearAll={props.onClearFilters}
          withoutAnimal
        />

        {costs.map((cost) => (
          <Alert
            key={cost.mark.hunt_id}
            color="yellow"
            variant="light"
            icon={<IconAlertTriangle size={18} />}
            title={`${cost.mark.location_name} takes ${countLabel(cost.days, 'free day')}`}
          >
            <Stack gap={6}>
              <Text size="sm">{wholeHuntText(cost.mark)} Pick your days to free the rest.</Text>
              <Button
                size="compact-sm"
                variant="default"
                style={{ alignSelf: 'flex-start' }}
                aria-label={`Pick days at ${cost.mark.location_name}`}
                onClick={() => {
                  props.onPickDays(cost);
                }}
              >
                Pick days
              </Button>
            </Stack>
          </Alert>
        ))}

        {sets.length === 0 ? (
          <Text size="sm" c="dimmed">
            Mark your free days on the calendar to see the hunts open on them.
          </Text>
        ) : (
          <section aria-label="Hunts on your free days">
            <Title order={3} size="h6" mb={6}>
              Hunts on your free days
            </Title>
            <Stack gap={6}>
              {sets.map((set) => {
                const count = counts.get(rangeKey(set));
                const label = freeSetLabel(set);
                return (
                  <Group key={rangeKey(set)} justify="space-between" wrap="nowrap" gap="xs" mih={44}>
                    <Text size="sm">{label}</Text>
                    {count === 0 ? (
                      <Text size="sm" c="dimmed">
                        No hunts
                      </Text>
                    ) : (
                      <ButtonLink
                        {...SEARCH_LINK}
                        search={freeListSearch(search, set, today)}
                        size="compact-sm"
                        variant="light"
                        style={{ flexShrink: 0 }}
                        aria-label={`Show ${huntsLabel(count) ?? 'hunts'}, ${label}`}
                        onClick={props.onOpen}
                      >
                        Show {huntsLabel(count) ?? 'hunts'}
                      </ButtonLink>
                    )}
                  </Group>
                );
              })}
              {assistantUrl !== null && (
                <AnchorLink
                  to="/ai-assistant"
                  size="sm"
                  fw={500}
                  style={{ minHeight: 44, display: 'inline-flex', alignItems: 'center' }}
                >
                  Plan these days with an AI assistant
                </AnchorLink>
              )}
            </Stack>
          </section>
        )}
      </Stack>
    </Paper>
  );
}
