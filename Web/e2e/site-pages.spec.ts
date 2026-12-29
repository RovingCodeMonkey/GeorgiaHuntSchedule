import { expect, test, type Locator, type Page } from '@playwright/test';
import { PUBLIC_E2E_ENV, PUBLIC_E2E_SITE } from './support/public-env';

/** The About, Privacy and Terms pages, the line under dates, and "Report a problem". */

const CONTACT = PUBLIC_E2E_ENV.CONTACT_EMAIL ?? '';
const NOTE = 'Not a Georgia DNR site. Check the official regulations before you hunt.';

const heading = (page: Page, name: string): Locator => page.getByRole('heading', { level: 1, name, exact: true });

async function picture(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: `test-results/${name}-${test.info().project.name}.png` });
}

/** The email a "Report a problem" link starts, taken apart. */
async function emailOf(link: Locator): Promise<{ to: string; subject: string; body: string }> {
  const address = new URL((await link.getAttribute('href')) ?? '');
  return {
    to: address.pathname,
    subject: address.searchParams.get('subject') ?? '',
    body: address.searchParams.get('body') ?? '',
  };
}

test('the menu leads to About, and About to Privacy and Terms', async ({ page }) => {
  await page.goto('/hunt/georgia?view=list&when=any&animal=%5B%22Turkey%22%5D');
  await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
  await page.getByRole('banner').getByRole('button', { name: 'Share and settings' }).click();
  await page.getByRole('menuitem', { name: 'About, privacy and terms' }).click();
  await expect(heading(page, 'About this site')).toBeVisible();
  await expect(page.getByText('This is not a Georgia DNR site, and DNR has not checked it.')).toBeVisible();
  await expect(page.getByRole('link', { name: CONTACT }).first()).toHaveAttribute('href', `mailto:${CONTACT}`);
  await picture(page, 'about');

  await page.locator('#main-content').getByRole('link', { name: 'privacy page' }).click();
  await expect(heading(page, 'Privacy')).toBeVisible();
  await expect(page).toHaveTitle('Privacy · Georgia Hunting Seasons');
  await picture(page, 'privacy');

  await page.goBack();
  // In About's own words; the links at the foot of each page name the other two again.
  await page.locator('#main-content').getByRole('link', { name: 'terms', exact: true }).click();
  await expect(heading(page, 'Terms')).toBeVisible();
  await expect(page.getByText('If you think someone is in danger, call 911.')).toBeVisible();
  await picture(page, 'terms');
});

test('the line stands under the results, and a hunt’s details start an email about it', async ({ page }) => {
  await page.goto('/hunt/georgia?view=list&when=any&animal=%5B%22Turkey%22%5D');
  const note = page.getByText(NOTE);
  await note.scrollIntoViewIfNeeded();
  await expect(note).toBeVisible();
  await picture(page, 'official-note');

  if (test.info().project.name === 'phone') {
    await page.getByRole('button', { name: 'Details', exact: true }).first().click();
  } else {
    await page
      .getByRole('button', { name: /^Booklet text: / })
      .first()
      .click();
  }
  const report = page.getByRole('link', { name: 'Report a problem' }).first();
  await expect(report).toBeVisible();
  const email = await emailOf(report);
  expect(email.to).toBe(CONTACT);
  expect(email.subject).toMatch(/^Problem: .*Turkey.* at .+ \(2026–27\)$/);
  expect(email.body).toContain('Dates on the site: ');
  await report.scrollIntoViewIfNeeded();
  await picture(page, 'report-a-problem');
});

test('an area’s page ends with both', async ({ page, request }) => {
  const sitemap = await (await request.get('/sitemap.xml')).text();
  const path = /<loc>https:\/\/[^/]+(\/hunt\/georgia\/area\/\d+-allatoona-wma)<\/loc>/.exec(sitemap)?.[1] ?? '';
  await page.goto(path);
  await expect(page.getByText(NOTE)).toBeVisible();
  const email = await emailOf(page.getByRole('link', { name: 'Report a problem', exact: true }).last());
  expect(email.subject).toContain('Allatoona WMA');
  expect(email.body).toContain(path);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the pages can be read, and the sitemap lists them', async ({ page, request }) => {
    const sitemap = await (await request.get('/sitemap.xml')).text();
    for (const [path, name] of [
      ['/about', 'About this site'],
      ['/privacy', 'Privacy'],
      ['/terms', 'Terms'],
    ] as const) {
      expect(sitemap).toContain(`<loc>${PUBLIC_E2E_SITE}${path}</loc>`);
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
      await expect(page.getByRole('link', { name: CONTACT }).first()).toBeVisible();
    }
  });
});
