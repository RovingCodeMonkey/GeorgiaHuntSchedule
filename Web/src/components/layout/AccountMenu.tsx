import { Avatar, Box, Button, Indicator, Menu, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { IconLogout, IconSettings, IconShieldLock } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import type { JSX } from 'react';
import { refreshMe, useMe } from '../../auth/session';
import { huntFilterLabel } from '../../marks/marks';
import { dropPersonalQueries, useHuntFilter } from '../../marks/useMarks';
import { ShowHuntsControl } from '../marks/ShowHunts';

function initials(name: string, email: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 0 ? words.slice(0, 2).map((w) => w[0]) : [email[0]];
  return letters.join('').toUpperCase();
}

/**
 * Signed in: avatar menu ("Show hunts" choice, account, admin area for staff, sign out); a dot on
 * the avatar while only marked hunts show. Signed out: a "Sign in"
 * button only when the site allows registration; while accounts are invite-only the public
 * header stays clean (staff go to /admin, which sends them to sign in).
 */
export function AccountMenu(): JSX.Element | null {
  const me = useMe();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const user = me.data?.user;
  const config = me.data?.config;
  const markedOnly = huntFilterLabel(useHuntFilter());

  if (!user) {
    if (!config?.enabled || config.signupMode === 'invite') return null;
    return (
      <Button component={Link} to="/login" variant="default" size="sm">
        Sign in
      </Button>
    );
  }

  const signOut = async (): Promise<void> => {
    // Loaded on demand: public pages never download the auth client.
    const { authClient } = await import('../../auth/client');
    await authClient.signOut();
    await refreshMe(queryClient);
    // Drop anything fetched with the old session (admin data, marks, searches of marked hunts).
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] === 'admin' || q.queryKey[0] === 'account' });
    dropPersonalQueries(queryClient);
    await navigate({ to: '/login', search: { notice: 'signed-out' } });
  };

  return (
    <Menu position="bottom-end" shadow="md" width={280} withinPortal>
      <Tooltip label={`Signed in as ${user.email}`}>
        <Menu.Target>
          <UnstyledButton
            aria-label={markedOnly ? `Account menu (showing ${markedOnly.toLowerCase()} only)` : 'Account menu'}
          >
            <Indicator disabled={!markedOnly} size={10} offset={4} withBorder>
              <Avatar color="initials" name={user.name} radius="xl" size={34}>
                {initials(user.name, user.email)}
              </Avatar>
            </Indicator>
          </UnstyledButton>
        </Menu.Target>
      </Tooltip>
      <Menu.Dropdown>
        <Menu.Label>
          <Text size="sm" fw={600} c="var(--mantine-color-text)" truncate>
            {user.name}
          </Text>
          <Text size="xs" truncate>
            {user.email}
          </Text>
        </Menu.Label>
        <Menu.Divider />
        <Box px="sm" py={6}>
          <ShowHuntsControl />
        </Box>
        <Menu.Divider />
        <Menu.Item component={Link} to="/account" leftSection={<IconSettings size={16} />}>
          Account and security
        </Menu.Item>
        {user.staff && (
          <Menu.Item component={Link} to="/admin" leftSection={<IconShieldLock size={16} />}>
            Admin area
          </Menu.Item>
        )}
        <Menu.Divider />
        <Menu.Item leftSection={<IconLogout size={16} />} onClick={() => void signOut()}>
          Sign out
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
