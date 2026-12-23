import { Box, Group, SegmentedControl, Text, Title, VisuallyHidden } from '@mantine/core';
import { IconCalendarEvent, IconLayoutColumns, IconList, IconMap } from '@tabler/icons-react';
import type { JSX, ReactNode } from 'react';
import type { View } from '../../search/schema';
import { AccountMenu } from './AccountMenu';
import classes from './Header.module.css';
import { FiltersButton } from './FiltersButton';
import { SeasonSelect } from './SeasonSelect';
import { SettingsMenu, type ShareKind } from './SettingsMenu';
import { useBreakpoints } from './useBreakpoints';
import type { FiltersControl } from './useFilterPanel';

export interface HeaderProps {
  readonly seasons: readonly number[];
  readonly season: number | null;
  readonly onSeasonChange: (season: number) => void;
  /** What the year picker picks (its accessible name and placeholder); default "Hunt year". */
  readonly yearLabel?: string;
  /** View switch; left out on pages with one view. */
  readonly view?: View;
  readonly views?: readonly View[];
  readonly onViewChange?: (view: View) => void;
  /** Desktop: the sidebar's hide/show button (absent when filters don't apply, e.g. My hunts). */
  readonly showFilterButton: boolean;
  readonly filterPanel: FiltersControl;
  /** Desktop: the quick filters, between the title and the year picker. */
  readonly quickFilters?: ReactNode;
  /** What the ⋮ menu shares: "Share this search" (default) or "Share this page". */
  readonly share?: ShareKind;
}

const VIEW_LABELS: Readonly<Record<View, { label: string; icon: JSX.Element }>> = {
  list: { label: 'List', icon: <IconList size={16} aria-hidden /> },
  map: { label: 'Map', icon: <IconMap size={16} aria-hidden /> },
  split: { label: 'Both', icon: <IconLayoutColumns size={16} aria-hidden /> },
  calendar: { label: 'Calendar', icon: <IconCalendarEvent size={16} aria-hidden /> },
};

/**
 * Title, hunt year (newest first), view switch (when there is more than one view), account menu
 * (when signed in), and the share/settings menu.
 */
export function Header(props: HeaderProps): JSX.Element {
  const { seasons, season, onSeasonChange, view, views = [], onViewChange, yearLabel = 'Hunt year' } = props;

  const { isDesktop } = useBreakpoints();
  const { filterPanel } = props;

  return (
    <Group h="100%" justify="space-between" wrap="nowrap" className={classes.bar}>
      <Group wrap="nowrap" className={classes.start}>
        <Title order={1} size="h4" className={classes.title}>
          <Box component="span" visibleFrom="sm">
            Georgia Hunting Seasons
          </Box>
          <Box component="span" hiddenFrom="sm">
            GA Hunts
          </Box>
        </Title>
        {props.showFilterButton && isDesktop && (
          <FiltersButton
            placement="header"
            open={filterPanel.opened}
            count={filterPanel.count}
            onToggle={filterPanel.toggle}
          />
        )}
      </Group>

      {props.quickFilters && <Box className={classes.quick}>{props.quickFilters}</Box>}

      <Group wrap="nowrap" className={classes.tools}>
        <SeasonSelect seasons={seasons} season={season} onChange={onSeasonChange} label={yearLabel} />
        {view && onViewChange && views.length > 1 && (
          <SegmentedControl
            size="sm"
            aria-label="View"
            classNames={{ label: classes.viewLabel }}
            value={view}
            onChange={(value) => {
              onViewChange(value);
            }}
            data={views.map((v) => ({
              value: v,
              label: (
                <Group gap={4} wrap="nowrap">
                  {VIEW_LABELS[v].icon}
                  <Text component="span" size="sm" visibleFrom="md">
                    {VIEW_LABELS[v].label}
                  </Text>
                  <VisuallyHidden hiddenFrom="md">{VIEW_LABELS[v].label}</VisuallyHidden>
                </Group>
              ),
            }))}
          />
        )}
        <AccountMenu />
        <SettingsMenu share={props.share ?? 'search'} />
      </Group>
    </Group>
  );
}
