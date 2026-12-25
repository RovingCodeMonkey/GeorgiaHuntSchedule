import { expect, test, type Locator, type Page } from '@playwright/test';
import dayjs from 'dayjs';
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
  readonly end_date: string | null;
}

/** "30 hunts in 2026–2027" over the desktop table, "1 area · 30 hunts in 2026–2027" over the phone's area cards. */
async function countText(page: Page, count: number): Promise<void> {
  await expect(page.getByText(new RegExp(`^(1 area · )?${String(count)} hunts? in 2026–2027$`))).toBeVisible();
}

/** Phones show the land as one card: its hunts, with their marks, open in it. The desktop table has a row for each. */
async function openHunts(page: Page): Promise<void> {
  if (test.info().project.name !== 'phone') return;
  await page.getByRole('button', { name: new RegExp(`^\\d+ hunts? at ${LAND}$`) }).click();
  await expect(page.getByRole('region', { name: `Hunts at ${LAND}` }).getByRole('listitem')).not.toHaveCount(0);
}

/**
 * Ticks or unticks one of the "My marks" boxes. Not `check()`: the box follows the cached account,
 * which re-renders a tick after the click, and `check()` reads the state at once.
 */
async function toggle(box: Locator, checked: boolean): Promise<void> {
  await box.click();
  await expect(box).toBeChecked({ checked });
}

