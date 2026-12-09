import { expect, test, type Locator, type Page } from '@playwright/test';
import { ADMIN_E2E_URL } from './support/admin-env';
import { acceptInviteAndSignIn, invite } from './support/accounts';

/**
 * Hunt marks against the sign-in e2e server (its own fresh database, so these tests may write).
 * Any signed-in user marks hunts Interested, Going or Ignored; the account's "My marks" choice then
 * filters the list, the area page and the calendar, and survives a reload. Ignored hunts stay hidden
 * until Ignored is ticked.
 */
test.use({ baseURL: ADMIN_E2E_URL });

// Its own client address, so Better Auth's per-address sign-in limit isn't shared with admin.spec.ts.
test.beforeEach(async ({ context }, testInfo) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `10.0.1.${testInfo.project.name === 'phone' ? '1' : '2'}` });
});

const LAND = 'Allatoona WMA';

// API checks use a fresh connection: an idle kept-alive one can be closed by the server as it is reused.
const FRESH = { headers: { connection: 'close' } } as const;

interface Hunt {
  readonly id: number;
  readonly animal: string;
  readonly weapon_type: string;
  readonly start_date: string | null;
}

async function countText(page: Page, count: number): Promise<void> {
  await expect(page.getByText(new RegExp(`^${String(count)} hunts? in 2026–2027$`))).toBeVisible();
}

/**
 * Ticks or unticks one of the "My marks" boxes. Not `check()`: the box follows the cached account,
 * which re-renders a tick after the click, and `check()` reads the state at once.
 */
async function toggle(box: Locator, checked: boolean): Promise<void> {
  await box.click();
  await expect(box).toBeChecked({ checked });
}

