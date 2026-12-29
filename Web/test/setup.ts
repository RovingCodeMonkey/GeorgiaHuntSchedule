import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { resetCalendarOpen } from '../src/state/calendarOpen';
import { useUiStore } from '../src/state/ui';
import { dropUnsent } from '../src/trips/drafts';
import {
  dropCheckIns,
  dropPhotoUploads,
  dropTrips,
  pendingPhotoUploads,
  savedTrips,
  waitingCheckIns,
} from '../src/trips/phoneStore';

// Lazy routes (auth, account, admin) load their chunk on first render; with every test file
// running in parallel (and `npm run check` running the API's tests first) a file's first page can
// take longer than 4 s. Tests still time out at 15 s (vitest.config.ts).
configure({ asyncUtilTimeout: 10_000 });

afterEach(async () => {
  cleanup();
  localStorage.clear();
  // Remembered on the device: opened filter sections, and that someone was signed in, which holds back the first search.
  useUiStore.setState({
    filterSections: [],
    wasSignedIn: false,
    signedInAs: null,
    tripsOnPhone: false,
    pushFor: null,
  });
  // Bars opened in place are kept in memory for the browser's Back: each test starts with all closed.
  resetCalendarOpen();
  // What a phone keeps of trips. jsdom has no database, so it is in memory.
  await dropCheckIns((await waitingCheckIns()).map((i) => i.client_id));
  await dropTrips(await savedTrips());
  await dropPhotoUploads((await pendingPhotoUploads()).map((i) => i.key));
  dropUnsent();
});

// jsdom lacks these browser APIs that Mantine relies on.
// Tests run as a phone-sized screen: only "max-width" queries match.
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn((query: string) => ({
    matches: query.includes('max-width'),
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

// Constructed with `new` (e.g. by SegmentedControl), so it must be a class.
class ResizeObserverStub {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}
Object.defineProperty(window, 'ResizeObserver', { writable: true, value: ResizeObserverStub });
// Textarea autosize listens for web fonts loading.
Object.defineProperty(document, 'fonts', {
  configurable: true,
  value: { addEventListener: vi.fn(), removeEventListener: vi.fn() },
});
Element.prototype.scrollIntoView = vi.fn();
Object.defineProperty(window, 'scrollTo', { writable: true, value: vi.fn() });
// The router puts scrolled panels back where they were.
Element.prototype.scrollTo = vi.fn();
