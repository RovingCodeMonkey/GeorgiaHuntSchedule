import { useCallback, useEffect, useState } from 'react';
import { useUiStore } from '../state/ui';

export type GeoStatus = 'idle' | 'locating' | 'located' | 'denied' | 'unavailable' | 'timeout' | 'unsupported';

export const GEO_MESSAGES: Readonly<Record<GeoStatus, string | null>> = {
  idle: null,
  locating: 'Finding your location…',
  located: null,
  denied: 'Location permission was denied. Allow it in your browser settings, or set your location on the map.',
  unavailable: "Your location isn't available right now. Try again, or set it on the map.",
  timeout: 'Finding your location took too long. Try again, or set it on the map.',
  unsupported: 'This browser cannot share your location. Set it on the map instead.',
};

const hasGeolocation = (): boolean => typeof navigator !== 'undefined' && 'geolocation' in navigator;

/**
 * Device location via the browser. Browsers only allow it on HTTPS or localhost.
 * `locate()` is user-initiated (it may show a permission prompt). `onFailed` hears why it didn't work even when the
 * page that asked is gone by then, so its button can lead elsewhere; keep it the same function between renders.
 */
export function useGeolocation(onFailed?: (message: string) => void): { status: GeoStatus; locate: () => void } {
  const setUserLocation = useUiStore((s) => s.setUserLocation);
  const [status, setStatus] = useState<GeoStatus>(() => (hasGeolocation() ? 'idle' : 'unsupported'));

  const locate = useCallback(() => {
    const fail = (reason: 'denied' | 'timeout' | 'unavailable' | 'unsupported'): void => {
      setStatus(reason);
      onFailed?.(GEO_MESSAGES[reason] ?? '');
    };
    if (!hasGeolocation()) {
      fail('unsupported');
      return;
    }
    setStatus('locating');
    const { locationClears } = useUiStore.getState();
    navigator.geolocation.getCurrentPosition(
      (position) => {
        // Cleared while the device was looking, maybe by signing out: it would come back for the next person.
        if (useUiStore.getState().locationClears !== locationClears) {
          setStatus('idle');
          return;
        }
        setUserLocation({
          lat: position.coords.latitude,
          lon: position.coords.longitude,
          source: 'gps',
          accuracyMeters: Math.round(position.coords.accuracy),
        });
        setStatus('located');
      },
      (error) => {
        fail(
          error.code === error.PERMISSION_DENIED ? 'denied' : error.code === error.TIMEOUT ? 'timeout' : 'unavailable',
        );
      },
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 5 * 60_000 },
    );
  }, [setUserLocation, onFailed]);

  return { status, locate };
}

/**
 * On first load, refresh the saved GPS location silently, but only when the user already
 * granted permission earlier. It never triggers a permission prompt on its own. With none
 * saved it does nothing, so a location that was cleared, or went with a sign-in, stays away.
 */
export function useAutoLocate(locate: () => void): void {
  useEffect(() => {
    if (!hasGeolocation() || typeof navigator.permissions === 'undefined') return;
    let cancelled = false;
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((permission) => {
        if (cancelled || permission.state !== 'granted') return;
        if (useUiStore.getState().userLocation?.source === 'gps') locate();
      })
      .catch(() => {
        // Permissions API unsupported for geolocation: wait for the user to ask.
      });
    return () => {
      cancelled = true;
    };
  }, [locate]);
}