/** Opens one hunt's mark menu (the first matching button) and picks a choice. */
async function mark(
  page: Page,
  button: RegExp,
  choice: 'Interested' | 'Going' | 'Ignore' | 'Not marked',
): Promise<void> {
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

  const filters = (await (await page.request.get('/api/hunts/filters?season=2026', FRESH)).json()) as {
    publicLands: { id: number; name: string }[];
  };
  const landId = filters.publicLands.find((l) => l.name === LAND)?.id;
  if (landId === undefined) throw new Error(`${LAND} is not in the seeded data`);
  const all = (
    (await (
      await page.request.post('/api/hunts/search', {
        // As the page searches: specialty hunts (quota, youth…) left out.
        data: { season: ['2026'], public_land: [String(landId)], hide_specialty: true, limit: 1000 },
        ...FRESH,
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

  // The badges show before the saves finish: wait for the server to have both.
  let marks: { hunt_id: number; status: string }[] = [];
  await expect
    .poll(async () => {
      ({ marks } = (await (await page.request.get('/api/me/marks', FRESH)).json()) as { marks: typeof marks });
      return marks.map((m) => m.status).sort();
    })
    .toEqual(['going', 'interested']);
  const goingId = marks.find((m) => m.status === 'going')?.hunt_id;
  const going = all.find((h) => h.id === goingId);
  if (!going) throw new Error('the Going hunt is not at this land');

  // Show only Going hunts, from the account menu: untick Not marked and Interested.
  await page.getByRole('button', { name: 'Account menu' }).click();
  // The menu's own boxes: on desktop the filter sidebar has a second "My marks" group.
  const myMarks = page.getByRole('menu', { name: 'Account menu' }).getByRole('group', { name: 'My marks' });
  await toggle(myMarks.getByRole('checkbox', { name: 'Not marked' }), false);
  await toggle(myMarks.getByRole('checkbox', { name: 'Interested' }), false);
  // The last ticked box can't be unticked.
  await expect(myMarks.getByRole('checkbox', { name: 'Going' })).toBeDisabled();
  await page.screenshot({ path: `test-results/marks-${project}.png` });
  await page.keyboard.press('Escape');
  await countText(page, 1);
  await expect(page.getByRole('button', { name: 'Account menu (my marks: only going)' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Active filters' }).getByText('Only going')).toBeVisible();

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

test('a cluster card marks every hunt in it, and reads Mixed once one differs', async ({ page }, testInfo) => {
  const project = testInfo.project.name;
  const email = `cluster-marks-${project}@example.org`;
  await acceptInviteAndSignIn(page, invite(email, 'user'), email);
  await expect(page).toHaveURL(/\/account/);

  const list = (...values: string[]): string => encodeURIComponent(JSON.stringify(values));
  await page.goto(`/?view=list&when=any&location_name=${list('Alapaha River WMA')}&animal_group=${list('small-game')}`);
  await expect(page.getByText('4 results · 8 hunts in 2026–2027')).toBeVisible();
  const cluster = /Alapaha River WMA, Small game: Squirrel, Raccoon, Opossum/;
  await mark(page, new RegExp(`^Mark all of ${cluster.source}`), 'Going');
  await expect(page.getByRole('button', { name: new RegExp(`^Going: ${cluster.source}`) })).toBeVisible();
  await expect
    .poll(async () => {
      const { marks } = (await (await page.request.get('/api/me/marks', FRESH)).json()) as {
        marks: { status: string }[];
      };
      return marks.filter((m) => m.status === 'going').length;
    })
    .toBe(3);

  // One species set apart from the others: the cluster reads Mixed.
  if ((page.viewportSize()?.width ?? 1440) < 1200) {
    await page.getByRole('button', { name: 'Details' }).first().click();
  } else {
    await page.getByRole('button', { name: /^Small game: Squirrel, Raccoon, Opossum$/ }).click();
  }
  await mark(page, /^Going: Alapaha River WMA, Opossum · Small Game Weapons/, 'Interested');
  await expect(page.getByRole('button', { name: new RegExp(`^Marked differently: ${cluster.source}`) })).toHaveText(
    'Mixed',
  );
});

test('an ignored hunt leaves every search until Ignored is ticked in My marks', async ({ page }, testInfo) => {
  const project = testInfo.project.name;
  const email = `ignore-${project}@example.org`;
  await acceptInviteAndSignIn(page, invite(email, 'user'), email);
  await expect(page).toHaveURL(/\/account/);

  const filters = (await (await page.request.get('/api/hunts/filters?season=2026', FRESH)).json()) as {
    publicLands: { id: number; name: string }[];
  };
  const landId = filters.publicLands.find((l) => l.name === LAND)?.id;
  if (landId === undefined) throw new Error(`${LAND} is not in the seeded data`);
  const total = (
    (await (
      await page.request.post('/api/hunts/search', {
        data: { season: ['2026'], public_land: [String(landId)], hide_specialty: true, limit: 1 },
        ...FRESH,
      })
    ).json()) as { total: number }
  ).total;

  await page.goto(`/?view=list&when=any&public_land=%5B${String(landId)}%5D`);
  await countText(page, total);
  await mark(page, /^Mark /, 'Ignore');
  await countText(page, total - 1);
  await expect(page.getByText(/^Hunt ignored/)).toBeVisible();

  // Tick Ignored in My marks: the hunt is back, marked Ignored.
  await page.getByRole('button', { name: 'Account menu' }).click();
  await toggle(
    page
      .getByRole('menu', { name: 'Account menu' })
      .getByRole('group', { name: 'My marks' })
      .getByRole('checkbox', { name: 'Ignored' }),
    true,
  );
  await page.keyboard.press('Escape');
  await countText(page, total);
  await expect(page.getByRole('group', { name: 'Active filters' }).getByText('Including ignored')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Ignored: / })).toHaveCount(1);

  // Un-ignore it, then go back to the default: it stays.
  await mark(page, /^Ignored: /, 'Not marked');
  await expect(page.getByRole('button', { name: /^Ignored: / })).toHaveCount(0);
  await page.getByRole('button', { name: 'Show all hunts' }).first().click();
  await countText(page, total);
});
