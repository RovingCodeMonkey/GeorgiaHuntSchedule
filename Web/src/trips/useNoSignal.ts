import { useNetwork } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { useMe } from '../auth/session';
import { usePhoneUser } from './useTrips';

/**
 * Whether the site can't be reached: the browser says it is offline, or the page opened from the phone's copy because no
 * answer came, whatever the browser says about a weak signal. `TripKeeper` asks on, so it ends by itself.
 */
export function useNoSignal(): boolean {
  const { online } = useNetwork();
  const phone = usePhoneUser();
  const me = useMe().data;
  return !online || (phone !== null && me === undefined);
}

/** For a tap on something that changes the plan: only check-ins can wait on the phone. */
export function sayNeedsSignal(): void {
  notifications.show({
    id: 'needs-signal',
    color: 'yellow',
    message: 'Changing the trip needs signal. You can still check in.',
  });
}
