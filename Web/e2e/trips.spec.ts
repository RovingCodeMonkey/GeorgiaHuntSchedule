import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import dayjs from 'dayjs';
import { ADMIN_E2E_URL } from './support/admin-env';
import { acceptInviteAndSignIn, invite, inviteAll } from './support/accounts';

/**
 * Trips, against the sign-in e2e server (its own database): two Going hunts become a trip on New
 * trip, then a camp for everyone and a stand for one go on its page; and a friend invited joins with one of its hunts
 * unticked, and stays longer. The hunts are found for days just ahead of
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

const userId = async (page: Page): Promise<string> => {
  const me = (await (await page.request.get('/api/me')).json()) as { user: { id: string } };
  return me.user.id;
};

/** The hunts someone is Going on. */
async function goingOn(page: Page): Promise<number[]> {
  const { marks } = (await (await page.request.get('/api/me/marks')).json()) as {
    marks: { hunt_id: number; status: string }[];
  };
  return marks
    .filter((m) => m.status === 'going')
    .map((m) => m.hunt_id)
    .sort((x, y) => x - y);
}

test('invites a friend, who joins without one hunt and stays longer', async ({ page, browser }, testInfo) => {
  test.setTimeout(240_000);
  const project = testInfo.project.name;
  const stamp = `${project}-${String(Date.now())}`;
  const [samEmail, kaylaEmail] = [`sam-${stamp}@example.org`, `kayla-${stamp}@example.org`] as const;
  const [samLink, kaylaLink] = inviteAll([samEmail, kaylaEmail], 'user');
  if (!samLink || !kaylaLink) throw new Error('no invitations');
  const kaylaContext = await browser.newContext({
    ...testInfo.project.use,
    baseURL: ADMIN_E2E_URL,
    extraHTTPHeaders: { 'x-forwarded-for': `10.0.6.${project === 'phone' ? '1' : '2'}` },
  });
  const kayla = await kaylaContext.newPage();
  await acceptInviteAndSignIn(page, samLink, samEmail);
  await expect(page).toHaveURL(/\/account/);
  await acceptInviteAndSignIn(kayla, kaylaLink, kaylaEmail);
  await expect(kayla).toHaveURL(/\/account/);
  const [samId, kaylaId] = [await userId(page), await userId(kayla)];
  const asked = await page.request.post('/api/me/friends/requests', { ...FRESH, data: { user_id: kaylaId } });
  expect(asked.ok(), String(asked.status())).toBe(true);
  // A POST without a body needs the page's origin, as a browser sends it (the CSRF check).
  const accepted = await kayla.request.post(`/api/me/friends/requests/${samId}/accept`, {
    headers: { ...FRESH.headers, origin: new URL(ADMIN_E2E_URL).origin },
  });
  expect(accepted.ok(), String(accepted.status())).toBe(true);

  // Sam's trip with two hunts, three days.
  const first = dayjs().add(3, 'day');
  const last = first.add(2, 'day');
  const iso = (d: dayjs.Dayjs): string => d.format('YYYY-MM-DD');
  const a = await huntOn(page.request, iso(first), []);
  const b = await huntOn(page.request, iso(last), [a.public_land_id ?? 0]);
  const made = await page.request.post('/api/trips', {
    ...FRESH,
    data: {
      name: 'Lake weekend',
      from: iso(first),
      to: iso(last),
      hunts: [
        { hunt_id: a.id, days: [{ from: iso(first), to: iso(first) }] },
        { hunt_id: b.id, days: [{ from: iso(last), to: iso(last) }] },
      ],
    },
  });
  expect(made.ok(), String(made.status())).toBe(true);
  const { trip } = (await made.json()) as { trip: { id: number } };

  // The People tab: Sam invites Kayla.
  await page.goto(`/trips/${String(trip.id)}`);
  await page.getByRole('tab', { name: 'People' }).click();
  await page.getByRole('button', { name: 'Invite friends' }).click();
  const invites = page.getByRole('dialog', { name: 'Invite friends' });
  await invites.getByRole('checkbox', { name: `kayla-${stamp}` }).check();
  await invites.getByRole('textbox', { name: 'Note (optional)' }).fill('Room in camp for one more.');
  await page.screenshot({ path: `test-results/trip-invite-sheet-${project}.png` });
  await invites.getByRole('button', { name: 'Send invite' }).click();
  await expect(invites).toBeHidden();
  const people = page.getByRole('region', { name: 'On this trip' });
  await expect(people.getByRole('listitem', { name: `kayla-${stamp}` })).toContainText('Invited today');
  await page.screenshot({ path: `test-results/trip-people-${project}.png` });

  // Kayla's account menu counts it, and the trips list leads to it.
  await kayla.goto('/trips');
  await expect(kayla.getByRole('button', { name: /^Account menu \(1 trip invite/ })).toBeVisible();
  await kayla.getByRole('link', { name: 'See the trip: Lake weekend' }).click();
  await expect(kayla.getByText('“Room in camp for one more.”')).toBeVisible();

  // She is in for the second hunt only, and drives home each night.
  const which = kayla.getByRole('region', { name: 'Which hunts are you in for?' });
  await expect(which.getByRole('checkbox', { name: new RegExp(a.location_name) })).toBeChecked();
  await which.getByRole('checkbox', { name: new RegExp(a.location_name) }).uncheck();
  await kayla.getByRole('radio', { name: 'Not staying the night' }).click();
  await expect(kayla.locator('[data-map-idle]').first()).toHaveAttribute('data-map-idle', 'true', { timeout: 30_000 });
  await kayla.screenshot({ path: `test-results/trip-answer-${project}.png`, fullPage: true });
  await kayla.getByRole('button', { name: 'Join the trip' }).click();
  await expect(kayla.getByRole('tab', { name: 'Plan' })).toBeVisible();
  await expect(kayla.getByRole('button', { name: 'Account menu', exact: true })).toBeVisible();
  expect(await goingOn(kayla)).toEqual([b.id]);
  expect(await goingOn(page)).toEqual([a.id, b.id].sort((x, y) => x - y));

  // Your dates: a day longer than the trip, which only Kayla's day row shows.
  await kayla.getByRole('tab', { name: 'People' }).click();
  await kayla.getByRole('button', { name: 'Your dates' }).click();
  const dates = kayla.getByRole('dialog', { name: 'Your dates' });
  await expect(dates.getByRole('radio', { name: 'Not staying the night' })).toBeChecked();
  await kayla.screenshot({ path: `test-results/trip-dates-${project}.png` });
  await kayla.keyboard.press('Escape');
  const longer = await kayla.request.put(`/api/trips/${String(trip.id)}/me`, {
    ...FRESH,
    data: { status: 'going', from: iso(first), to: iso(last.add(1, 'day')) },
  });
  expect(longer.ok(), String(longer.status())).toBe(true);
  await kayla.reload();
  await expect(kayla.getByRole('button', { name: /, only you$/ })).toHaveCount(1);
  await page.reload();
  await expect(page.getByText(`You and kayla-${stamp}`)).toBeVisible();
  await expect(page.getByRole('button', { name: /, only you$/ })).toHaveCount(0);
  await page.getByRole('tab', { name: 'People' }).click();
  await expect(people.getByRole('listitem', { name: `kayla-${stamp}` })).toContainText('staying longer');
  await kaylaContext.close();
});
