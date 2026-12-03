import { Anchor, AppShell, Group, Title } from '@mantine/core';
import { Link } from '@tanstack/react-router';
import type { JSX, ReactNode } from 'react';
import { AccountMenu } from './AccountMenu';
import { SettingsMenu } from './SettingsMenu';

const HEADER_HEIGHT = 60;

/** Header (title back to search, account and settings menus) around a signed-in page. */
export function PageShell({
  children,
  navbar,
  navbarOpened = false,
  burger,
}: {
  readonly children: ReactNode;
  /** Optional side navigation (the admin area). */
  readonly navbar?: ReactNode;
  readonly navbarOpened?: boolean;
  /** Phone/tablet toggle for the navbar, shown at the left of the header. */
  readonly burger?: ReactNode;
}): JSX.Element {
  return (
    <AppShell
      header={{ height: HEADER_HEIGHT }}
      {...(navbar !== undefined && {
        navbar: { width: 240, breakpoint: 'md', collapsed: { mobile: !navbarOpened } },
      })}
      padding="md"
    >
      <AppShell.Header>
        <Group h="100%" px="sm" justify="space-between" wrap="nowrap">
          <Group gap="sm" wrap="nowrap">
            {burger}
            <Anchor component={Link} to="/" underline="never" c="inherit">
              <Title order={1} size="h4" visibleFrom="sm" style={{ whiteSpace: 'nowrap' }}>
                Georgia Hunting Seasons
              </Title>
              <Title order={1} size="h5" hiddenFrom="sm">
                GA Hunts
              </Title>
            </Anchor>
          </Group>
          <Group gap="xs" wrap="nowrap">
            <AccountMenu />
            <SettingsMenu />
          </Group>
        </Group>
      </AppShell.Header>
      {navbar !== undefined && <AppShell.Navbar p="sm">{navbar}</AppShell.Navbar>}
      <AppShell.Main>{children}</AppShell.Main>
    </AppShell>
  );
}
