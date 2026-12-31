import { PAGE_USER_HEADER } from '@ga-hunts/api/page-user';
import { Badge, Box, Indicator, Menu, Text, Tooltip, UnstyledButton, VisuallyHidden } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import {
  IconCalendarPlus,
  IconLogout,
  IconMap2,
  IconSettings,
  IconShieldLock,
  IconUser,
  IconUsers,
} from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from '@tanstack/react-router';
import type { JSX } from 'react';
import { api, unwrap } from '../../api/client';
import { SEARCH_LINK } from '../../app/addresses';
import { meQuery, useMe } from '../../auth/session';
import { showMarksLabel } from '../../marks/marks';
import { useGoingCalendar } from '../../marks/useGoingCalendar';
import { useShowMarks } from '../../marks/useMarks';
import { useUiStore } from '../../state/ui';
import { ActionIconLink } from '../ActionIconLink';
import { ButtonLink } from '../ButtonLink';
import { ShowMarksControl } from '../marks/ShowMarks';
import { MenuItemLink } from '../MenuItemLink';
import { UserAvatar } from '../UserAvatar';

/** "Account menu (2 friend requests, 1 hunt invite, 1 trip invite, showing going only)". */
function menuLabel(requests: number, invites: number, trips: number, markedOnly: string | null): string {
  const notes = [
    ...(requests > 0 ? [`${String(requests)} friend request${requests === 1 ? '' : 's'}`] : []),
    ...(invites > 0 ? [`${String(invites)} hunt invite${invites === 1 ? '' : 's'}`] : []),
    ...(trips > 0 ? [`${String(trips)} trip invite${trips === 1 ? '' : 's'}`] : []),
    ...(markedOnly ? [`my marks: ${markedOnly.toLowerCase()}`] : []),
  ];
  return notes.length > 0 ? `Account menu (${notes.join(', ')})` : 'Account menu';
}

/** How many wait for an answer, beside the menu item that leads to them. */
function WaitingBadge({ n }: { readonly n: number }): JSX.Element {
  return (
    <Badge size="sm" color="red" circle aria-label={`${String(n)} waiting`}>
      {n > 9 ? '9+' : n}
    </Badge>
  );
}

/** The only way in for someone signed out, and back to this page afterwards. An icon on phones, as wide as the avatar. */
function SignInButton(): JSX.Element {
  // Never the hash: on a followed trip's page it is the key to that trip.
  const redirect = useLocation({ select: ({ pathname, searchStr }) => `${pathname}${searchStr}` });
  return (
    <>
      <Tooltip label="Sign in or create an account">
        <ActionIconLink
          to="/login"
          search={{ redirect }}
          variant="default"
          size="lg"
          aria-label="Sign in"
          hiddenFrom="sm"
        >
          <IconUser size={18} />
        </ActionIconLink>
      </Tooltip>
      <ButtonLink to="/login" search={{ redirect }} variant="default" size="sm" visibleFrom="sm">
        Sign in
      </ButtonLink>
    </>
  );
}

/** How long signing out waits to hear who is signed in. */
const ASK_MS = 10_000;

/** Whether this user's sign-in is this browser's still: `other` once someone else signed in here, null when the site didn't say. */
async function signInOf(userId: string): Promise<'theirs' | 'over' | 'other' | null> {
  try {
    const { user } = await unwrap(api.me.$get({}, { init: { signal: AbortSignal.timeout(ASK_MS) } }));
    return user === null ? 'over' : user.id === userId ? 'theirs' : 'other';
  } catch {
    return null;
  }
}

/**
 * Ends this user's sign-in in this browser, and never someone else's: the request names them, and the site refuses it when
 * another is signed in here by now. Named here, not by `pageFetch`: the page can have become the next user's while signing
 * out waited, and would name them. Says how that sign-in stands then (`signInOf`).
 */
async function endSession(userId: string): ReturnType<typeof signInOf> {
  try {
    // Loaded on demand: public pages never download the auth client.
    const { authClient } = await import('../../auth/client');
    const { error } = await authClient.signOut({ fetchOptions: { headers: { [PAGE_USER_HEADER]: userId } } });
    if (error === null) return 'over';
    // Only ever for someone else's sign-in: without one, signing out works.
    if (error.status === 401) return 'other';
  } catch {
    // Maybe only the answer was lost.
  }
  return signInOf(userId);
}

/**
 * Signed in: avatar menu ("My marks" choice, Going hunts as an `.ics`, trips, friends, account, admin
 * area for staff, sign out).
 * The avatar shows the number of friend requests, hunt invites and trip invites waiting (Friends and Trips show
 * their own), else a dot while "My marks" isn't the default.
 * Signed out: the Sign in button while registration is open. On an invite-only site, or with sign-in off, the public
 * header stays clean (staff go to /admin, which sends them to sign in).
 */
