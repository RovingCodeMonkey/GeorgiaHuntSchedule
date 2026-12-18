import type { MeResponse, MeUser } from '@ga-hunts/api/rpc';
import { Button, Group, Switch } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type JSX } from 'react';
import { api, ApiError, unwrap } from '../../api/client';
import { meQuery } from '../../auth/session';
import { Section } from './shared';

/** "Remember my last search" and "Forget my saved search" (the search page restores it on a bare address). */
export function SearchSettingsSection({ user }: { readonly user: MeUser }): JSX.Element {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  /** Changes the cached user at once, and puts it back if the server refuses. */
  const optimistic = async (
    patch: Partial<MeUser>,
    write: () => Promise<unknown>,
    failure: string,
  ): Promise<boolean> => {
    const before = queryClient.getQueryData<MeResponse>(meQuery.queryKey);
    if (before?.user)
      queryClient.setQueryData<MeResponse>(meQuery.queryKey, { ...before, user: { ...before.user, ...patch } });
    try {
      await write();
      return true;
    } catch (err) {
      if (before) queryClient.setQueryData(meQuery.queryKey, before);
      // A lost connection says so; anything else gets the plain sentence.
      const message = err instanceof ApiError && err.code === 'NETWORK' ? err.message : failure;
      notifications.show({ color: 'red', message });
      return false;
    }
  };

  const setRemember = (on: boolean): void => {
    // Turning it off also forgets the saved search, on the server and here.
    void optimistic(
      on ? { remember_search: true } : { remember_search: false, saved_search: null },
      () => unwrap(api.me.settings.$put({ json: { remember_search: on } })),
      'Could not save that choice. Try again.',
    );
  };

  const forget = async (): Promise<void> => {
    setBusy(true);
    const done = await optimistic(
      { saved_search: null },
      () => unwrap(api.me.searches[':page'].$delete({ param: { page: 'search' } })),
      'Could not forget your search. Try again.',
    );
    setBusy(false);
    if (done) notifications.show({ message: 'Saved search forgotten.' });
  };

  return (
    <Section
      title="Search"
      description="When you open the site's address on any device, the search page shows the search you last made. A link with its own filters always opens as it is."
    >
      <Switch
        label="Remember my last search"
        checked={user.remember_search}
        onChange={(event) => {
          setRemember(event.currentTarget.checked);
        }}
      />
      <Group>
        <Button
          variant="default"
          disabled={!user.saved_search}
          loading={busy}
          onClick={() => {
            void forget();
          }}
        >
          Forget my saved search
        </Button>
      </Group>
    </Section>
  );
}
