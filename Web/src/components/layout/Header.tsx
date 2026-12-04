import { Burger, Group, Indicator, SegmentedControl, Select, Text, Title } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconLayoutColumns, IconList, IconMap } from '@tabler/icons-react';
import type { JSX } from 'react';
import { seasonLabel, seasonLabelShort } from '../../search/format';
import type { View } from '../../search/schema';
import { AccountMenu } from './AccountMenu';
import { SettingsMenu } from './SettingsMenu';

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
  /** Phone/tablet: open the filters drawer. */
  readonly showFilterButton: boolean;
  readonly filtersOpen: boolean;
  readonly activeFilters: number;
  readonly onToggleFilters: () => void;
}

const VIEW_LABELS: Readonly<Record<View, { label: string; icon: JSX.Element }>> = {
  list: { label: 'List', icon: <IconList size={16} /> },
  map: { label: 'Map', icon: <IconMap size={16} /> },
  split: { label: 'Both', icon: <IconLayoutColumns size={16} /> },
};

/**
 * Title, hunt year (newest first), view switch (when there is more than one view), account menu
 * (when signed in), and the share/settings menu.
 */
export function Header(props: HeaderProps): JSX.Element {
  const { seasons, season, onSeasonChange, view, views = [], onViewChange, yearLabel = 'Hunt year' } = props;
  const isNarrow = useMediaQuery('(max-width: 36em)');

  return (
    <Group h="100%" px="sm" gap="sm" justify="space-between" wrap="nowrap">
      <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
        {props.showFilterButton && (
          <Indicator label={props.activeFilters} size={16} disabled={props.activeFilters === 0} offset={4}>
            <Burger opened={props.filtersOpen} onClick={props.onToggleFilters} size="sm" aria-label="Filters" />
          </Indicator>
        )}
        <Title order={1} size="h4" visibleFrom="sm" style={{ whiteSpace: 'nowrap' }}>
          Georgia Hunting Seasons
        </Title>
        <Title order={1} size="h5" hiddenFrom="sm">
          GA Hunts
        </Title>
      </Group>

      <Group gap="xs" wrap="nowrap">
        <Select
          aria-label={yearLabel}
          size="sm"
          w={{ base: 112, sm: 150 }}
          // Compact "2026–27" on phones; full "2026–2027" where there is room.
          data={[...seasons]
            .reverse()
            .map((s) => ({ value: String(s), label: isNarrow ? seasonLabelShort(s) : seasonLabel(s) }))}
          value={season === null ? null : String(season)}
          onChange={(value) => {
            if (value) onSeasonChange(Number(value));
          }}
          allowDeselect={false}
          placeholder={yearLabel}
          comboboxProps={{ shadow: 'md' }}
        />
        {view && onViewChange && views.length > 1 && (
          <SegmentedControl
            size="sm"
            value={view}
            onChange={(value) => {
              onViewChange(value);
            }}
            data={views.map((v) => ({
              value: v,
              label: (
                <Group gap={4} wrap="nowrap" aria-label={VIEW_LABELS[v].label}>
                  {VIEW_LABELS[v].icon}
                  <Text size="sm" visibleFrom="md">
                    {VIEW_LABELS[v].label}
                  </Text>
                </Group>
              ),
            }))}
          />
        )}
        <AccountMenu />
        <SettingsMenu />
      </Group>
    </Group>
  );
}
