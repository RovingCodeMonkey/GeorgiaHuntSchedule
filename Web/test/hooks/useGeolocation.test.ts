import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGeolocation } from '../../src/hooks/useGeolocation';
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
});
