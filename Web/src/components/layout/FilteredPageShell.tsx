import { AppShell, Box, Button, Drawer, Group, ScrollArea } from '@mantine/core';
import type { JSX, ReactNode } from 'react';
import classes from './layout.module.css';
import { OfflineBanner } from './OfflineBanner';
import { HEADER_HEIGHT, NAVBAR_WIDTH, SCOPE_BAR_HEIGHT } from './sizes';
import { MAIN_CONTENT_ID, SkipLink } from './SkipLink';
import { useBreakpoints } from './useBreakpoints';

/** DOM id of the filters sidebar/drawer, referenced by the header toggle's `aria-controls`. */
export const FILTERS_PANEL_ID = 'filters-panel';

export interface FilteredPageShellProps {
  /** The header row (usually `Header`). */
  readonly header: ReactNode;
  /** The Public land / Statewide / Harvest switch, in its own row under the header. */
  readonly scopeSwitch: ReactNode;
  /** The quick filters, in a third row under the switch (phones and tablets; desktop puts them in the header). */
  readonly quickFilters?: ReactNode;
  /** The filter panel: a fixed sidebar on desktop, a drawer elsewhere; null when filters don't apply (no sidebar). */
  readonly filters: ReactNode;
  /** Desktop: collapse and unmount the filters sidebar while keeping the header toggle visible. */
  readonly sidebarHidden?: boolean;
  /** The phone and tablet drawer; the page owns its state (the header's filter button toggles it). */
  readonly drawerOpen: boolean;
  readonly onCloseDrawer: () => void;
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
  sidebarHidden = false,
  drawerOpen,
  onCloseDrawer,
  drawerButtonLabel,
  fillViewport = false,
  children,
}: FilteredPageShellProps): JSX.Element {
  const { isDesktop, isTablet } = useBreakpoints();
  const hideSidebar = filters === null || sidebarHidden;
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
          <ScrollArea p="md" type="auto">
            {filters}
          </ScrollArea>
        </AppShell.Navbar>
      )}

      <AppShell.Main id={MAIN_CONTENT_ID} tabIndex={-1} className={fillViewport ? classes.mainFill : undefined}>
        <OfflineBanner />
        {quickFilters && <Box className={classes.quickRow}>{quickFilters}</Box>}
        {children}
      </AppShell.Main>

      {!isDesktop && (
        <Drawer
          id={FILTERS_PANEL_ID}
          opened={drawerOpen}
          onClose={onCloseDrawer}
          title="Filters"
          position="left"
          size={isTablet ? 400 : '100%'}
          scrollAreaComponent={ScrollArea.Autosize}
        >
          {filters}
          <Box className={classes.drawerCta}>
            <Button fullWidth onClick={onCloseDrawer}>
              {drawerButtonLabel}
            </Button>
          </Box>
        </Drawer>
      )}
    </AppShell>
  );
}
