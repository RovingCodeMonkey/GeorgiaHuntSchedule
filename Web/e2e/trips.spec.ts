import { expect, test, type APIRequestContext } from '@playwright/test';
import dayjs from 'dayjs';
import { ADMIN_E2E_URL } from './support/admin-env';
import { acceptInviteAndSignIn, invite } from './support/accounts';

/**
 * Trips for one person, against the sign-in e2e server (its own database): two Going hunts become a trip on New
 * trip, then a camp for everyone and a stand for one go on its page. The hunts are found for days just ahead of
 * the real date (the calendar's marks drop nothing, but New trip offers only hunts not yet over).
 */
test.use({ baseURL: ADMIN_E2E_URL });

test.beforeEach(async ({ context }, testInfo) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `10.0.5.${testInfo.project.name === 'phone' ? '1' : '2'}` });
});

const FRESH = { headers: { connection: 'close' } } as const;

interface Hunt {
  readonly id: number;
  readonly public_land_id: number | null;
  readonly location_name: string;
}

/** A hunt at a public land open on `day`, other than at the lands in `not`. */
async function huntOn(request: APIRequestContext, day: string, not: readonly number[]): Promise<Hunt> {
  const res = await request.post('/api/hunts/search', {
    ...FRESH,
    data: { season: [2026], start_date: day, end_date: day, limit: 200, hide_specialty: true },
  });
  const { hunts } = (await res.json()) as { hunts: Hunt[] };
  const hunt = hunts.find((h) => h.public_land_id !== null && !not.includes(h.public_land_id));
  if (!hunt) throw new Error(`no hunt at a public land on ${day}`);
  return hunt;
}

test('makes a trip from two Going hunts, then pins a camp and a stand', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const project = testInfo.project.name;
  const email = `trips-${project}-${String(Date.now())}@example.org`;
  await acceptInviteAndSignIn(page, invite(email, 'user'), email);
  await expect(page).toHaveURL(/\/account/);

  // Two Going hunts, two days apart, so the day between them is open.
  const first = dayjs().add(3, 'day').format('YYYY-MM-DD');
  const last = dayjs().add(5, 'day').format('YYYY-MM-DD');
  const a = await huntOn(page.request, first, []);
  const b = await huntOn(page.request, last, [a.public_land_id ?? 0]);
  for (const [hunt, day] of [
    [a, first],
    [b, last],
  ] as const) {
    const going = await page.request.put(`/api/me/marks/${String(hunt.id)}`, {
      ...FRESH,
      data: { status: 'going', days: [{ from: day, to: day }] },
    });
    expect(going.ok(), String(going.status())).toBe(true);
  }

  // The account menu leads to Trips; with none yet, New trip.
  await page.goto('/trips');
  await expect(page.getByText('No trips yet')).toBeVisible();
  await page.getByRole('link', { name: 'New trip' }).click();
  await expect(page).toHaveURL(/\/trips\/new/);

  const hunts = page.getByRole('group', { name: 'Hunts you’re going on' });
  await hunts.getByRole('checkbox', { name: new RegExp(a.location_name) }).check();
  await hunts.getByRole('checkbox', { name: new RegExp(b.location_name) }).check();
  await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue(new RegExp(a.location_name));
  await page.screenshot({ path: `test-results/trip-new-${project}.png`, fullPage: true });
  await page.getByRole('button', { name: 'Create trip' }).click();
  await expect(page).toHaveURL(/\/trips\/\d+$/);

  // The plan: the first hunt's day (no place to stay), the open day, the second hunt's day.
  const firstStop = page.getByRole('region', { name: dayjs(first).format('ddd, MMM D') });
  await expect(firstStop.getByRole('link', { name: a.location_name })).toBeVisible();
  await expect(firstStop.getByText('No place to stay yet')).toBeVisible();
  const open = page.getByRole('region', { name: dayjs(first).add(1, 'day').format('ddd, MMM D') });
  await expect(open.getByText('Open day')).toBeVisible();
  await expect(page.getByRole('region', { name: dayjs(last).format('ddd, MMM D') })).toContainText(b.location_name);
  const map = page.locator('[data-map-idle]').first();
  await expect(map).toHaveAttribute('data-trip-areas', '2');

  // A camp for everyone, from the first stop's gap: its nights start picked.
  await firstStop.getByRole('button', { name: 'Pin where you’re staying' }).click();
  const placer = page.getByRole('dialog', { name: /map$/ });
  await expect(placer.getByRole('button', { name: 'Put it here' })).toBeEnabled();
  await page.screenshot({ path: `test-results/trip-pin-placer-${project}.png` });
  await placer.getByRole('button', { name: 'Put it here' }).click();
  let sheet = page.getByRole('dialog', { name: 'New pin' });
  await expect(sheet.getByRole('radio', { name: 'Tent' })).toBeChecked();
  await expect(sheet.getByRole('radio', { name: 'Everyone' })).toBeChecked();
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Camp, site 14');
  await page.screenshot({ path: `test-results/trip-pin-sheet-${project}.png` });
  await sheet.getByRole('button', { name: 'Save pin' }).click();
  await expect(sheet).toBeHidden();
  await expect(firstStop.getByText('Camp, site 14')).toBeVisible();
  await expect(firstStop.getByText('No place to stay yet')).toBeHidden();

  // A stand for one, on the last day only.
  await page.getByRole('button', { name: 'Add a pin' }).click();
  await placer.getByRole('button', { name: 'Put it here' }).click();
  sheet = page.getByRole('dialog', { name: 'New pin' });
  await expect(sheet.getByRole('radio', { name: 'Hunt' })).toBeChecked();
  await expect(sheet.getByRole('radio', { name: 'Just me' })).toBeChecked();
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Food plot stand');
  await sheet.getByRole('button', { name: new RegExp(`^${dayjs(last).format('ddd D')},`) }).click();
  await sheet.getByRole('button', { name: 'Save pin' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('region', { name: dayjs(last).format('ddd, MMM D') })).toContainText('Food plot stand');
  await expect(map).toHaveAttribute('data-trip-pins', '2');

  // Its card says what it is and who it's for; the plan survives a reload.
  await page.getByText('Food plot stand').first().click();
  const card = page.getByRole('dialog', { name: 'Food plot stand' });
  await expect(card.getByText('You can change it.')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(firstStop.getByText('Camp, site 14')).toBeVisible();
  await expect(map).toHaveAttribute('data-map-idle', 'true', { timeout: 30_000 });
  await page.screenshot({ path: `test-results/trip-page-${project}.png` });
});
