import { Badge, Burger, NavLink, Stack } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import {
  IconCalendarEvent,
  IconDatabase,
  IconFileUpload,
  IconHistory,
  IconLayoutDashboard,
  IconList,
  IconMap2,
  IconUsers,
} from '@tabler/icons-react';
import type { Permissions } from '@ga-hunts/api/permissions';
import { Link, Outlet, useRouterState } from '@tanstack/react-router';
import type { JSX } from 'react';
import { useDataSources } from '../../admin/api';
import { sourcesToReview } from '../../admin/data';
import { can, useMe } from '../../auth/session';
import { PageShell } from '../../components/layout/PageShell';

interface NavItem {
  readonly to: string;
  readonly label: string;
  readonly icon: JSX.Element;
  /** Shown only to users whose roles grant this (the server checks again). */
  readonly permission: Permissions;
}

/** Admin sections; each appears only for roles that may use it. */
const ADMIN_NAV: readonly NavItem[] = [
  { to: '/admin', label: 'Overview', icon: <IconLayoutDashboard size={18} />, permission: { hunt: ['read'] } },
  { to: '/admin/hunts', label: 'Hunts', icon: <IconCalendarEvent size={18} />, permission: { hunt: ['read'] } },
  {
    to: '/admin/public-lands',
    label: 'Public lands',
    icon: <IconMap2 size={18} />,
    permission: { publicLand: ['read'] },
  },
  { to: '/admin/lookups', label: 'Lookup lists', icon: <IconList size={18} />, permission: { lookup: ['read'] } },
  {
    to: '/admin/imports',
    label: 'Booklet imports',
    icon: <IconFileUpload size={18} />,
    permission: { import: ['read'] },
  },
  { to: '/admin/data', label: 'Data sources', icon: <IconDatabase size={18} />, permission: { data: ['read'] } },
  { to: '/admin/users', label: 'Users', icon: <IconUsers size={18} />, permission: { user: ['list'] } },
  { to: '/admin/audit', label: 'Change history', icon: <IconHistory size={18} />, permission: { audit: ['read'] } },
];

/** The admin area's frame: side navigation (a drawer on phones) around the current section. */
export function AdminLayout(): JSX.Element {
  const me = useMe();
  const [opened, { toggle, close }] = useDisclosure(false);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const items = ADMIN_NAV.filter((item) => can(me.data?.user, item.permission));
  // Sources with loads waiting for review, beside "Data sources".
  const sources = useDataSources(can(me.data?.user, { data: ['read'] }));
  const waiting = sourcesToReview(sources.data ?? []);

  return (
    <PageShell
      navbarOpened={opened}
      burger={<Burger opened={opened} onClick={toggle} hiddenFrom="md" size="sm" aria-label="Admin menu" />}
      navbar={
        <Stack gap={2} component="nav" aria-label="Admin sections">
          {items.map((item) => (
            <NavLink
              key={item.to}
              component={Link}
              to={item.to}
              label={item.label}
              leftSection={item.icon}
              rightSection={
                item.to === '/admin/data' && waiting > 0 ? (
                  <Badge size="sm" circle aria-label={`${String(waiting)} waiting for review`}>
                    {waiting}
                  </Badge>
                ) : undefined
              }
              active={
                item.to === '/admin' ? pathname === '/admin' || pathname === '/admin/' : pathname.startsWith(item.to)
              }
              onClick={close}
            />
          ))}
        </Stack>
      }
    >
      <Outlet />
    </PageShell>
  );
}
