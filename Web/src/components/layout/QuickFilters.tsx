import { Box, Button, Group, ScrollArea, Text, Tooltip } from '@mantine/core';
import { useNavigate } from '@tanstack/react-router';
import { useLayoutEffect, useMemo, useRef, useState, type JSX } from 'react';
import { SEARCH_LINK } from '../../app/addresses';
import { useAllFilterOptions, useQuickFilters } from '../../api/queries';
import { useToday } from '../../hooks/useToday';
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
import { clearCalendarReturn } from '../../state/calendarReturn';
import { noteUserSearchChange } from '../../search/useSavedSearch';
import { useSeasonPhase } from '../../search/useSeasonPhase';
import { countUse } from '../../stats/count';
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
 * One-tap searches for an animal or group, open soon, on public land (the API's profile lists them); at any time while
 * no season is open.
 * Only buttons whose search finds a hunt show, and the pressed one; nothing shows until the counts
 * arrive, so buttons never appear and then vanish. If the counts fail, every button shows.
 */
export function QuickFilters({ current, placement }: QuickFiltersProps): JSX.Element {
  const options = useAllFilterOptions().data;
  const latest = options?.seasons.at(-1);
  const marks = useMarksParam();
  const today = useToday();
  const phase = useSeasonPhase();
  const body = useMemo(
    () => (latest === undefined ? null : quickFilterBody(today, latest, marks, phase)),
    [today, latest, marks, phase],
  );
  const counts = useQuickFilters(body);
  const navigate = useNavigate();
  // Desktop: names when there is room for all of them, measured on a hidden named copy of the row.
  // Measured before the first paint, so a wide header never flashes icons.
  const roomRef = useRef<HTMLDivElement>(null);
  const namedRef = useRef<HTMLDivElement>(null);
  const [namesFit, setNamesFit] = useState(false);
  useLayoutEffect(() => {
    const room = roomRef.current;
    const named = namedRef.current;
    if (!room || !named) return undefined;
    const measure = (): void => {
      setNamesFit(named.offsetWidth > 0 && named.offsetWidth <= room.offsetWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(room);
    observer.observe(named);
    return () => {
      observer.disconnect();
    };
  }, [placement]);

  const entries = options?.quickFilters ?? EMPTY;
  const active = current ? activeQuickFilter(current, entries, phase) : null;
  const countList = counts.data?.quick_filters ?? (counts.isError ? null : undefined);
  const shown = countList === undefined ? [] : shownQuickFilters(entries, countList, active);
  const iconOnly = placement === 'header' && !namesFit;

  const buttons = shown.map((entry) => {
    const Icon = ANIMAL_ICONS[entry.icon];
    const pressed = entry.key === active?.key;
    const button = (
      <Button
        key={entry.key}
        size={placement === 'header' ? 'xs' : 'sm'}
        h={placement === 'header' ? 32 : 40}
        px={placement === 'header' ? (iconOnly ? 7 : 10) : undefined}
        radius="xl"
        classNames={placement === 'header' ? { section: styles.section } : undefined}
        variant={pressed ? 'filled' : 'light'}
        aria-pressed={pressed}
        aria-label={iconOnly ? entry.label : undefined}
        leftSection={iconOnly ? undefined : <Icon size={18} />}
        style={{ flexShrink: 0 }}
        onClick={() => {
          clearCalendarReturn();
          noteUserSearchChange();
          if (!pressed) countUse((names) => names.quickFilterNames(entry));
          void navigate({
            ...SEARCH_LINK,
            search: pressed
              ? clearQuickFilterSearch(current ?? {}, phase)
              : quickFilterSearch(entry, current ?? {}, phase),
          });
        }}
      >
        {iconOnly ? <Icon size={18} /> : entry.label}
      </Button>
    );
    // Always wrapped, so a change between names and icons keeps the button, and its focus.
    return (
      <Tooltip key={entry.key} label={entry.label} disabled={!iconOnly} withArrow>
        {button}
      </Tooltip>
    );
  });

  if (placement === 'header') {
    return (
      <Box className={styles.header}>
        <Box ref={roomRef} />
        <Group gap={6} wrap="nowrap" role="group" aria-label="Quick filters">
          {buttons}
        </Group>
        <Box ref={namedRef} className={styles.measure} aria-hidden inert>
          {shown.map((entry) => {
            const Icon = ANIMAL_ICONS[entry.icon];
            return (
              <Button
                key={entry.key}
                size="xs"
                h={32}
                px={10}
                radius="xl"
                classNames={{ section: styles.section }}
                leftSection={<Icon size={18} />}
                style={{ flexShrink: 0 }}
                tabIndex={-1}
              >
                {/* Drawn by CSS, so the copy adds no second "Deer" to the page's text. */}
                <span className={styles.measureLabel} data-label={entry.label} />
              </Button>
            );
          })}
        </Box>
      </Box>
    );
  }

  return (
    <Box className={styles.rowWrap}>
      <ScrollArea h={QUICK_BAR_HEIGHT} scrollbars="x" type="never">
        <Group h={QUICK_BAR_HEIGHT} pl={4} pr="xl" gap="xs" wrap="nowrap" role="group" aria-label="Quick filters">
          {buttons}
          {countList !== undefined && shown.length === 0 && (
            <Text size="sm" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
              Nothing open soon.{' '}
              <AnchorLink {...SEARCH_LINK} search={{ view: 'calendar' }} size="sm">
                Season calendar
              </AnchorLink>
            </Text>
          )}
        </Group>
      </ScrollArea>
    </Box>
  );
}
