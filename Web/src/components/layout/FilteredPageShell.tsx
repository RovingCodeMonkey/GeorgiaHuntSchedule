import { AppShell, Box, Button, Drawer, Group, ScrollArea } from '@mantine/core';
import type { JSX, ReactNode } from 'react';
import classes from './layout.module.css';
import { HEADER_HEIGHT, NAVBAR_WIDTH, QUICK_BAR_HEIGHT, SCOPE_BAR_HEIGHT } from './sizes';
import { MAIN_CONTENT_ID, SkipLink } from './SkipLink';
import { useBreakpoints } from './useBreakpoints';

export interface FilteredPageShellProps {
  /** The header row (usually `Header`). */
  readonly header: ReactNode;
  /** The Public land / Statewide / Harvest switch, in its own row under the header. */
  readonly scopeSwitch: ReactNode;
  /** The quick filters, in a third row under the switch (phones and tablets; desktop puts them in the header). */
  readonly quickFilters?: ReactNode;
  /** The filter panel: a fixed sidebar on desktop, a drawer elsewhere; null when filters don't apply (no sidebar). */
  readonly filters: ReactNode;
  /** The phone and tablet drawer; the page owns its state (the header's filter button toggles it). */
  readonly drawerOpen: boolean;
  readonly onCloseDrawer: () => void;
  /** The drawer's closing button, e.g. "Show 12 hunts". */
  readonly drawerButtonLabel: string;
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
  drawerOpen,
  onCloseDrawer,
  drawerButtonLabel,
  children,
}: FilteredPageShellProps): JSX.Element {
  const { isDesktop, isTablet } = useBreakpoints();
  return (
    <AppShell
      header={{ height: HEADER_HEIGHT + SCOPE_BAR_HEIGHT + (quickFilters ? QUICK_BAR_HEIGHT : 0) }}
      navbar={{ width: NAVBAR_WIDTH, breakpoint: 'lg', collapsed: { mobile: true, desktop: filters === null } }}
      padding={0}
    >
      <SkipLink />
      <AppShell.Header>
        <Box h={HEADER_HEIGHT}>{header}</Box>
        <Group h={SCOPE_BAR_HEIGHT} px="sm" className={classes.scopeBar}>
          {scopeSwitch}
        </Group>
        {quickFilters && (
          <Box h={QUICK_BAR_HEIGHT} className={classes.scopeBar}>
            {quickFilters}
          </Box>
        )}
      </AppShell.Header>

      {isDesktop && filters !== null && (
        <AppShell.Navbar>
          <ScrollArea p="md" type="auto">
            {filters}
          </ScrollArea>
        </AppShell.Navbar>
      )}

      <AppShell.Main id={MAIN_CONTENT_ID} tabIndex={-1}>
        {children}
      </AppShell.Main>

      {!isDesktop && (
        <Drawer
          opened={drawerOpen}
          onClose={onCloseDrawer}
          title="Filters"
          position="left"
          size={isTablet ? 400 : '100%'}
          scrollAreaComponent={ScrollArea.Autosize}
        >
          {filters}
          <Button fullWidth mt="lg" onClick={onCloseDrawer} className={classes.safeBottom}>
            {drawerButtonLabel}
          </Button>
        </Drawer>
      )}
    </AppShell>
  );
}
