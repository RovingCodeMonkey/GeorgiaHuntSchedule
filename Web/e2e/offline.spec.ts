import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

async function landId(request: APIRequestContext, name = 'Allatoona WMA'): Promise<number> {
  const res = await request.get('/api/hunts/filters?season=2026');
  const body = (await res.json()) as { publicLands: { id: number; name: string }[] };
  const land = body.publicLands.find((l) => l.name === name);
  if (!land) throw new Error(`${name} is not in the seeded data`);
  return land.id;
}

test.use({ serviceWorkers: 'allow' });

test('a return visit shows the map and its outlines from the saved copy, and asks only who is signed in', async ({
  page,
  context,
}) => {
  const url = '/hunt/georgia?view=map&when=any';
  const expectDrawn = async (tab: Page): Promise<void> => {
    const map = tab.locator('[data-rendered-points]');
    await expect(map).not.toHaveAttribute('data-rendered-points', '0', { timeout: 30_000 });
    await expect(map).not.toHaveAttribute('data-rendered-outlines', '0', { timeout: 30_000 });
  };
  await page.goto(url);
  await expectDrawn(page);
  // Saved a second after the last answer: the outlines in a record of their own, the rest in the other.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<boolean>((resolve) => {
            const open = indexedDB.open('keyval-store');
            open.onerror = () => {
              resolve(false);
            };
            open.onsuccess = () => {
              if (!open.result.objectStoreNames.contains('keyval')) {
                open.result.close();
                resolve(false);
                return;
              }
              const store = open.result.transaction('keyval', 'readonly').objectStore('keyval');
              const copy = store.get('ga-hunts-query-cache');
              const shapes = store.get('ga-hunts-outlines');
              shapes.onsuccess = () => {
                const text = JSON.stringify(copy.result ?? '');
                open.result.close();
                resolve(
                  shapes.result !== undefined && text.includes('"quick-filters"') && text.includes('"locations"'),
                );
              };
            };
          }),
      ),
    )
    .toBe(true);
  await page.close();

  const again = await context.newPage();
  const asked: string[] = [];
  again.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/api/')) asked.push(pathname);
  });
  await again.goto(url);
  await expectDrawn(again);
  expect(asked).toEqual(['/api/me']);
});

test('works offline after visiting Search and an Area booklet excerpt', async ({ page, context, request }) => {
  const id = await landId(request);

  // 1. Load public search and wait for Service Worker activation.
  await page.goto('/hunt/georgia?view=list&when=any');
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(async () => {
        if (!('serviceWorker' in navigator)) return false;
        await navigator.serviceWorker.ready;
        return Boolean(navigator.serviceWorker.controller);
      }),
    )
    .toBe(true);

  // 2. Also cache a default Deer search (Recommended sort, anonymous viewer) and an area booklet excerpt.
  await page.goto('/hunt/georgia?view=list&when=any&animal=%5B%22Deer%22%5D');
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
  await expect(
    page
      .getByRole('main')
      .getByText(/\bDeer\b/)
      .first(),
  ).toBeVisible();

  await page.goto(`/hunt/georgia/area/${String(id)}?season=2026`);
  await expect(page.getByRole('heading', { level: 1, name: 'Allatoona WMA' })).toBeVisible();
  await expect(page.getByText(/^\d+ seasons? in 2026–2027/)).toBeVisible();
  await page.getByRole('tab', { name: 'Notes' }).click();
  await expect(page.getByText('ALLATOONA WMA', { exact: true })).toBeVisible();

  // Wait for TanStack Query persister (1s default throttle) to flush to IndexedDB.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<boolean>((resolve) => {
            const req = indexedDB.open('keyval-store');
            req.onerror = () => {
              resolve(false);
            };
            req.onsuccess = () => {
              const db = req.result;
              if (!db.objectStoreNames.contains('keyval')) {
                resolve(false);
                return;
              }
              const tx = db.transaction('keyval', 'readonly');
              const getReq = tx.objectStore('keyval').get('ga-hunts-query-cache');
              getReq.onerror = () => {
                resolve(false);
              };
              getReq.onsuccess = () => {
                const raw = JSON.stringify(getReq.result ?? '');
                resolve(raw.includes('"public-land"') && raw.includes('"booklet"') && raw.includes('"-recommended"'));
              };
            };
          }),
      ),
    )
    .toBe(true);

  // 3. Go offline and reload: app shell, cached area + booklet excerpt, and offline banner render.
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('status').filter({ hasText: "You're offline." })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Allatoona WMA' })).toBeVisible();
  await expect(page.getByText('ALLATOONA WMA', { exact: true })).toBeVisible();

  // Cached public search and persisted anonymous Recommended Deer search both load offline.
  await page.goto('/hunt/georgia?view=list&when=any');
  await expect(page.getByRole('status').filter({ hasText: "You're offline." })).toBeVisible();
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();

  await page.goto('/hunt/georgia?view=list&when=any&animal=%5B%22Deer%22%5D');
  await expect(
    page
      .getByRole('main')
      .getByText(/\bDeer\b/)
      .first(),
  ).toBeVisible();
  await expect(page.getByText('Not saved offline')).toHaveCount(0);

  // An address from before /hunt/georgia: the server can't redirect it now, so the app does.
  await page.goto(`/area/${String(id)}?season=2026&tab=notes`);
  await expect(page).toHaveURL(new RegExp(`/hunt/georgia/area/${String(id)}-allatoona-wma\\?season=2026&tab=notes$`));
  await expect(page.getByText('ALLATOONA WMA', { exact: true })).toBeVisible();

  // Uncached views opened offline show a clear offline-unavailable message instead of a blank screen.
  await page.goto('/hunt/georgia?view=list&when=any&animal=%5B%22Rabbit%22%5D');
  await expect(page.getByText('Not saved offline')).toBeVisible();
  await expect(page.getByText("You're offline and this view wasn't saved yet.")).toBeVisible();

  // The sign-in page is kept offline too. The pages behind it aren't: the app opens and says why.
  await page.goto('/login');
  await expect(page.getByText('Not saved offline')).toBeVisible();
  for (const path of ['/account', '/friends', '/trips']) {
    await page.goto(path);
    await expect(page.getByText('Not saved offline'), path).toBeVisible();
  }

  await context.setOffline(false);
});
