/** A service worker for tests: jsdom has none. */
import { vi } from 'vitest';

export interface TestWorker {
  /** What pages told it. */
  readonly told: unknown[];
  /** Tells the page something, as `client.postMessage` does. */
  readonly tellPage: (data: unknown) => void;
  readonly remove: () => void;
}

export function addServiceWorker(): TestWorker {
  const told: unknown[] = [];
  const registration = { active: { postMessage: (message: unknown) => told.push(message) } };
  const container = Object.assign(new EventTarget(), {
    ready: Promise.resolve(registration),
    getRegistration: vi.fn(() => Promise.resolve(registration)),
  });
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: container });
  return {
    told,
    tellPage: (data) => {
      container.dispatchEvent(new MessageEvent('message', { data }));
    },
    remove: () => {
      Reflect.deleteProperty(navigator, 'serviceWorker');
    },
  };
}