/** Opens one hunt's plan sheet (the first matching button), picks a mark and saves. */
async function mark(
  page: Page,
  button: RegExp,
  choice: 'Interested' | 'Going' | 'Ignore' | 'Not marked',
): Promise<void> {
  await page.getByRole('button', { name: button }).first().click();
  const sheet = page.getByRole('dialog', { name: /^Plan: / });
  await sheet.getByText(choice, { exact: true }).click();
  await sheet.getByRole('button', { name: /^Save/ }).click();
  await expect(sheet).toBeHidden();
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

  await page.goto(`/hunt/georgia?view=list&when=any&public_land=%5B${String(landId)}%5D`);
  await countText(page, all.length);
  await openHunts(page);
  // Sorted soonest first: the first "Plan" button is the first hunt's; then the first star left
  // unpressed is the second hunt's (a Going hunt has no star).
  await mark(page, /^Plan /, 'Going');
  await expect(page.getByRole('button', { name: /^Going: / })).toHaveCount(1);
  await page
    .getByRole('button', { name: /^Interested: /, pressed: false })
    .first()
    .click();
  await expect(page.getByRole('button', { name: /^Interested: /, pressed: true })).toHaveCount(1);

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
  await page.goto(`/hunt/georgia/area/${String(landId)}?season=2026`);
  await expect(page.getByText('Only your going hunts are shown.')).toBeVisible();
  await expect(page.getByText(/^1 season in 2026–2027/)).toBeVisible();

  // So does the calendar, in the week the Going hunt opens.
  if (going.start_date) {
    await page.goto(`/hunt/georgia?view=calendar&events=open&on=${going.start_date}`);
    // A bar's name starts with what it shows (the Going pill, then weapon · where), then the animal and its days.
    const name = new RegExp(`^✓ Going ${going.weapon_type} · .*; ${going.animal}, opens`);
    await expect(page.getByRole('button', { name }).first()).toBeVisible();
  }

  // The choice is saved on the account: a reload keeps it.
  await page.goto(`/hunt/georgia?view=list&when=any&public_land=%5B${String(landId)}%5D`);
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
  await page.goto(
    `/hunt/georgia?view=list&when=any&location_name=${list('Alapaha River WMA')}&animal_group=${list('small-game')}`,
  );
  await expect(page.getByText('4 results · 8 hunts in 2026–2027')).toBeVisible();
  const cluster = /Alapaha River WMA, Small game: Squirrel, Raccoon, Opossum/;
  await mark(page, new RegExp(`^Plan all of ${cluster.source}`), 'Going');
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

  await page.goto(`/hunt/georgia?view=list&when=any&public_land=%5B${String(landId)}%5D`);
  await countText(page, total);
  await openHunts(page);
  await mark(page, /^Plan /, 'Ignore');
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

test('a user marks Going days in several batches: the first days, then every weekend', async ({ page }, testInfo) => {
  const project = testInfo.project.name;
  const email = `batches-${project}@example.org`;
  await acceptInviteAndSignIn(page, invite(email, 'user'), email);
  await expect(page).toHaveURL(/\/account/);

  const filters = (await (await page.request.get('/api/hunts/filters?season=2026')).json()) as {
    publicLands: { id: number; name: string }[];
  };
  const landId = filters.publicLands.find((l) => l.name === LAND)?.id;
  if (landId === undefined) throw new Error(`${LAND} is not in the seeded data`);
  const { hunts } = (await (
    await page.request.post('/api/hunts/search', {
      data: { season: ['2026'], public_land: [String(landId)], hide_specialty: true, limit: 1000 },
    })
  ).json()) as { hunts: Hunt[] };
  // A hunt of three weeks or more: the first five days and its weekends make several batches.
  const long = hunts.find(
    (h) => h.start_date !== null && h.end_date !== null && dayjs(h.end_date).diff(h.start_date, 'day') >= 21,
  );
  if (!long?.start_date || !long.end_date) throw new Error(`no long hunt at ${LAND}`);
  await page.request.put(`/api/me/marks/${String(long.id)}`, { data: { status: 'going' } });

  await page.goto(`/hunt/georgia?view=list&when=any&public_land=%5B${String(landId)}%5D`);
  await openHunts(page);
  await page.getByRole('button', { name: /^Going: / }).click();
  const dialog = page.getByRole('dialog', { name: /^Plan: / });
  await dialog.getByRole('button', { name: 'First 5 days' }).click();
  await dialog.getByRole('button', { name: 'All weekends' }).click();

  // What the picks should be: the first five days plus every Saturday and Sunday of the hunt.
  const expected = new Set<string>();
  for (let d = dayjs(long.start_date); !d.isAfter(long.end_date); d = d.add(1, 'day')) {
    if (d.diff(long.start_date, 'day') < 5 || d.day() === 0 || d.day() === 6) expected.add(d.format('YYYY-MM-DD'));
  }
  await expect(dialog.getByText(new RegExp(`^Picked: ${String(expected.size)} days · `))).toBeVisible();
  if (project === 'phone') await page.screenshot({ path: 'test-results/mark-days-phone.png' });
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    page.getByRole('button', { name: new RegExp(`^Going · ${String(expected.size)} days: `) }),
  ).toBeVisible();

  const { marks } = (await (await page.request.get('/api/me/marks')).json()) as {
    marks: { hunt_id: number; days: { from: string; to: string }[] | null }[];
  };
  const stored = marks.find((m) => m.hunt_id === long.id)?.days ?? [];
  expect(stored.length).toBeGreaterThan(1);
  const covered = stored.flatMap((r) => {
    const days: string[] = [];
    for (let d = dayjs(r.from); !d.isAfter(r.to); d = d.add(1, 'day')) days.push(d.format('YYYY-MM-DD'));
    return days;
  });
  expect(covered).toEqual([...expected].sort());
});

