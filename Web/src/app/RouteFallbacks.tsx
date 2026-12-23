import { Center, Group, Loader, Stack, Text, Title } from '@mantine/core';
import { useNetwork } from '@mantine/hooks';
import type { JSX } from 'react';
import { HARVEST_LINK, SEARCH_LINK } from './addresses';
import { AnchorLink } from '../components/AnchorLink';
import { ButtonLink } from '../components/ButtonLink';
import { MAIN_CONTENT_ID } from '../components/layout/SkipLink';
import { OfflineUnavailableState } from '../components/OfflineUnavailableState';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

/**
 * Shown while a page's code or its sign-in check is still loading (the router waits a second
 * before showing it, so fast loads never flash it). Centred where the page will appear. Without a connection the
 * sign-in check waits for one, so it says that instead.
 */
export function PendingScreen(): JSX.Element {
  const { online } = useNetwork();
  return (
    <Center mih="100dvh" p="md">
      {online ? <Loader role="status" aria-label="Loading page" /> : <OfflineUnavailableState />}
    </Center>
  );
}

/** An address we don't have a page for (an old bookmark, a typo): ways back to the search. */
export function NotFoundScreen(): JSX.Element {
  useDocumentTitle('Page not found');
  return (
    <Center component="main" id={MAIN_CONTENT_ID} mih="100dvh" p="md">
      <Stack align="center" gap="sm" maw={420} ta="center">
        <Text fw={700} c="dimmed">
          Georgia Hunting Seasons
        </Text>
        <Title order={1} size="h3">
          Page not found
        </Title>
        <Text c="dimmed">This address doesn’t match a page. It may be an old link, or have a typo.</Text>
        <ButtonLink {...SEARCH_LINK}>Search hunts</ButtonLink>
        <Group gap="md" justify="center">
          <AnchorLink {...SEARCH_LINK} search={{ view: 'calendar' }} size="sm">
            Season calendar
          </AnchorLink>
          <AnchorLink {...HARVEST_LINK} size="sm">
            Harvest results
          </AnchorLink>
        </Group>
      </Stack>
    </Center>
  );
}
