import { firstName } from '@ga-hunts/api/trip-events';
import { AppShell, Center, Group, Loader, Stack, Text } from '@mantine/core';
import { useLocation } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import type { JSX, ReactNode } from 'react';
import { api, unwrap } from '../../api/client';
import { SEARCH_LINK } from '../../app/addresses';
import { AnchorLink } from '../../components/AnchorLink';
import layout from '../../components/layout/layout.module.css';
import { OfflineBanner } from '../../components/layout/OfflineBanner';
import { SettingsMenu } from '../../components/layout/SettingsMenu';
import { HEADER_HEIGHT } from '../../components/layout/sizes';
import { MAIN_CONTENT_ID, SkipLink } from '../../components/layout/SkipLink';
import { useBreakpoints } from '../../components/layout/useBreakpoints';
import { QueryErrorAlert } from '../../components/QueryErrorAlert';
import { FollowView } from '../../components/trips/FollowView';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { isGone, staleSince, useFollowerHeard, useFollowLink, useLinkRequests } from '../../trips/useFollow';
import { AuthLayout } from '../auth/AuthLayout';

const GONE = 'This link has stopped working';

/**
 * Someone's trip, for whoever they sent the private link to (`/t#<key>`), without signing in. The key is after the #, so it
 * reaches no server log, and goes to the API in a body. The page is never kept offline, counted or found by a search
 * engine.
 */
export function FollowPage(): JSX.Element {
  const key = useLocation({ select: (l) => l.hash });
  return <Followed key={key} linkKey={key} />;
}

function Followed({ linkKey }: { readonly linkKey: string }): JSX.Element {
  const found = useFollowLink(linkKey);
  const queryClient = useQueryClient();
  const { isDesktop } = useBreakpoints();
  const person = found.data?.person ?? '';
  const heard = useFollowerHeard(useLinkRequests(linkKey), person);
  const gone = linkKey === '' || isGone(found.error);
  useDocumentTitle(gone ? GONE : person ? `${firstName(person)}’s trip` : 'Follow a trip');
  if (gone) {
    return (
      <AuthLayout title={GONE}>
        <Text size="sm">The trip is over, or the person who sent it turned the link off. Ask them for a new one.</Text>
      </AuthLayout>
    );
  }
  if (!found.data) {
    return (
      <FollowShell>
        {found.error ? (
          <Stack p="md">
            <QueryErrorAlert title="Could not load the trip" error={found.error} onRetry={() => void found.refetch()} />
          </Stack>
        ) : (
          <Center p="xl">
            <Loader role="status" aria-label="Loading the trip" />
          </Center>
        )}
      </FollowShell>
    );
  }
  return (
    <FollowShell fill={isDesktop}>
      <FollowView
        follow={found.data}
        asOf={staleSince(found)}
        ends="this link stops working a week after everyone on the trip is home"
        onHeard={heard}
        onAskPreview={() => unwrap(api.follow['ask-preview'].$post({ json: { key: linkKey } }))}
        onAskSend={() => unwrap(api.follow.ask.$post({ json: { key: linkKey } }))}
        onAsked={() => {
          void queryClient.invalidateQueries({ queryKey: ['follow', linkKey] });
        }}
        named
      />
    </FollowShell>
  );
}

/** The site's name and the settings: whoever opens the link needs no account, so nothing here is about one. */
function FollowShell({
  fill = false,
  children,
}: {
  readonly fill?: boolean;
  readonly children: ReactNode;
}): JSX.Element {
  return (
    <AppShell header={{ height: HEADER_HEIGHT }} padding={0}>
      <SkipLink />
      <AppShell.Header>
        <Group h="100%" px="sm" justify="space-between" wrap="nowrap">
          <AnchorLink {...SEARCH_LINK} underline="never" c="inherit">
            <Text component="span" fw={700} size="lg" visibleFrom="sm" style={{ whiteSpace: 'nowrap' }}>
              Georgia Hunting Seasons
            </Text>
            <Text component="span" fw={700} size="md" hiddenFrom="sm" style={{ whiteSpace: 'nowrap' }}>
              GA Hunts
            </Text>
          </AnchorLink>
          <SettingsMenu share={false} />
        </Group>
      </AppShell.Header>
      <AppShell.Main id={MAIN_CONTENT_ID} tabIndex={-1} className={fill ? layout.mainFill : undefined}>
        <OfflineBanner />
        {children}
      </AppShell.Main>
    </AppShell>
  );
}
