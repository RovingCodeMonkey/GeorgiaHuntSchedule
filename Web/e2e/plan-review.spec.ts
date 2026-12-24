import { encodePlanLink } from '@ga-hunts/api/plan-link';
import { expect, test } from '@playwright/test';
import { ADMIN_E2E_URL } from './support/admin-env';
import { acceptInviteAndSignIn, invite } from './support/accounts';

test.use({ baseURL: ADMIN_E2E_URL });

test.beforeEach(async ({ context }, testInfo) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `10.0.4.${testInfo.project.name === 'phone' ? '1' : '2'}` });
});

test('opens a plan link signed out, signs in without auto-saving, saves, and undoes', async ({ page }, testInfo) => {
  const project = testInfo.project.name;
  const email = `plan-${project}-${String(Date.now())}@example.org`;

  // Build a real plan against the seeded e2e server so the hunt id and start_date match.
  const buildRes = await page.request.post('/api/plans/build', {
    data: {
      season: 2026,
      animals: ['Deer'],
      days: { ranges: [{ from: '2026-11-07', to: '2026-11-08' }] },
      today: '2026-07-15',
    },
  });
  expect(buildRes.status()).toBe(200);
  const plan = (await buildRes.json()) as {
    season: number;
    trips: { hunt_id: number; start_date: string | null; days: { from: string; to: string }[] }[];
  };
  const trip = plan.trips[0];
  if (!trip) throw new Error('expected at least one planned trip');

  const code = encodePlanLink({
    state: 'ga',
    season: plan.season,
    items: [{ huntId: trip.hunt_id, startDate: trip.start_date, days: trip.days, mark: 'going' }],
  });
  const planUrl = `/plan?p=${encodeURIComponent(code)}`;

  // 1. Open signed out and see the review screen with "Sign in to save 1 hunt".
  await page.goto(planUrl);
  await expect(page.getByRole('heading', { name: 'Review your hunt plan' })).toBeVisible();
  const signInBtn = page.getByRole('button', { name: 'Sign in to save 1 hunt', exact: true }).first();
  await expect(signInBtn).toBeVisible();

  // 2. Sign in through invite flow and return to the plan link (nothing saves automatically).
  await acceptInviteAndSignIn(page, invite(email, 'user'), email);
  await expect(page).toHaveURL(/\/account/);
  await page.goto(planUrl);
  await expect(page.getByRole('heading', { name: 'Review your hunt plan' })).toBeVisible();
  const saveBtn = page.getByRole('button', { name: 'Save 1 hunt', exact: true }).first();
  await expect(saveBtn).toBeVisible();

  // 3. Save, confirm status, then Undo.
  await saveBtn.click();
  await expect(page.getByText('Your plan is on your calendar')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('heading', { name: 'Review your hunt plan' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save 1 hunt', exact: true }).first()).toBeVisible();
});
