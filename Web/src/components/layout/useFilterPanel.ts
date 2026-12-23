import { useDisclosure } from '@mantine/hooks';
import { useUiStore } from '../../state/ui';

export interface FilterPanelState {
  /** Whether the filters panel is currently visible (sidebar on desktop, drawer on mobile/tablet). */
  readonly opened: boolean;
  /** Toggle sidebar visibility on desktop, or open/close the drawer on mobile/tablet. */
  readonly toggle: () => void;
  readonly sidebarHidden: boolean;
  readonly drawerOpen: boolean;
  readonly closeDrawer: () => void;
}

/** The panel's state and its active filter count: what the Filters button, panel heading and page shell share. */
export interface FiltersControl extends FilterPanelState {
  readonly count: number;
}

/**
 * Coordinates the desktop filter sidebar preference (`useUiStore.filtersHidden`) and the
 * phone/tablet filter drawer disclosure under one toggle contract for `Header` and `FilteredPageShell`.
 */
export function useFilterPanel(isDesktop: boolean): FilterPanelState {
  const [drawerOpen, drawer] = useDisclosure(false);
  const filtersHidden = useUiStore((s) => s.filtersHidden);
  const setFiltersHidden = useUiStore((s) => s.setFiltersHidden);

  return {
    opened: isDesktop ? !filtersHidden : drawerOpen,
    toggle: isDesktop
      ? () => {
          setFiltersHidden(!filtersHidden);
        }
      : drawer.toggle,
    sidebarHidden: filtersHidden,
    drawerOpen,
    closeDrawer: drawer.close,
  };
}
