import type { NotificationsResponse } from '@ga-hunts/api/rpc';
import { Badge, Button, Group, Stack, Switch, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type JSX } from 'react';
import { api, errorText, unwrap } from '../../api/client';
import { samePageUser } from '../../api/pageUser';
import { useMe } from '../../auth/session';
import { QueryErrorAlert } from '../../components/QueryErrorAlert';
import { thisDevice } from '../../notify/browserPush';
import { NOTIFICATIONS_KEY, usePush } from '../../notify/usePush';
import { describeAgent } from './account-data';
import { Section } from './shared';

const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

/** Notifications about trips: on this phone or computer, and which. Nothing on a site that sends none. */
export function NotificationsSection(): JSX.Element | null {
  const offered = useMe().data?.user?.push != null;
  return offered ? <Offered /> : null;
}

function Offered(): JSX.Element {
  const queryClient = useQueryClient();
  const push = usePush();
  const [testing, setTesting] = useState(false);
  const choices = useId();
  const settings = useQuery({ queryKey: NOTIFICATIONS_KEY, queryFn: () => unwrap(api.me.notifications.$get()) });
  const device = thisDevice();

  const test = async (): Promise<void> => {
    setTesting(true);
    try {
      await unwrap(api.me.notifications.test.$post());
      notifications.show({ message: 'Sent. It shows in a few seconds, unless this device is set to silence them.' });
    } catch (error) {
      notifications.show({ color: 'red', message: error instanceof Error ? error.message : 'It wasn’t sent.' });
    }
    setTesting(false);
  };

  const setCheckIns = async (on: boolean): Promise<void> => {
    const before = queryClient.getQueryData<NotificationsResponse>(NOTIFICATIONS_KEY);
    if (before) queryClient.setQueryData<NotificationsResponse>(NOTIFICATIONS_KEY, { ...before, check_ins: on });
    const stillTheirs = samePageUser();
    try {
      const saved = await unwrap(api.me.notifications.choices.$put({ json: { check_ins: on } }));
      if (stillTheirs()) queryClient.setQueryData<NotificationsResponse>(NOTIFICATIONS_KEY, saved);
    } catch (error) {
      if (stillTheirs()) queryClient.setQueryData(NOTIFICATIONS_KEY, before);
      notifications.show({ color: 'red', message: errorText(error, 'Could not save that choice. Try again.') });
    }
  };

  const since = settings.data?.on_since;
  return (
    <Section
      title="Notifications"
      description="About your trips and those you follow. They come to the phones and computers you turn on, even when this site is closed."
    >
      <Group justify="space-between" gap="sm">
        <div>
          <Text size="sm" fw={600}>
            {describeAgent(navigator.userAgent)}
          </Text>
          <Text size="sm">
            {push.state === 'on'
              ? `This ${device}${since ? ` · on since ${day.format(new Date(since))}` : ' · on'}`
              : push.state === 'blocked'
                ? 'Blocked. Allow notifications from this site in the browser’s settings, then reload this page.'
                : push.state === 'no'
                  ? 'This browser can’t show notifications.'
                  : `This ${device} · off`}
          </Text>
        </div>
        <Group gap="xs">
          {push.state === 'on' && (
            <>
              <Button variant="default" loading={testing} onClick={() => void test()}>
                Send a test
              </Button>
              <Button variant="default" loading={push.busy} onClick={push.turnOff}>
                Turn off
              </Button>
            </>
          )}
          {(push.state === 'off' || push.state === 'home-screen') && (
            <Button loading={push.busy} onClick={push.turnOn}>
              Turn on
            </Button>
          )}
        </Group>
      </Group>
      {settings.error ? (
        <QueryErrorAlert
          title="Could not load your choices"
          error={settings.error}
          onRetry={() => void settings.refetch()}
        />
      ) : (
        <Stack gap="sm" role="group" aria-labelledby={choices}>
          <Text id={choices} size="sm" fw={600}>
            Tell me about
          </Text>
          <Switch
            label="Check-ins"
            description="Someone gets to camp, heads out or is home safe. With notifications on, these come here and not by email."
            checked={settings.data?.check_ins ?? true}
            disabled={!settings.data}
            onChange={(event) => {
              void setCheckIns(event.currentTarget.checked);
            }}
          />
          {/* Not a greyed-out switch, which reads as something to unlock: nobody can turn this one off. */}
          <Group justify="space-between" align="flex-start" gap="sm" wrap="nowrap">
            <Stack gap={2} style={{ minWidth: 0 }}>
              <Text size="sm">Someone overdue</Text>
              <Text size="xs" c="dimmed">
                While you’re on a trip or following one, by email too.
              </Text>
            </Stack>
            <Badge variant="light" style={{ flexShrink: 0 }}>
              Always on
            </Badge>
          </Group>
        </Stack>
      )}
      <Text size="sm">To turn off another phone or computer, sign it out under “Where you’re signed in” below.</Text>
      {push.sheet}
    </Section>
  );
}
