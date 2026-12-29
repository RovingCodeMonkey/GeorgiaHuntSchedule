import { ActionIcon, AppShell, Group, Title } from '@mantine/core';
import { IconArrowLeft, IconHome } from '@tabler/icons-react';
import { useCanGoBack, useRouter } from '@tanstack/react-router';
import type { JSX, ReactNode } from 'react';
import { SEARCH_LINK } from '../../app/addresses';
import { ActionIconLink } from '../ActionIconLink';
import { AccountMenu } from './AccountMenu';
import layout from './layout.module.css';
import { OfflineBanner } from './OfflineBanner';
import { SettingsMenu } from './SettingsMenu';
import { HEADER_HEIGHT } from './sizes';
import { MAIN_CONTENT_ID, SkipLink } from './SkipLink';

/**
 * A page you reach from somewhere else (an area, a trip): Back, the hunt search, the page's title, its own controls, then
 * the account and settings menus. `fillViewport` lets a split view (map beside the rest) fill the window on desktop.
 */
export function BackShell({
  title,
  actions,
  fillViewport = false,
  share = 'page',
  back = 'search',
  noSignal = null,
  body,
}: {
  readonly title: string;
  /** Controls beside the menus (the area's hunt year). */
  readonly actions?: ReactNode;
  readonly fillViewport?: boolean;
  /** The settings menu's Share: this page's link, or none (a personal page). */
  readonly share?: 'page' | false;
  /** Where Back goes when there is no history (a link opened in a new tab). */
  readonly back?: 'search' | 'trips';
  /** What the page shows without signal, in place of the usual line about being offline. */
  readonly noSignal?: string | null;
  readonly body: ReactNode;
}): JSX.Element {
  const router = useRouter();
  const canGoBack = useCanGoBack();
  return (
    <AppShell header={{ height: HEADER_HEIGHT }} padding={0}>
      <SkipLink />
      <AppShell.Header>
        <Group h="100%" px="sm" gap="xs" justify="space-between" wrap="nowrap">
          <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
            <ActionIcon
              variant="subtle"
              color="gray"
              size={44}
              aria-label="Back"
              onClick={() => {
                // Back to the page that led here; else to `back`.
                if (canGoBack) router.history.back();
                else void router.navigate(back === 'trips' ? { to: '/trips' } : SEARCH_LINK);
              }}
            >
              <IconArrowLeft size={22} />
            </ActionIcon>
            {/* A link opened from a message has nothing to go back to. Beside a page's own controls a phone has no room. */}
            <ActionIconLink
              {...SEARCH_LINK}
              variant="subtle"
              color="gray"
              size={44}
              aria-label="Hunt search"
              {...(actions !== undefined && { visibleFrom: 'sm' as const })}
            >
              <IconHome size={20} />
            </ActionIconLink>
            <Title order={1} size="h4" lineClamp={1}>
              {title}
            </Title>
          </Group>
          <Group gap="xs" wrap="nowrap">
            {actions}
            <AccountMenu />
            <SettingsMenu share={share} />
          </Group>
        </Group>
      </AppShell.Header>
      <AppShell.Main id={MAIN_CONTENT_ID} tabIndex={-1} className={fillViewport ? layout.mainFill : undefined}>
        <OfflineBanner words={noSignal} />
        {body}
      </AppShell.Main>
    </AppShell>
  );
}
