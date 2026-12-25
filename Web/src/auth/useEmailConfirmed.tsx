import { Group, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconCheck } from '@tabler/icons-react';
import { getRouteApi } from '@tanstack/react-router';
import { useEffect } from 'react';
import { SEARCH_LINK } from '../app/addresses';
import type { SearchState } from '../search/schema';
import { compactSearch } from '../search/url';
import { useMe } from './session';

const route = getRouteApi('/hunt/$state/');

/**
 * The search page after the link in the "confirm your email" message (`CONFIRMED_PATH`), which signs its reader in: says
 * so once, and takes the notice out of the address. Without a session the link did not work, or was opened again on
 * another device: the sign-in page says which.
 */
export function useEmailConfirmed({ notice, error }: Pick<SearchState, 'notice' | 'error'>): void {
  const navigate = route.useNavigate();
  const me = useMe().data;
  const waiting = notice === undefined || me === undefined;
  const signedIn = me?.user != null;

  useEffect(() => {
    if (waiting) return;
    if (!signedIn || error !== undefined) {
      void navigate({ to: '/login', search: error === undefined ? { notice } : { error }, replace: true });
      return;
    }
    notifications.show({
      id: 'email-confirmed',
      color: 'green',
      position: 'bottom-right',
      message: (
        <Group gap="xs" wrap="nowrap">
          <Text span c="green" lh={0}>
            <IconCheck size={18} aria-hidden />
          </Text>
          <span>
            <b>Email confirmed.</b> You’re signed in.
          </span>
        </Group>
      ),
    });
    void navigate({
      ...SEARCH_LINK,
      search: (prev) => compactSearch<SearchState>({ ...prev, notice: undefined, error: undefined }),
      replace: true,
    });
  }, [waiting, signedIn, notice, error, navigate]);
}
