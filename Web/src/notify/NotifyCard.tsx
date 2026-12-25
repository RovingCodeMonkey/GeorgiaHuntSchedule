import { Button, Group, Paper, Stack, Text, Title } from '@mantine/core';
import { IconBell } from '@tabler/icons-react';
import { useId, type JSX } from 'react';
import { useUiStore } from '../state/ui';
import { useTouch } from '../trips/useTouch';
import { thisDevice } from './browserPush';
import { usePush } from './usePush';

/**
 * "Hear about it on this phone": the one place the site asks, on a trip's own page. "Not now" holds for that trip; the
 * account page can always turn them on. Nothing where they are on, blocked or impossible.
 */
export function NotifyCard({
  tripId,
  children,
}: {
  readonly tripId: number;
  /** What this phone would tell. */
  readonly children: string;
}): JSX.Element | null {
  const push = usePush();
  const { touch } = useTouch();
  const title = useId();
  const notNow = useUiStore((s) => s.notifyNotNow.includes(tripId));
  const sayNotNow = useUiStore((s) => s.sayNotifyNotNow);
  if (notNow || (push.state !== 'off' && push.state !== 'home-screen')) return null;
  return (
    <Paper component="section" aria-labelledby={title} withBorder radius="md" p="md">
      <Stack gap="sm">
        <Group gap="xs" wrap="nowrap">
          <IconBell size={22} aria-hidden style={{ flexShrink: 0 }} />
          <Title id={title} order={2} size="h4">
            Hear about it on this {thisDevice()}
          </Title>
        </Group>
        <Text size="sm">{children}</Text>
        <Group gap="xs">
          <Button onClick={push.turnOn} loading={push.busy} style={touch}>
            Turn on
          </Button>
          <Button
            variant="default"
            style={touch}
            onClick={() => {
              sayNotNow(tripId);
            }}
          >
            Not now
          </Button>
        </Group>
      </Stack>
      {push.sheet}
    </Paper>
  );
}
