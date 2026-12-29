import { useEffect, useEffectEvent } from 'react';
import type { OpenedByNotice } from '../sw/notices';

/** Hears which address a tapped notification asked for, while its page is open already (`sw/notices.ts`). */
export function useOpenedByNotice(onOpen: (address: URL) => void): void {
  const hear = useEffectEvent((event: MessageEvent<Partial<OpenedByNotice> | null>) => {
    if (event.data?.type !== 'opened-by-notice' || event.data.path === undefined) return;
    onOpen(new URL(event.data.path, window.location.origin));
  });
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const { serviceWorker } = navigator;
    const listen = (event: MessageEvent<Partial<OpenedByNotice> | null>): void => {
      hear(event);
    };
    serviceWorker.addEventListener('message', listen);
    return () => {
      serviceWorker.removeEventListener('message', listen);
    };
  }, []);
}
