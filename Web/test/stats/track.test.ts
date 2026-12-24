import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useUiStore } from '../../src/state/ui';
import { countPage, countUse, noteArrival, resetCounts, setCounter } from '../../src/stats/track';

const COUNTER = 'https://stats.example.org';
const SITE = 'https://hunts.example.org';

let sent: URL[] = [];
const beacon = vi.fn((url: string) => {
  sent.push(new URL(url));
  return true;
});
const setNavigator = (key: string, value: unknown): void => {
  Object.defineProperty(navigator, key, { value, configurable: true });
};

/** What was sent, as path or name, once the browser is idle. */
const names = (): (string | null)[] => {
  vi.runAllTimers();
  return sent.map((u) => u.searchParams.get('p'));
};

beforeEach(() => {
  vi.useFakeTimers();
  resetCounts();
  sent = [];
  beacon.mockClear();
  setNavigator('sendBeacon', beacon);
});
afterEach(() => {
  vi.useRealTimers();
  resetCounts();
  useUiStore.setState({ notCounted: false });
  for (const key of ['sendBeacon', 'globalPrivacyControl', 'onLine']) Reflect.deleteProperty(navigator, key);
});

describe('visit counts', () => {
  it('waits for the counter’s address and an idle browser, then sends each once a visit', () => {
    countPage('/hunt/georgia');
    countUse('Animal: Deer');
    countUse('Animal: Deer');
    expect(names()).toEqual([]);
    setCounter(COUNTER);
    expect(beacon).not.toHaveBeenCalled();
    expect(names()).toEqual(['/hunt/georgia', 'Animal: Deer']);
    expect(sent.map((u) => u.origin + u.pathname)).toEqual([`${COUNTER}/count`, `${COUNTER}/count`]);
    expect(sent.map((u) => u.searchParams.get('e'))).toEqual([null, 'true']);
    countPage('/hunt/georgia');
    countUse('Share');
    expect(names()).toEqual(['/hunt/georgia', 'Animal: Deer', 'Share']);
  });

  it('sends nothing on a site without a counter', () => {
    countPage('/hunt/georgia');
    setCounter(null);
    countUse('Share');
    expect(names()).toEqual([]);
  });

  it('sends nothing with Global Privacy Control, on a device left out, or offline', () => {
    setCounter(COUNTER);
    setNavigator('globalPrivacyControl', true);
    countPage('/hunt/georgia');
    setNavigator('globalPrivacyControl', false);
    useUiStore.setState({ notCounted: true });
    countPage('/hunt/georgia');
    useUiStore.setState({ notCounted: false });
    setNavigator('onLine', false);
    countPage('/hunt/georgia');
    setNavigator('onLine', true);
    expect(names()).toEqual([]);
    countPage('/hunt/georgia');
    // Turned on while the count waited.
    useUiStore.setState({ notCounted: true });
    expect(names()).toEqual([]);
  });

  it('keeps what waits through a moment without signal', () => {
    setCounter(COUNTER);
    countPage('/hunt/georgia');
    setNavigator('onLine', false);
    expect(names()).toEqual([]);
    setNavigator('onLine', true);
    window.dispatchEvent(new Event('online'));
    expect(names()).toEqual(['/hunt/georgia']);
  });

  it('sends what waits when the page is left', () => {
    setCounter(COUNTER);
    countUse('Directions');
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Reflect.deleteProperty(document, 'visibilityState');
    expect(sent.map((u) => u.searchParams.get('p'))).toEqual(['Directions']);
  });
});

describe('where a visit came from', () => {
  /** The parameters beside `p` of the first two pages. */
  const from = (address: string, referrer: string): Record<string, string>[] => {
    noteArrival(address, referrer);
    setCounter(COUNTER);
    countPage('/hunt/georgia');
    countPage('/hunt/georgia/harvest');
    vi.runAllTimers();
    return sent.map((u) => {
      const { p: _path, ...rest } = Object.fromEntries(u.searchParams);
      return rest;
    });
  };

  it('is the other site only, with the first page', () => {
    expect(from(`${SITE}/hunt/georgia`, 'https://forum.gon.com/threads/a-private-thread?user=7')).toEqual([
      { r: 'https://forum.gon.com' },
      {},
    ]);
  });

  it('names one of our own links, and never the rest of the address', () => {
    expect(from(`${SITE}/hunt/georgia?utm_source=facebook&near=34.1,-84.2&location_name=X`, '')).toEqual([
      { q: 'utm_source=facebook' },
      {},
    ]);
  });

  it.each([
    ['an unlisted source', `${SITE}/hunt/georgia?utm_source=Sam+Smith`, ''],
    ['our own page', `${SITE}/hunt/georgia`, `${SITE}/friends`],
    ['a sign-in', `${SITE}/hunt/georgia`, 'https://accounts.google.com/'],
    ['an app', `${SITE}/hunt/georgia`, 'android-app://com.example/'],
  ])('leaves out %s', (_what, address, referrer) => {
    expect(from(address, referrer)).toEqual([{}, {}]);
  });
});
