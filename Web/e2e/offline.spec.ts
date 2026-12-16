import { expect, test, type APIRequestContext } from '@playwright/test';

async function landId(request: APIRequestContext, name = 'Allatoona WMA'): Promise<number> {
  const res = await request.get('/api/hunts/filters?season=2026');
  const body = (await res.json()) as { publicLands: { id: number; name: string }[] };
  const land = body.publicLands.find((l) => l.name === name);
  if (!land) throw new Error(`${name} is not in the seeded data`);
  return land.id;
}

test.use({ serviceWorkers: 'allow' });

test('works offline after visiting Search and an Area booklet excerpt', async ({ page, context, request }) => {
  const id = await landId(request);

  // 1. Load public search and wait for Service Worker activation.
  await page.goto('/?view=list&when=any');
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

  // 2. Open an area page and its Notes (booklet excerpt) tab so both are cached.
  await page.goto(`/area/${String(id)}?season=2026`);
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
                resolve(raw.includes('"public-land"') && raw.includes('"booklet"'));
              };
            };
          }),
      ),
    )
    .toBe(true);

  // 3. Go offline and reload: app shell, cached area + booklet excerpt, and offline banner render.
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('status')).toHaveText(/You're offline\./);
  await expect(page.getByRole('heading', { level: 1, name: 'Allatoona WMA' })).toBeVisible();
  await expect(page.getByText('ALLATOONA WMA', { exact: true })).toBeVisible();

  // Cached public search also loads while offline.
  await page.goto('/?view=list&when=any');
  await expect(page.getByRole('status')).toHaveText(/You're offline\./);
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();

  await context.setOffline(false);
});
