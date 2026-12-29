import type { Page } from '@playwright/test';

/**
 * Holds what the page only reads, until the function it returns is called. Any answer can tell a page that someone else is
 * signed in by now, and it empties itself: a test of a tap on a page left open holds them until the tap was answered.
 */
export async function holdReads(page: Page): Promise<() => void> {
  let open = (): void => undefined;
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  await page.route('**/api/**', async (route) => {
    if (route.request().method() === 'GET') await gate;
    await route.continue();
  });
  return () => {
    open();
  };
}
