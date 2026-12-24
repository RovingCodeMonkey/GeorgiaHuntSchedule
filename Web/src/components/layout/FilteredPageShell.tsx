import { AppShell, Badge, Box, Button, Drawer, Group, ScrollArea, Title } from '@mantine/core';
import type { JSX, ReactNode } from 'react';
import { FiltersButton } from './FiltersButton';
import { FILTERS_BUTTON_ID, FILTERS_PANEL_ID } from './ids';
import classes from './layout.module.css';
import { OfflineBanner } from './OfflineBanner';
import { HEADER_HEIGHT, NAVBAR_WIDTH, QUICK_BAR_HEIGHT, SCOPE_BAR_HEIGHT } from './sizes';
import { MAIN_CONTENT_ID, SkipLink } from './SkipLink';
import { TripStripSlot } from './TripStripSlot';
import { useBreakpoints } from './useBreakpoints';
import type { FiltersControl } from './useFilterPanel';

export interface FilteredPageShellProps {
  /** The header row (usually `Header`). */
  readonly header: ReactNode;
  /** The Public land / Statewide / Harvest switch, in its own row under the header. */
  readonly scopeSwitch: ReactNode;
  /** The quick filters, in a third row under the switch (phones and tablets; desktop puts them in the header). */
  readonly quickFilters?: ReactNode;
  /** The filter panel: a fixed sidebar on desktop, a drawer elsewhere; null when filters don't apply (no sidebar). */
  readonly filters: ReactNode;
  /**
   * Desktop: whether the sidebar is collapsed and unmounted. Phones and tablets: the drawer, and the
   * Filters button that leads the quick filters row.
   */
  readonly filterPanel: FiltersControl;
  /** The drawer's closing button, e.g. "Show 12 hunts". */
  readonly drawerButtonLabel: string;
  /** Lock AppShell.Main to 100dvh flex column so full-height map and split panels never overflow the viewport. */
  readonly fillViewport?: boolean;
  readonly children: ReactNode;
}

/**
 * The search and harvest results pages' frame: header and scope switch on top, filters beside the
 * content on desktop and in a drawer on phones and tablets.
 */
export function FilteredPageShell({
  header,
  scopeSwitch,
  quickFilters,
  filters,
  filterPanel,
  drawerButtonLabel,
  fillViewport = false,
  children,
}: FilteredPageShellProps): JSX.Element {
  const { isDesktop, isTablet } = useBreakpoints();
  const hideSidebar = filters === null || filterPanel.sidebarHidden;
  const rowButton = !isDesktop && filters !== null;
  return (
    <AppShell
      header={{ height: HEADER_HEIGHT + SCOPE_BAR_HEIGHT }}
      navbar={{ width: NAVBAR_WIDTH, breakpoint: 'lg', collapsed: { mobile: true, desktop: hideSidebar } }}
      padding={0}
    >
      <SkipLink />
      <AppShell.Header>
        <Box h={HEADER_HEIGHT}>{header}</Box>
        <Group h={SCOPE_BAR_HEIGHT} px="sm" className={classes.scopeBar}>
          {scopeSwitch}
        </Group>
      </AppShell.Header>

      {isDesktop && !hideSidebar && (
        <AppShell.Navbar id={FILTERS_PANEL_ID} aria-label="Filters">
          <Group h={48} px="md" justify="space-between" wrap="nowrap" className={classes.panelHeading}>
            <Group gap="xs" wrap="nowrap">
              <Title order={2} size="h5">
                Filters
              </Title>
              {filterPanel.count > 0 && (
                <Badge size="sm" px={5} miw={18} aria-hidden>
                  {filterPanel.count}
                </Badge>
              )}
            </Group>
            <Button
              variant="subtle"
              size="compact-sm"
              aria-label="Hide filters"
              onClick={() => {
                // This button goes with the panel: hand focus to the header's Filters button first.
                document.getElementById(FILTERS_BUTTON_ID)?.focus();
                filterPanel.toggle();
              }}
            >
              Hide
            </Button>
          </Group>
          <ScrollArea p="md" type="auto" flex={1} mih={0}>
            {filters}
          </ScrollArea>
        </AppShell.Navbar>
      )}

      <AppShell.Main id={MAIN_CONTENT_ID} tabIndex={-1} className={fillViewport ? classes.mainFill : undefined}>
        <TripStripSlot />
        <OfflineBanner />
        {(rowButton || quickFilters) && (
          <Box className={classes.quickRow}>
            {rowButton && (
              <Group h={QUICK_BAR_HEIGHT} pl="sm" pr={6} wrap="nowrap" className={classes.quickRowFilters}>
                <FiltersButton
                  placement="row"
                  open={filterPanel.opened}
                  count={filterPanel.count}
                  onToggle={filterPanel.toggle}
                />
              </Group>
            )}
            <Box className={classes.quickRowScroll}>{quickFilters}</Box>
          </Box>
        )}
        {children}
      </AppShell.Main>

      {!isDesktop && (
        <Drawer
          id={FILTERS_PANEL_ID}
          opened={filterPanel.drawerOpen}
          onClose={filterPanel.closeDrawer}
          title="Filters"
          position="left"
          size={isTablet ? 400 : '100%'}
          scrollAreaComponent={ScrollArea.Autosize}
        >
          {filters}
          <Box className={classes.drawerCta}>
            <Button fullWidth onClick={filterPanel.closeDrawer}>
              {drawerButtonLabel}
            </Button>
          </Box>
        </Drawer>
      )}
    </AppShell>
  );
}
