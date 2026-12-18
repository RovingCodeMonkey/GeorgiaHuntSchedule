import { Box, Button, Group, ScrollArea, Text, Tooltip } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useNavigate } from '@tanstack/react-router';
import { useMemo, type JSX } from 'react';
import { useAllFilterOptions, useQuickFilters } from '../../api/queries';
import { useMarksParam } from '../../marks/useMarks';
import {
  activeQuickFilter,
  clearQuickFilterSearch,
  quickFilterBody,
  quickFilterSearch,
  shownQuickFilters,
  type QuickFilterEntry,
} from '../../search/quickFilters';
import type { SearchState } from '../../search/schema';
import { SOON_DAYS, todayIso } from '../../search/when';
import { clearCalendarReturn } from '../../state/calendarReturn';
import { noteUserSearchChange } from '../../search/useSavedSearch';
import { AnchorLink } from '../AnchorLink';
import { ANIMAL_ICONS } from '../icons/AnimalIcons';
import styles from './QuickFilters.module.css';
import { QUICK_BAR_HEIGHT } from './sizes';

export interface QuickFiltersProps {
  /** The search page's URL state (pressed button), or null on pages without one (harvest). */
  readonly current: SearchState | null;
  /** `header`: in the desktop header bar; `row`: the phone and tablet row under the scope switch. */
  readonly placement: 'header' | 'row';
}

const EMPTY: readonly QuickFilterEntry[] = [];

/**
 * One-tap searches for an animal or group, open soon, on public land (the API's profile lists them).
 * Only buttons whose search finds a hunt show, and the pressed one; nothing shows until the counts
 * arrive, so buttons never appear and then vanish. If the counts fail, every button shows.
 */
export function QuickFilters({ current, placement }: QuickFiltersProps): JSX.Element {
  const options = useAllFilterOptions().data;
  const latest = options?.seasons.at(-1);
  const marks = useMarksParam();
  // Re-read on each render: the body (and so the query key) moves on at local midnight.
  const today = todayIso();
  const body = useMemo(
    () => (latest === undefined ? null : quickFilterBody(today, latest, marks)),
    [today, latest, marks],
  );
  const counts = useQuickFilters(body);
  const navigate = useNavigate();
  const wide = useMediaQuery('(min-width: 90em)', false, { getInitialValueInEffect: false });

  const entries = options?.quickFilters ?? EMPTY;
  const active = current ? activeQuickFilter(current, entries) : null;
  const countList = counts.data?.quick_filters ?? (counts.isError ? null : undefined);
  const shown = countList === undefined ? [] : shownQuickFilters(entries, countList, active);
  const iconOnly = placement === 'header' && !wide;

  const buttons = shown.map((entry) => {
    const Icon = ANIMAL_ICONS[entry.icon];
    const pressed = entry.key === active?.key;
    const button = (
      <Button
        key={entry.key}
        size={placement === 'header' ? 'xs' : 'sm'}
        h={placement === 'header' ? 32 : 40}
        px={iconOnly ? 8 : undefined}
        radius="xl"
        variant={pressed ? 'filled' : 'light'}
        aria-pressed={pressed}
        aria-label={iconOnly ? entry.label : undefined}
        leftSection={iconOnly ? undefined : <Icon size={18} />}
        style={{ flexShrink: 0 }}
        onClick={() => {
          clearCalendarReturn();
          noteUserSearchChange();
          void navigate({
            to: '/',
            search: pressed ? clearQuickFilterSearch(current ?? {}) : quickFilterSearch(entry, current ?? {}),
          });
        }}
      >
        {iconOnly ? <Icon size={18} /> : entry.label}
      </Button>
    );
    return iconOnly ? (
      <Tooltip key={entry.key} label={entry.label} withArrow>
        {button}
      </Tooltip>
    ) : (
      button
    );
  });

  if (placement === 'header') {
    return (
      <Group gap={6} wrap="nowrap" role="group" aria-label="Quick filters">
        {buttons}
      </Group>
    );
  }

  return (
    <Box className={styles.rowWrap}>
      <ScrollArea h={QUICK_BAR_HEIGHT} scrollbars="x" type="never">
        <Group h={QUICK_BAR_HEIGHT} px="sm" pr="xl" gap="xs" wrap="nowrap" role="group" aria-label="Quick filters">
          {buttons}
          {countList !== undefined && shown.length === 0 && (
            <Text size="sm" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
              Nothing open in the next {String(SOON_DAYS / 7)} weeks.{' '}
              <AnchorLink to="/" search={{ view: 'calendar' }} size="sm">
                Season calendar
              </AnchorLink>
            </Text>
          )}
        </Group>
      </ScrollArea>
    </Box>
  );
}
