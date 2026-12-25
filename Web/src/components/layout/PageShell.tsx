import { AppShell, Group, Text } from '@mantine/core';
import type { JSX, ReactNode } from 'react';
import { SEARCH_LINK } from '../../app/addresses';
import { AnchorLink } from '../AnchorLink';
import { AccountMenu } from './AccountMenu';
import { OfflineBanner } from './OfflineBanner';
import { SettingsMenu, type ShareKind } from './SettingsMenu';
import { HEADER_HEIGHT } from './sizes';
import { MAIN_CONTENT_ID, SkipLink } from './SkipLink';
import { TripStripSlot } from './TripStripSlot';

/** Header (title back to search, account and settings menus) around a signed-in page. */
export function PageShell({
  children,
  navbar,
  navbarOpened = false,
  burger,
  share = false,
}: {
  readonly children: ReactNode;
  /** Optional side navigation (the admin area). */
  readonly navbar?: ReactNode;
  readonly navbarOpened?: boolean;
  /** Phone/tablet toggle for the navbar, shown at the left of the header. */
  readonly burger?: ReactNode;
  /** What the ⋮ menu's share item shares (default: nothing, for signed-in pages). */
  readonly share?: ShareKind;
}): JSX.Element {
  return (
    <AppShell
      header={{ height: HEADER_HEIGHT }}
      {...(navbar !== undefined && {
        navbar: { width: 240, breakpoint: 'md', collapsed: { mobile: !navbarOpened } },
      })}
      padding="md"
    >
      <SkipLink />
      <AppShell.Header>
        <Group h="100%" px="sm" justify="space-between" wrap="nowrap">
          <Group gap="sm" wrap="nowrap">
            {burger}
            <AnchorLink {...SEARCH_LINK} underline="never" c="inherit">
              <Text component="span" fw={700} size="lg" visibleFrom="sm" style={{ whiteSpace: 'nowrap' }}>
                Georgia Hunting Seasons
              </Text>
              <Text component="span" fw={700} size="md" hiddenFrom="sm" style={{ whiteSpace: 'nowrap' }}>
                GA Hunts
              </Text>
            </AnchorLink>
          </Group>
          <Group gap="xs" wrap="nowrap">
            <AccountMenu />
            <SettingsMenu share={share} />
          </Group>
        </Group>
      </AppShell.Header>
      {navbar !== undefined && <AppShell.Navbar p="sm">{navbar}</AppShell.Navbar>}
      <AppShell.Main id={MAIN_CONTENT_ID} tabIndex={-1}>
        <TripStripSlot />
        <OfflineBanner />
        {children}
      </AppShell.Main>
    </AppShell>
  );
}
