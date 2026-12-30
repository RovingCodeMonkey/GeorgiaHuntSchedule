import { expect, test, type Page } from '@playwright/test';
import { ADMIN_E2E_URL } from './support/admin-env';
import { acceptInviteAndSignIn, invite } from './support/accounts';

/** What signing out takes off a shared computer or phone. Trips have their own in `trips.spec.ts`. */
test.use({ baseURL: ADMIN_E2E_URL });

/** The place the browser reports (playwright.config.ts), as a search names it. */
const PLACE = /33\.7[45]|84\.3[89]/;

/** The page's settings, and the saved copy of public answers. */
const kept = (page: Page): Promise<string> =>
  page.evaluate(async () => {
    const copy = await new Promise<unknown>((resolve, reject) => {
      const opening = indexedDB.open('keyval-store');
      opening.onerror = () => {
        reject(new Error('The database didn’t open'));
      };
      opening.onsuccess = () => {
        const reading = opening.result.transaction('keyval').objectStore('keyval').get('ga-hunts-query-cache');
        reading.onsuccess = () => {
          opening.result.close();
          resolve(reading.result);
        };
      };
    });
    const { clientState } = (copy ?? { clientState: { queries: [] } }) as {
      clientState: { queries: { queryHash: string }[] };
    };
    return [localStorage.getItem('ga-hunts-ui'), ...clientState.queries.map((q) => q.queryHash)].join('\n');
  });

test('signing out clears the location, and the search doesn’t look it up again', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const project = testInfo.project.name;
  const phone = project === 'phone';
  const context = page.context();
  // An address of its own, as the sign-in limit counts the specs before it.
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `10.0.17.${phone ? '1' : '2'}` });
  await context.grantPermissions(['geolocation']);

  const search = '/hunt/georgia?view=list&when=any&animal=%5B%22Bear%22%5D';
  const openDistance = async (tab: Page = page): Promise<void> => {
    await tab.goto(search);
    await expect(tab.getByText(/hunts? in 2026–2027$/)).toBeVisible();
    if (phone) await tab.getByRole('button', { name: 'Filters' }).click();
    // The browser remembers an open section, signed out too: a second tap would close it.
    const section = tab.getByRole('button', { name: /^Distance from me, / });
    await expect(section).toBeVisible();
    if ((await section.getAttribute('aria-expanded')) !== 'true') await section.click();
    await expect(section).toHaveAttribute('aria-expanded', 'true');
  };

  // Set before signing in, so the saved copy has a search made from it.
  await openDistance();
  await page.getByRole('button', { name: 'Use my location' }).click();
  await expect(page.getByText('Using your device location')).toBeVisible();
  await expect.poll(async () => (await kept(page)).match(new RegExp(PLACE, 'g'))?.length ?? 0).toBeGreaterThan(2);

  // Another tab, which never hears that anyone signs in.
  const other = await context.newPage();
  await openDistance(other);
  await expect(other.getByText('Using your device location')).toBeVisible();
  await page.bringToFront();

  const email = `sam-out-${project}-${String(Date.now())}@example.org`;
  await acceptInviteAndSignIn(page, invite(email, 'user'), email);
  await expect(page).toHaveURL(/\/account/);
  await openDistance();
  await expect(page.getByText('Using your device location')).toBeVisible();
  if (phone) await page.keyboard.press('Escape');

  await page.getByRole('button', { name: /^Account menu/ }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
  await expect.poll(() => kept(page)).not.toMatch(PLACE);

  // The other tab has let go of it too: a setting changed there saves all of them again.
  await other.bringToFront();
  await expect(other.getByText('Set your location to see distances and pick how far to look.')).toBeVisible();
  await other.getByRole('button', { name: /^Weapon, / }).click();
  await expect.poll(() => kept(other)).toMatch(/"filterSections":\[[^\]]*"weapon"/);
  expect(await kept(other)).not.toMatch(PLACE);
  await other.close();

  await openDistance();
  await expect(page.getByText('Set your location to see distances and pick how far to look.')).toBeVisible();
  // The browser would still give it without asking.
  await page.waitForTimeout(1500);
  await expect(page.getByText('Using your device location')).toBeHidden();
  expect(await kept(page)).not.toMatch(PLACE);
});
