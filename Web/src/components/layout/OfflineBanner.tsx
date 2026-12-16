import { Alert } from '@mantine/core';
import { useNetwork } from '@mantine/hooks';
import { IconWifiOff } from '@tabler/icons-react';
import type { JSX } from 'react';

/** Banner shown across pages whenever the browser goes offline. */
export function OfflineBanner(): JSX.Element | null {
  const { online } = useNetwork();
  if (online) return null;
  return (
    <Alert color="gray" icon={<IconWifiOff size={18} />} p="xs" radius={0} role="status" style={{ flexShrink: 0 }}>
      You&apos;re offline. Showing saved information; maps, personal marks, and sign-in need a connection.
    </Alert>
  );
}
