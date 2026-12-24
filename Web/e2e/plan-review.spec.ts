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

  // Fetch a real dated non-quota 2026 Deer hunt so the hunt id and first_date match the seeded DB regardless of date.
  const searchRes = await page.request.post('/api/hunts/search', {
    data: {
      scope: 'public',
      season: ['2026'],
      animal: ['Deer'],
      hide_specialty: true,
      limit: 25,
    },
  });
  expect(searchRes.status()).toBe(200);
  const search = (await searchRes.json()) as {
    hunts: { id: number; start_date: string | null; end_date: string | null; specifications: string[] }[];
  };
  const hunt = search.hunts.find(
    (h) => h.start_date !== null && h.end_date !== null && !h.specifications.includes('Quota'),
  );
  if (!hunt?.start_date) throw new Error('expected at least one dated non-quota 2026 Deer hunt');

  const code = encodePlanLink({
    state: 'ga',
    season: 2026,
    items: [
      {
        huntId: hunt.id,
        startDate: hunt.start_date,
        days: [{ from: hunt.start_date, to: hunt.start_date }],
        mark: 'going',
      },
    ],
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
