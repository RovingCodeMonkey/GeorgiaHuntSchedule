import { expect, test, type Page } from '@playwright/test';
import { ADMIN_E2E_URL } from './support/admin-env';
import { acceptInviteAndSignIn, invite } from './support/accounts';

/**
 * Hunt marks against the sign-in e2e server (its own fresh database, so these tests may write).
 * Any signed-in user marks hunts Interested or Going; the account's "Show hunts" choice then
 * filters the list, the area page and the calendar, and survives a reload.
 */
test.use({ baseURL: ADMIN_E2E_URL });

// Its own client address, so Better Auth's per-address sign-in limit isn't shared with admin.spec.ts.
test.beforeEach(async ({ context }, testInfo) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `10.0.1.${testInfo.project.name === 'phone' ? '1' : '2'}` });
});

const LAND = 'Allatoona WMA';

interface Hunt {
  readonly id: number;
  readonly animal: string;
  readonly weapon_type: string;
  readonly start_date: string | null;
}

async function countText(page: Page, count: number): Promise<void> {
  await expect(page.getByText(new RegExp(`^${String(count)} hunts? in 2026–2027$`))).toBeVisible();
}

/** Opens one hunt's mark menu (the first matching button) and picks a choice. */
async function mark(page: Page, button: RegExp, choice: 'Interested' | 'Going' | 'Not marked'): Promise<void> {
  await page.getByRole('button', { name: button }).first().click();
  await page.getByRole('menuitem', { name: choice }).click();
}

test('a user marks hunts, shows only Going ones everywhere, keeps the choice and goes back to all', async ({
  page,
}, testInfo) => {
  const project = testInfo.project.name;
  const email = `marks-${project}@example.org`;
  await acceptInviteAndSignIn(page, invite(email, 'user'), email);
  await expect(page).toHaveURL(/\/account/);

  const filters = (await (await page.request.get('/api/hunts/filters?season=2026')).json()) as {
    publicLands: { id: number; name: string }[];
  };
  const landId = filters.publicLands.find((l) => l.name === LAND)?.id;
  if (landId === undefined) throw new Error(`${LAND} is not in the seeded data`);
  const all = (
    (await (
      await page.request.post('/api/hunts/search', {
        data: { season: ['2026'], public_land: [String(landId)], limit: 1000 },
      })
    ).json()) as { hunts: Hunt[]; total: number }
  ).hunts;
  expect(all.length).toBeGreaterThan(1);

  await page.goto(`/?view=list&when=any&public_land=%5B${String(landId)}%5D`);
  await countText(page, all.length);
  // Sorted soonest first: the first two "Mark" buttons are the first two hunts.
  await mark(page, /^Mark /, 'Going');
  await expect(page.getByRole('button', { name: /^Going: / })).toHaveCount(1);
  await mark(page, /^Mark /, 'Interested');
  await expect(page.getByRole('button', { name: /^Interested: / })).toHaveCount(1);

  const { marks } = (await (await page.request.get('/api/me/marks')).json()) as {
    marks: { hunt_id: number; status: string }[];
  };
  expect(marks.map((m) => m.status).sort()).toEqual(['going', 'interested']);
  const goingId = marks.find((m) => m.status === 'going')?.hunt_id;
  const going = all.find((h) => h.id === goingId);
  if (!going) throw new Error('the Going hunt is not at this land');

  // Show only Going hunts, from the account menu.
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('radiogroup', { name: 'Show hunts' }).getByText('Going', { exact: true }).click();
  await page.screenshot({ path: `test-results/marks-${project}.png` });
  await page.keyboard.press('Escape');
  await countText(page, 1);
  await expect(page.getByRole('button', { name: 'Account menu (showing going hunts only)' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Active filters' }).getByText('Only going hunts')).toBeVisible();

  // The area page agrees, and says why.
  await page.goto(`/area/${String(landId)}?season=2026`);
  await expect(page.getByText('Only your going hunts are shown.')).toBeVisible();
  await expect(page.getByText(/^1 season in 2026–2027/)).toBeVisible();

  // So does the calendar, in the week the Going hunt opens.
  if (going.start_date) {
    await page.goto(`/?view=calendar&events=open&on=${going.start_date}`);
    const title = `${going.animal} · ${going.weapon_type}`;
    await expect(page.getByRole('link', { name: new RegExp(`^${title} at .*, opens`) }).first()).toBeVisible();
  }

  // The choice is saved on the account: a reload keeps it.
  await page.goto(`/?view=list&when=any&public_land=%5B${String(landId)}%5D`);
  await countText(page, 1);

  // Back to all hunts from the chip.
  await page.getByRole('button', { name: 'Show all hunts' }).first().click();
  await countText(page, all.length);
  await page.reload();
  await countText(page, all.length);
  await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible();
});
