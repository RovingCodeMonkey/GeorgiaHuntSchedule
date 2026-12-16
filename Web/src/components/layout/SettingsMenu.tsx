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
import { IconCheck, IconDeviceDesktop, IconDotsVertical, IconMoon, IconShare, IconSun } from '@tabler/icons-react';
import type { JSX } from 'react';
import { ACCENT_IDS, ACCENTS, accentSwatch, PAGE_BACKGROUND } from '../../app/themes';
import { shareableUrl } from '../../search/share';
import { useUiStore } from '../../state/ui';

const SCHEMES: readonly { value: MantineColorScheme; label: string; icon: JSX.Element }[] = [
  { value: 'light', label: 'Light', icon: <IconSun size={14} /> },
  { value: 'dark', label: 'Dark', icon: <IconMoon size={14} /> },
  { value: 'auto', label: 'System', icon: <IconDeviceDesktop size={14} /> },
];

/** Header ⋮ menu: share the current search, and appearance (light/dark/system, accent colour). */
export function SettingsMenu(): JSX.Element {
  const clipboard = useClipboard({ timeout: 2000 });
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  const computed = useComputedColorScheme('light');
  const accent = useUiStore((s) => s.accent);
  const setAccent = useUiStore((s) => s.setAccent);
  const shareWithLocation = useUiStore((s) => s.shareWithLocation);
  const userLocation = useUiStore((s) => s.userLocation);

  const share = (): void => {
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
      <Tooltip label={clipboard.copied ? 'Link copied' : 'Share and settings'}>
        <Menu.Target>
          <ActionIcon variant="default" size="lg" aria-label="Share and settings">
            {clipboard.copied ? <IconCheck size={18} /> : <IconDotsVertical size={18} />}
          </ActionIcon>
        </Menu.Target>
      </Tooltip>
      <Menu.Dropdown>
        <Menu.Item
          leftSection={clipboard.copied ? <IconCheck size={16} /> : <IconShare size={16} />}
          onClick={share}
          closeMenuOnClick
        >
          {clipboard.copied ? 'Link copied' : 'Share this search'}
        </Menu.Item>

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
      </Menu.Dropdown>
    </Menu>
  );
}
