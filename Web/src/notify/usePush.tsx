import { notifications } from '@mantine/notifications';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type JSX } from 'react';
import { samePageUser } from '../api/pageUser';
import { useMe } from '../auth/session';
import { useUiStore } from '../state/ui';
import { canNotify, thisDevice, turnOff, turnOn, type CanNotify } from './browserPush';
import { HomeScreenSheet } from './HomeScreenSheet';
import { setPushOn } from './pushOn';

export const NOTIFICATIONS_KEY = ['account', 'notifications'] as const;

export interface PushSwitch {
  /** `on` and `off`: this browser can. The rest are `CanNotify`'s; null while nobody is signed in or the site sends none. */
  readonly state: 'on' | 'off' | Exclude<CanNotify, 'yes'> | null;
  readonly busy: boolean;
  /** From a tap. On an iPhone's browser it shows how to put the site on the Home Screen. */
  readonly turnOn: () => void;
  readonly turnOff: () => void;
  /** The sheet for iPhones: put it on the page. */
  readonly sheet: JSX.Element | null;
}

/** Notifications on this phone or computer, for the signed-in user. */
export function usePush(): PushSwitch {
  const queryClient = useQueryClient();
  const user = useMe().data?.user;
  const [can, setCan] = useState(canNotify);
  const [busy, setBusy] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const push = user?.push ?? null;

  const change = async (run: () => Promise<boolean>, failure: string): Promise<void> => {
    if (!user) return;
    setBusy(true);
    const stillTheirs = samePageUser();
    try {
      const on = await run();
      setPushOn(queryClient, user.id, on);
      if (stillTheirs()) {
        // After the line above, or `PushKeeper` would start with "off" and turn them on a second time.
        if (on) useUiStore.getState().setPushFor(user.id);
        void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
      }
    } catch (error) {
      notifications.show({ color: 'red', title: failure, message: error instanceof Error ? error.message : '' });
    }
    setCan(canNotify());
    setBusy(false);
  };

  return {
    state: push === null ? null : can === 'yes' ? (push.on ? 'on' : 'off') : can,
    busy,
    turnOn: () => {
      if (can === 'home-screen') {
        setExplaining(true);
        return;
      }
      if (!user || !push) return;
      void change(async () => {
        const on = (await turnOn(user.id, push.key)) === 'on';
        if (on) {
          notifications.show({ color: 'green', message: `Notifications are on for this ${thisDevice()}.` });
        } else if (canNotify() === 'blocked') {
          notifications.show({
            color: 'yellow',
            title: 'This browser blocks them',
            message: 'You can allow notifications from this site in the browser’s settings.',
          });
        }
        return on;
      }, 'Couldn’t turn on notifications');
    },
    turnOff: () => {
      void change(async () => {
        await turnOff();
        return false;
      }, 'Couldn’t turn off notifications');
    },
    sheet: explaining ? (
      <HomeScreenSheet
        onClose={() => {
          setExplaining(false);
        }}
      />
    ) : null,
  };
}
