import '@mantine/core/styles/Burger.layer.css';
import '@mantine/core/styles/NavLink.layer.css';
import { Badge, Burger, NavLink, Stack, type NavLinkProps } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import {
  IconCalendarEvent,
  IconDatabase,
  IconFileUpload,
  IconFlag,
  IconHistory,
  IconLayoutDashboard,
  IconList,
  IconMap2,
  IconSparkles,
  IconUsers,
} from '@tabler/icons-react';
import type { Permissions } from '@ga-hunts/api/permissions';
import { createLink, Outlet, useRouterState, type LinkProps } from '@tanstack/react-router';
import { forwardRef, type ComponentPropsWithoutRef, type JSX } from 'react';
import { useDataSources, useLandChanges, useReportCount } from '../../admin/api';
import { sourcesToReview } from '../../admin/data';
import { can, useMe } from '../../auth/session';
import { PageShell } from '../../components/layout/PageShell';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';

const NavAnchor = forwardRef<HTMLAnchorElement, NavLinkProps & Omit<ComponentPropsWithoutRef<'a'>, keyof NavLinkProps>>(
  (props, ref) => <NavLink component="a" ref={ref} {...props} />,
);
NavAnchor.displayName = 'NavAnchor';
const SectionLink = createLink(NavAnchor);

interface NavItem {
  readonly to: NonNullable<LinkProps['to']>;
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
  {
    to: '/admin/public-lands/changes',
    label: 'New and expanded',
    icon: <IconSparkles size={18} />,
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
  {
    to: '/admin/reports',
    label: 'Reported messages',
    icon: <IconFlag size={18} />,
    permission: { report: ['read'] },
  },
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
  // The latest booklet's New and Expanded flags nobody has kept or removed yet.
  const flags = useLandChanges(can(me.data?.user, { publicLand: ['read'] }));
  const toReview = flags.data?.unreviewed ?? 0;
  const openReports = useReportCount(can(me.data?.user, { report: ['read'] })).data?.open ?? 0;
  const countOf = (to: string): number =>
    to === '/admin/data'
      ? waiting
      : to === '/admin/public-lands/changes'
        ? toReview
        : to === '/admin/reports'
          ? openReports
          : 0;
  const activeOf = (to: string): boolean => {
    if (to === '/admin') return pathname === '/admin' || pathname === '/admin/';
    // The lands list doesn't light up on the flags page under it.
    if (to === '/admin/public-lands' && pathname.startsWith('/admin/public-lands/changes')) return false;
    return pathname.startsWith(to);
  };
  // "Hunts · Admin": the section lit up in the navigation (from the whole list, so the tab is named
  // even before the user's permissions load).
  const section = ADMIN_NAV.find((item) => item.to !== '/admin' && activeOf(item.to));
  useDocumentTitle(section ? `${section.label} · Admin` : 'Admin');

  return (
    <PageShell
      navbarOpened={opened}
      burger={<Burger opened={opened} onClick={toggle} hiddenFrom="md" size="sm" aria-label="Admin menu" />}
      navbar={
        <Stack gap={2} component="nav" aria-label="Admin sections">
          {items.map((item) => (
            <SectionLink
              key={item.to}
              to={item.to}
              // The router marks every parent path as current (aria-current, which Mantine styles):
              // only the exact page; `active` below decides the highlight.
              activeOptions={{ exact: true }}
              label={item.label}
              leftSection={item.icon}
              rightSection={
                countOf(item.to) > 0 ? (
                  <Badge size="sm" circle aria-label={`${String(countOf(item.to))} waiting for review`}>
                    {countOf(item.to)}
                  </Badge>
                ) : undefined
              }
              active={activeOf(item.to)}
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
