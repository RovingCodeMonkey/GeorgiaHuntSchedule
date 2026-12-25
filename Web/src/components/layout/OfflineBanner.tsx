import { Alert } from '@mantine/core';
import { useNetwork } from '@mantine/hooks';
import { IconWifiOff } from '@tabler/icons-react';
import type { JSX } from 'react';

/**
 * Banner shown across pages whenever the browser goes offline. `words`: what a page that knows better says instead, shown
 * also while the browser thinks it is online.
 */
export function OfflineBanner({ words = null }: { readonly words?: string | null }): JSX.Element | null {
  const { online } = useNetwork();
  if (online && words === null) return null;
  return (
    <Alert color="gray" icon={<IconWifiOff size={18} />} p="xs" radius={0} role="status" style={{ flexShrink: 0 }}>
      {words ?? "You're offline. Showing saved information; maps, personal marks, and sign-in need a connection."}
    </Alert>
  );
}
