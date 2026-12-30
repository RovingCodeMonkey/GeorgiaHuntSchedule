import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAutoLocate, useGeolocation } from '../../src/hooks/useGeolocation';
import { useUiStore } from '../../src/state/ui';

type Success = (position: GeolocationPosition) => void;
type Failure = (error: GeolocationPositionError) => void;

function mockGeolocation(behaviour: (ok: Success, fail: Failure) => void): void {
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition: vi.fn((ok: Success, fail: Failure) => {
        behaviour(ok, fail);
      }),
    },
  });
}

const error = (code: number): GeolocationPositionError => ({
  code,
  message: '',
  PERMISSION_DENIED: 1,
  POSITION_UNAVAILABLE: 2,
  TIMEOUT: 3,
});

describe('useGeolocation', () => {
  afterEach(() => {
    useUiStore.setState({ userLocation: null });
    Reflect.deleteProperty(navigator, 'geolocation');
  });

  it('stores the device location when permission is granted', () => {
    mockGeolocation((ok) => {
      ok({ coords: { latitude: 33.7, longitude: -84.4, accuracy: 35.4 } } as GeolocationPosition);
    });
    const { result } = renderHook(() => useGeolocation());
    act(() => {
      result.current.locate();
    });
    expect(result.current.status).toBe('located');
    expect(useUiStore.getState().userLocation).toEqual({ lat: 33.7, lon: -84.4, source: 'gps', accuracyMeters: 35 });
  });

  it('reports a denied permission without storing anything', () => {
    mockGeolocation((_ok, fail) => {
      fail(error(1));
    });
    const { result } = renderHook(() => useGeolocation());
    act(() => {
      result.current.locate();
    });
    expect(result.current.status).toBe('denied');
    expect(useUiStore.getState().userLocation).toBeNull();
  });

  it('reports timeouts separately', () => {
    mockGeolocation((_ok, fail) => {
      fail(error(3));
    });
    const { result } = renderHook(() => useGeolocation());
    act(() => {
      result.current.locate();
    });
    expect(result.current.status).toBe('timeout');
  });

  it('knows when the browser has no geolocation', () => {
    Reflect.deleteProperty(navigator, 'geolocation');
    const { result } = renderHook(() => useGeolocation());
    expect(result.current.status).toBe('unsupported');
  });

  it('keeps no position that comes after the location was cleared, by its user or by signing out', () => {
    for (const clear of ['clearUserLocation', 'forgetLocation'] as const) {
      let answer: Success = () => undefined;
      mockGeolocation((ok) => {
        answer = ok;
      });
      const { result } = renderHook(() => useGeolocation());
      act(() => {
        result.current.locate();
      });
      act(() => {
        useUiStore.getState()[clear]();
        answer({ coords: { latitude: 33.7, longitude: -84.4, accuracy: 35.4 } } as GeolocationPosition);
      });
      expect(useUiStore.getState().userLocation).toBeNull();
      expect(result.current.status).toBe('idle');
    }
  });
});

describe('useAutoLocate', () => {
  afterEach(() => {
    useUiStore.setState({ userLocation: null });
    Reflect.deleteProperty(navigator, 'geolocation');
    Reflect.deleteProperty(navigator, 'permissions');
  });

  /** Opens the page where the browser allows the location already. Returns how often it was asked for. */
  async function open(): Promise<number> {
    mockGeolocation(() => undefined);
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: { query: () => Promise.resolve({ state: 'granted' }) },
    });
    const locate = vi.fn();
    const { unmount } = renderHook(() => {
      useAutoLocate(locate);
    });
    await act(() => Promise.resolve());
    unmount();
    return locate.mock.calls.length;
  }

  it('refreshes a saved device location', async () => {
    useUiStore.setState({ userLocation: { lat: 33.7, lon: -84.4, source: 'gps' } });
    expect(await open()).toBe(1);
  });

  it('doesn’t bring one back that was cleared, nor replace a spot picked on the map', async () => {
    expect(await open()).toBe(0);
    useUiStore.setState({ userLocation: { lat: 33.7, lon: -84.4, source: 'map' } });
    expect(await open()).toBe(0);
  });
});