export function AccountMenu(): JSX.Element | null {
  const me = useMe();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const user = me.data?.user;
  const config = me.data?.config;
  const markedOnly = showMarksLabel(useShowMarks());
  const goingCalendar = useGoingCalendar();

  if (!user) {
    if (!config?.enabled || config.signupMode === 'invite') return null;
    return <SignInButton />;
  }
  const { friend_requests: friendRequests, hunt_invites: huntInvites, trip_invites: tripInvites } = user.notices;
  const requests = friendRequests + huntInvites;
  const waiting = requests + tripInvites;

  const signOut = async (): Promise<void> => {
    // Always: a flag that says nothing is here can be wrong, and what is left would be the next person's to read.
    const phone = await import('../../trips/copies');
    const waits = await phone.stillWaiting(user.id);
    // Someone else is signed in here by now: it can't go from this page, whatever the signal, and the sign-in isn't this user's.
    if (waits !== null && (await signInOf(user.id)) !== 'other') {
      notifications.show({
        color: 'yellow',
        title: `A ${waits} is still waiting for signal`,
        message:
          waits === 'photo'
            ? 'Signing out would lose it. Sign out once it went, or remove it in your trip’s messages.'
            : 'Signing out would lose it. It is on your trip’s page: sign out once it went.',
      });
      return;
    }
    // Before anything here goes: emptied, the phone would look signed out to them while the site still knows them.
    const signIn = await endSession(user.id);
    if (signIn !== 'over' && signIn !== 'other') {
      notifications.show({
        color: 'red',
        title: 'You’re still signed in',
        message: 'The site didn’t answer, so nothing changed here. Try again when you have signal.',
      });
      return;
    }
    const lost = await phone.whatWaits(user.id);
    if (await phone.emptyPhone(user.id)) {
      notifications.show({
        color: 'yellow',
        autoClose: false,
        title: 'A check-in is still on this phone',
        message: 'You signed out before it went, so the others don’t have it. Sign in again to send it.',
      });
    } else if (lost !== null) {
      notifications.show({
        color: 'yellow',
        autoClose: false,
        title: `A ${lost} didn’t go`,
        message: 'You signed out before it went, so it was removed from this phone.',
      });
    }
    // It was this user's sign-in that ended, whatever this tab last noted (another tab may have said they were gone).
    if (signIn === 'over') useUiStore.getState().setSignedInAs(user.id);
    // Nobody's from here on, whether or not the site answers again: that drops all that was this user's (`useMarksOwner`).
    queryClient.setQueryData(meQuery.queryKey, (me) => me && { ...me, user: null });
    // Then what the site says. It fails without a word: the page is nobody's until it is looked at again.
    void queryClient.invalidateQueries({ queryKey: meQuery.queryKey });
    if (signIn === 'other') {
      // Their notifications here are `PushKeeper`'s to see to.
      notifications.show({
        title: 'You’re signed out',
        message: 'Someone else is signed in here now. They stay signed in.',
      });
      await navigate(SEARCH_LINK);
      return;
    }
    await navigate({ to: '/login', search: { notice: 'signed-out' } });
    if (useUiStore.getState().pushFor !== null) await (await import('../../notify/browserPush')).forgetHere();
  };

  return (
    <Menu position="bottom-end" shadow="md" width={280} withinPortal>
      <Tooltip label={`Signed in as ${user.email}`}>
        <Menu.Target>
          <UnstyledButton>
            {/* The button's name. It says who is waiting, so the initials and the number are only a picture of it. */}
            <VisuallyHidden>{menuLabel(friendRequests, huntInvites, tripInvites, markedOnly)}</VisuallyHidden>
            <Indicator
              aria-hidden
              disabled={waiting === 0 && !markedOnly}
              {...(waiting > 0 && { label: waiting > 9 ? '9+' : String(waiting), color: 'red' })}
              size={waiting > 0 ? 16 : 10}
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
          <ShowMarksControl />
        </Box>
        <Menu.Item
          leftSection={<IconCalendarPlus size={16} />}
          disabled={goingCalendar.going === 0 || goingCalendar.busy}
          onClick={() => void goingCalendar.download()}
        >
          Add my Going hunts to my calendar
        </Menu.Item>
        <Menu.Divider />
        <MenuItemLink
          to="/trips"
          leftSection={<IconMap2 size={16} />}
          {...(tripInvites > 0 && { rightSection: <WaitingBadge n={tripInvites} /> })}
        >
          Trips
        </MenuItemLink>
        <MenuItemLink
          to="/friends"
          leftSection={<IconUsers size={16} />}
          {...(requests > 0 && { rightSection: <WaitingBadge n={requests} /> })}
        >
          Friends
        </MenuItemLink>
        <MenuItemLink to="/account" leftSection={<IconSettings size={16} />}>
          Account and security
        </MenuItemLink>
        {user.staff && (
          <MenuItemLink to="/admin" leftSection={<IconShieldLock size={16} />}>
            Admin area
          </MenuItemLink>
        )}
        <Menu.Divider />
        <Menu.Item leftSection={<IconLogout size={16} />} onClick={() => void signOut()}>
          Sign out
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