test('My hunts shows a Going hunt in two batches by month, its name leads to its area, its bar changes its days', async ({
  page,
}, testInfo) => {
  const project = testInfo.project.name;
  const email = `my-hunts-${project}@example.org`;
  await acceptInviteAndSignIn(page, invite(email, 'user'), email);
  await expect(page).toHaveURL(/\/account/);

  const filters = (await (await page.request.get('/api/hunts/filters?season=2026')).json()) as {
    publicLands: { id: number; name: string }[];
  };
  const landId = filters.publicLands.find((l) => l.name === LAND)?.id;
  if (landId === undefined) throw new Error(`${LAND} is not in the seeded data`);
  const { hunts } = (await (
    await page.request.post('/api/hunts/search', {
      data: { season: ['2026'], public_land: [String(landId)], hide_specialty: true, limit: 1000 },
    })
  ).json()) as { hunts: Hunt[] };
  const long = hunts.find(
    (h) => h.start_date !== null && h.end_date !== null && dayjs(h.end_date).diff(h.start_date, 'day') >= 21,
  );
  if (!long?.start_date) throw new Error(`no long hunt at ${LAND}`);
  // Two batches: the first three days, and two days a fortnight later.
  const start = dayjs(long.start_date);
  const first = { from: start, to: start.add(2, 'day') };
  const second = { from: start.add(14, 'day'), to: start.add(15, 'day') };
  const iso = (d: dayjs.Dayjs): string => d.format('YYYY-MM-DD');
  const put = await page.request.put(`/api/me/marks/${String(long.id)}`, {
    data: { status: 'going', days: [first, second].map((b) => ({ from: iso(b.from), to: iso(b.to) })) },
  });
  expect(put.ok()).toBe(true);

  const title =
    long.weapon_type.toLowerCase() === 'not specified' ? long.animal : `${long.animal} · ${long.weapon_type}`;
  // "your days Sep 12–14" or "your days Sep 30 – Oct 1", as the label words a range.
  const said = (b: typeof first): string =>
    b.from.month() === b.to.month()
      ? `${b.from.format('MMM D')}–${b.to.format('D')}`
      : `${b.from.format('MMM D')} – ${b.to.format('MMM D')}`;
  const bar = (b: typeof first) =>
    page.getByRole('button', {
      name: new RegExp(`^Change days: ${title} at ${LAND}, Going, .*your days ${said(b)}$`),
    });

  // My hunts opens on the month.
  await page.goto(`/hunt/georgia?view=calendar&cal=mine&on=${iso(start)}`);
  const month = page.getByRole('heading', { name: start.format('MMMM YYYY') });
  await expect(month).toBeVisible();
  await expect(bar(first).first()).toBeVisible();
  // The days between the batches aren't drawn: the second batch is its own bar, in its own week.
  if (second.from.month() === start.month()) await expect(bar(second).first()).toBeVisible();
  await expect(page.getByText('Nothing planned').first()).toBeVisible();
  if (project === 'phone') {
    await page.screenshot({ path: 'test-results/calendar-mine-month-phone.png', fullPage: true });
  }

  // The hunt's name opens the area page on its hunt year; its Back comes back to My hunts.
  await page.getByRole('link', { name: LAND, exact: true }).first().click();
  await expect(page).toHaveURL(new RegExp(`/hunt/georgia/area/${String(landId)}-[a-z-]+\\?season=2026`));
  await expect(page.getByRole('heading', { name: LAND, level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page).toHaveURL(/cal=mine/);
  await expect(month).toBeVisible();

  // The bar opens its small calendar; Escape closes it without saving.
  const plan = page.getByRole('dialog', { name: /^Change days: / });
  await bar(first).first().click();
  await expect(plan.getByRole('radio', { name: 'Going' })).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(plan).toHaveCount(0);
  await expect(bar(first).first()).toBeVisible();
  // Whole hunt, then Save: the two batches become one bar over the whole hunt, and focus is back on it.
  await bar(first).first().click();
  await plan.getByRole('button', { name: 'Whole hunt' }).click();
  if (project === 'phone') await page.screenshot({ path: 'test-results/calendar-mine-plan-phone.png' });
  await plan.getByRole('button', { name: 'Save' }).click();
  await expect(plan).toHaveCount(0);
  await expect(bar(first)).toHaveCount(0);
  const whole = page.getByRole('button', { name: new RegExp(`^Change days: ${title} at ${LAND}, Going, `) });
  await expect(whole.first()).toBeFocused();

  // Interested only: the Going hunt steps aside.
  await page.getByRole('radiogroup', { name: 'Show' }).getByText('Interested', { exact: true }).click();
  await expect(page.getByText('No Interested hunts in this hunt year')).toBeVisible();
});
