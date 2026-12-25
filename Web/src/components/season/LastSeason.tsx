/** What marks hunts as last season's, once the latest hunt year is over: small, as every list may need it. */
import { huntYearLabel } from '@ga-hunts/api/addresses';
import { Badge, Paper, Text } from '@mantine/core';
import type { JSX } from 'react';
import { STATE_NAME } from '../../app/addresses';
import { useAllFilterOptions } from '../../api/queries';

/** Above a list or a week of last season's hunts. */
export function LastSeasonNote(): JSX.Element | null {
  const options = useAllFilterOptions().data;
  if (!options?.latestDates) return null;
  return (
    <Paper withBorder radius="md" px="sm" py="xs" role="note">
      <Text size="sm">
        <b>These are last season’s hunts.</b> The {huntYearLabel(options.latestDates.season + 1)} dates come with{' '}
        {STATE_NAME} DNR’s new booklet, usually in {options.regulations.bookletMonth}.
      </Text>
    </Paper>
  );
}

/** Beside a card's dates, or the year. */
export function LastSeasonBadge(): JSX.Element {
  return (
    <Badge variant="outline" color="gray" size="xs">
      Last season
    </Badge>
  );
}

/** In the map's top left corner. */
export function LastSeasonMapNote({ season }: { readonly season: number }): JSX.Element {
  return (
    <Paper shadow="xs" radius="md" px="sm" py={6} role="note" style={{ alignSelf: 'flex-start' }}>
      <Text size="sm" fw={600}>
        Last season’s areas, {huntYearLabel(season)}
      </Text>
    </Paper>
  );
}
