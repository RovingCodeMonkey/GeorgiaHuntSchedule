import { Badge, Box, Button, Indicator, Menu, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { IconLogout, IconSettings, IconShieldLock, IconUsers } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import type { JSX } from 'react';
import { refreshMe, useMe } from '../../auth/session';
import { huntFilterLabel } from '../../marks/marks';
import { dropPersonalQueries, useHuntFilter } from '../../marks/useMarks';
import { ShowHuntsControl } from '../marks/ShowHunts';
import { UserAvatar } from '../UserAvatar';

/** "Account menu (2 friend requests, 1 hunt invite, showing going only)". */
function menuLabel(requests: number, invites: number, markedOnly: string | null): string {
  const notes = [
    ...(requests > 0 ? [`${String(requests)} friend request${requests === 1 ? '' : 's'}`] : []),
    ...(invites > 0 ? [`${String(invites)} hunt invite${invites === 1 ? '' : 's'}`] : []),
    ...(markedOnly ? [`showing ${markedOnly.toLowerCase()} only`] : []),
  ];
  return notes.length > 0 ? `Account menu (${notes.join(', ')})` : 'Account menu';
}

/**
 * Signed in: avatar menu ("Show hunts" choice, friends, account, admin area for staff, sign out).
 * The avatar shows the number of friend requests and hunt invites waiting, else a dot while only
 * marked hunts show.
 * Signed out: a "Sign in" button only when the site allows registration; while accounts are
 * invite-only the public header stays clean (staff go to /admin, which sends them to sign in).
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
  const { friend_requests: friendRequests, hunt_invites: huntInvites } = user.notices;
  const requests = friendRequests + huntInvites;

  const signOut = async (): Promise<void> => {
    // Loaded on demand: public pages never download the auth client.
    const { authClient } = await import('../../auth/client');
    await authClient.signOut();
    await refreshMe(queryClient);
    // Drop anything fetched with the old session (admin data, marks, friends, searches of marked hunts).
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] === 'admin' || q.queryKey[0] === 'account' });
    dropPersonalQueries(queryClient);
    await navigate({ to: '/login', search: { notice: 'signed-out' } });
  };

  return (
    <Menu position="bottom-end" shadow="md" width={280} withinPortal>
      <Tooltip label={`Signed in as ${user.email}`}>
        <Menu.Target>
          <UnstyledButton aria-label={menuLabel(friendRequests, huntInvites, markedOnly)}>
            <Indicator
              disabled={requests === 0 && !markedOnly}
              {...(requests > 0 && { label: requests > 9 ? '9+' : String(requests), color: 'red' })}
              size={requests > 0 ? 16 : 10}
              offset={4}
              withBorder
            >
              <UserAvatar name={user.name} image={user.image} fallback={user.email} size={34} />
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
        <Menu.Item
          component={Link}
          to="/friends"
          leftSection={<IconUsers size={16} />}
          {...(requests > 0 && {
            rightSection: (
              <Badge size="sm" color="red" circle aria-label={`${String(requests)} waiting`}>
                {requests > 9 ? '9+' : requests}
              </Badge>
            ),
          })}
        >
          Friends
        </Menu.Item>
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
