import {
  ActionIcon,
  ColorSwatch,
  Group,
  Menu,
  SegmentedControl,
  Stack,
  Text,
  Tooltip,
  UnstyledButton,
  useComputedColorScheme,
  useMantineColorScheme,
  type MantineColorScheme,
} from '@mantine/core';
import { useClipboard } from '@mantine/hooks';
import {
  IconCalendarEvent,
  IconCheck,
  IconDeviceDesktop,
  IconDotsVertical,
  IconHelp,
  IconInfoCircle,
  IconMoon,
  IconSearch,
  IconShare,
  IconSparkles,
  IconSun,
} from '@tabler/icons-react';
import { lazy, Suspense, type JSX } from 'react';
import { useAllFilterOptions } from '../../api/queries';
import { SEARCH_LINK, SEASONS_LINK } from '../../app/addresses';
import { ACCENT_IDS, ACCENTS, accentSwatch, PAGE_BACKGROUND } from '../../app/themes';
import { shareableUrl } from '../../search/share';
import { useMe } from '../../auth/session';
import { useUiStore } from '../../state/ui';
import { countUse } from '../../stats/count';
import { MenuItemLink } from '../MenuItemLink';

const CountSwitch = lazy(() => import('./CountSwitch').then((m) => ({ default: m.CountSwitch })));

const SCHEMES: readonly { value: MantineColorScheme; label: string; icon: JSX.Element }[] = [
  { value: 'light', label: 'Light', icon: <IconSun size={14} /> },
  { value: 'dark', label: 'Dark', icon: <IconMoon size={14} /> },
  { value: 'auto', label: 'System', icon: <IconDeviceDesktop size={14} /> },
];

/**
 * What the ⋮ menu's share item shares: the search ("Share this search"), another public page
 * ("Share this page"), or nothing (`false`: account, friends, sign-in and admin pages, whose links
 * help no one else and may carry a one-time token).
 */
export type ShareKind = 'search' | 'page' | false;

const SHARE_LABELS: Readonly<Record<Exclude<ShareKind, false>, string>> = {
  search: 'Share this search',
  page: 'Share this page',
};

/**
 * Offered while the site takes assistants. Its own component, drawn with the open menu: every page has this menu, and one
 * that needs no filter options (sign-in, account, trips) shouldn't fetch them for a closed one.
 */
function AssistantItem(): JSX.Element | null {
  const assistantUrl = useAllFilterOptions().data?.assistantUrl ?? null;
  if (assistantUrl === null) return null;
  return (
    <MenuItemLink to="/ai-assistant" leftSection={<IconSparkles size={16} />} closeMenuOnClick>
      Plan with an AI assistant
    </MenuItemLink>
  );
}

/** Header ⋮ menu: share the current search or page, and appearance (light/dark/system, accent colour). */
export function SettingsMenu({ share: shareKind = 'search' }: { readonly share?: ShareKind }): JSX.Element {
  const clipboard = useClipboard({ timeout: 2000 });
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  const computed = useComputedColorScheme('light');
  const accent = useUiStore((s) => s.accent);
  const setAccent = useUiStore((s) => s.setAccent);
  const shareWithLocation = useUiStore((s) => s.shareWithLocation);
  const userLocation = useUiStore((s) => s.userLocation);
  const staff = useMe().data?.user?.staff === true;
  const name = shareKind ? 'Share and settings' : 'Settings';

  const share = (): void => {
    countUse((names) => names.ACTIONS.share);
    const href = shareableUrl(window.location.href, { location: userLocation, includeLocation: shareWithLocation });
    if (typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches) {
      void navigator.share({ title: 'Georgia hunting seasons', url: href }).catch(() => undefined);
    } else {
      clipboard.copy(href);
    }
  };

  return (
    <Menu position="bottom-end" shadow="md" width={260} closeOnItemClick={false} withinPortal>
      {/* Tooltip outside Menu.Target, so the menu's aria-expanded/aria-controls land on the button. */}
      <Tooltip label={clipboard.copied ? 'Link copied' : name}>
        <Menu.Target>
          <ActionIcon variant="default" size="lg" aria-label={name}>
            {clipboard.copied ? <IconCheck size={18} /> : <IconDotsVertical size={18} />}
          </ActionIcon>
        </Menu.Target>
      </Tooltip>
      <Menu.Dropdown>
        {shareKind && (
          <>
            <Menu.Item
              leftSection={clipboard.copied ? <IconCheck size={16} /> : <IconShare size={16} />}
              onClick={share}
              closeMenuOnClick
            >
              {clipboard.copied ? 'Link copied' : SHARE_LABELS[shareKind]}
            </Menu.Item>
            <Menu.Divider />
          </>
        )}
        {shareKind !== 'search' && (
          <MenuItemLink {...SEARCH_LINK} leftSection={<IconSearch size={16} />} closeMenuOnClick>
            Hunt search
          </MenuItemLink>
        )}
        <MenuItemLink {...SEASONS_LINK} leftSection={<IconCalendarEvent size={16} />} closeMenuOnClick>
          Seasons
        </MenuItemLink>
        <AssistantItem />
        <MenuItemLink to="/help" leftSection={<IconHelp size={16} />} closeMenuOnClick>
          Help and FAQ
        </MenuItemLink>
        <MenuItemLink to="/about" leftSection={<IconInfoCircle size={16} />} closeMenuOnClick>
          About, privacy and terms
        </MenuItemLink>
        <Menu.Divider />
        <Menu.Label>Appearance</Menu.Label>
        <Stack gap="sm" px="xs" pb="xs">
          <SegmentedControl
            fullWidth
            size="xs"
            aria-label="Colour scheme"
            value={colorScheme}
            onChange={setColorScheme}
            data={SCHEMES.map((s) => ({
              value: s.value,
              label: (
                <Group gap={4} wrap="nowrap" justify="center">
                  {s.icon}
                  <span>{s.label}</span>
                </Group>
              ),
            }))}
          />
          <div>
            <Text size="xs" c="dimmed" mb={6}>
              Accent colour
            </Text>
            <Group gap="sm" role="group" aria-label="Accent colour">
              {ACCENT_IDS.map((id) => (
                <Tooltip key={id} label={ACCENTS[id].label}>
                  <UnstyledButton
                    aria-label={ACCENTS[id].label}
                    aria-pressed={accent === id}
                    onClick={() => {
                      setAccent(id);
                    }}
                    style={{ borderRadius: '50%' }}
                  >
                    <ColorSwatch color={accentSwatch(id, computed)} size={28}>
                      {accent === id && (
                        <IconCheck size={16} color={computed === 'dark' ? PAGE_BACKGROUND.dark : 'white'} stroke={3} />
                      )}
                    </ColorSwatch>
                  </UnstyledButton>
                </Tooltip>
              ))}
            </Group>
          </div>
        </Stack>
        {staff && (
          <Suspense fallback={null}>
            <CountSwitch />
          </Suspense>
        )}
      </Menu.Dropdown>
    </Menu>
  );
}
