import { expect, request as playwrightRequest, test, type APIRequestContext, type Page } from '@playwright/test';
import dayjs from 'dayjs';
import { ADMIN_E2E_URL } from './support/admin-env';
import { acceptInviteAndSignIn, invite, staffSignIn, twoFriends } from './support/accounts';
import { answerLink, nextStepNow, putAtStep } from './support/late';
import { tripRequest } from './support/trip-requests';

/**
 * Trips, against the sign-in e2e server (its own database): two Going hunts become a trip on New
 * trip, then a camp for everyone and a stand for one go on its page; and a friend invited joins with one of its hunts
 * unticked, and stays longer; and two people check in on a trip that is on, from the strip and from its page. The hunts are found for days just ahead of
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
  const { stamp, kayla, close } = await twoFriends(page, browser, testInfo);

  // Sam's trip with two hunts, three days.
  const first = dayjs().add(3, 'day');
  const last = first.add(2, 'day');
  const iso = (d: dayjs.Dayjs): string => d.format('YYYY-MM-DD');
  const a = await huntOn(page.request, iso(first), []);
  const b = await huntOn(page.request, iso(last), [a.public_land_id ?? 0]);
  const made = await tripRequest(page).post('/api/trips', {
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
  const longer = await tripRequest(kayla).put(`/api/trips/${String(trip.id)}/me`, {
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
  await close();
});

test('checks in from the strip and the page, and the other sees it', async ({ page, browser, context }, testInfo) => {
  test.setTimeout(240_000);
  const project = testInfo.project.name;
  const { kayla, kaylaId, close } = await twoFriends(page, browser, testInfo);
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 30.7612, longitude: -84.8701 });

  // A trip that is on: Georgia's today to the day after tomorrow, with a camp, a gate and a stand.
  const today = dayjs(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()));
  const iso = (d: dayjs.Dayjs): string => d.format('YYYY-MM-DD');
  const post = async (from: Page, path: string, data: object): Promise<{ trip: { id: number } }> => {
    const res = await tripRequest(from).post(path, { ...FRESH, data });
    expect(res.ok(), `${path}: ${String(res.status())}`).toBe(true);
    return (await res.json()) as { trip: { id: number } };
  };
  const { trip } = await post(page, '/api/trips', {
    name: 'Lake weekend',
    from: iso(today),
    to: iso(today.add(2, 'day')),
    hunts: [],
  });
  const tripPath = `/api/trips/${String(trip.id)}`;
  for (const pin of [
    { kind: 'tent', name: 'Camp, site 14', spot: { lat: 30.77, lon: -84.86 }, audience: 'everyone' },
    { kind: 'parking', name: 'Gate 4', spot: { lat: 30.765, lon: -84.875 }, audience: 'everyone' },
    { kind: 'spot', name: 'Food plot stand', spot: { lat: 30.7612, lon: -84.8701 }, audience: 'one' },
  ]) {
    await post(page, `${tripPath}/items`, pin);
  }
  await post(page, `${tripPath}/invites`, { user_ids: [kaylaId] });
  const joined = await tripRequest(kayla).put(`${tripPath}/me`, { ...FRESH, data: { status: 'going' } });
  expect(joined.ok(), String(joined.status())).toBe(true);
  await kayla.goto(`/trips/${String(trip.id)}`);
  await expect(kayla.getByRole('region', { name: 'Right now' })).toContainText('Hasn’t checked in yet');

  // Two taps from any page: the strip, then the sheet with the likely place picked.
  await page.goto('/hunt/georgia');
  const strip = page.getByRole('region', { name: 'Your trip now' });
  await expect(strip).toContainText('Day 1 of 3');
  await page.screenshot({ path: `test-results/trip-strip-${project}.png` });
  await strip.getByRole('button', { name: 'Check in' }).click();
  const sheet = page.getByRole('dialog', { name: 'Check in' });
  await expect(sheet.getByRole('radio', { name: /^Food plot stand/ })).toBeChecked();
  await expect(sheet.getByRole('region', { name: 'What the others will see' })).toContainText(
    'is heading to Food plot stand.',
  );
  await page.screenshot({ path: `test-results/trip-check-in-${project}.png` });
  const saved = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/place'));
  await sheet.getByRole('button', { name: 'Check in' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  // Where the phone is goes in a body, and never in an address.
  expect((await saved).url()).not.toContain('30.76');
  await expect(strip).toContainText('heading to Food plot stand');

  // On the trip's page: arrived, with the vehicle at the gate.
  await page.goto(`/trips/${String(trip.id)}`);
  await page.getByRole('button', { name: 'Check in' }).click();
  await expect(sheet.getByRole('radio', { name: 'Arrived' })).toBeChecked();
  await sheet.getByText('Gate 4', { exact: true }).click();
  await page.screenshot({ path: `test-results/trip-arrived-${project}.png` });
  await sheet.getByRole('button', { name: 'Check in' }).click();
  await expect(sheet).toBeHidden();
  const mine = page.getByRole('region', { name: 'Right now' }).getByRole('listitem').first();
  await expect(mine).toContainText('At Food plot stand');
  await expect(mine).toContainText('Vehicle at Gate 4');
  const map = page.locator('[data-map-idle]').first();
  await expect(map).toHaveAttribute('data-trip-vehicles', '1');
  await expect(map).toHaveAttribute('data-map-idle', 'true', { timeout: 30_000 });
  await page.screenshot({ path: `test-results/trip-now-${project}.png` });

  // Kayla's open page asks for changes by itself, and no answer Kayla gets says where the phone was.
  await expect(kayla.getByRole('region', { name: 'Right now' })).toContainText('At Food plot stand', {
    timeout: 45_000,
  });
  for (const path of [tripPath, `${tripPath}/changes?after=0`]) {
    expect(await (await kayla.request.get(path)).text()).not.toContain('accuracy');
  }
  await kayla.getByRole('tab', { name: 'Messages' }).click();
  const kaylaLog = kayla.getByRole('log', { name: 'Messages' });
  await expect(kaylaLog.getByText('has arrived at Food plot stand')).toBeVisible();
  // Both browsers are open on the trip: Kayla sees Sam online without reloading.
  await expect(kayla.getByText(/^Online: /)).toBeVisible();

  // Live typing & message delivery: Sam opens Messages and sees Kayla typing, then the message without reloading.
  await page.getByRole('tab', { name: 'Messages' }).click();
  const samLog = page.getByRole('log', { name: 'Messages' });
  const kaylaBox = kayla.getByRole('textbox', { name: 'Message' });
  await kaylaBox.fill('Meet at Gate 4 at 6?');
  await expect(page.getByText(/is typing$/)).toBeVisible();
  await kayla.getByRole('button', { name: 'Send' }).click();
  await expect(kaylaLog.getByText('Meet at Gate 4 at 6?')).toBeVisible();
  await expect(samLog.getByText('Meet at Gate 4 at 6?')).toBeVisible();
  // Sam reads it live, so Kayla sees "Seen by" without reloading.
  await expect(kaylaLog.getByText(/^Seen by /)).toBeVisible();
  await kayla.screenshot({ path: `test-results/trip-log-${project}.png` });

  // Sam replies and removes his own message; then switches back to Plan for Home safe.
  await page.getByRole('textbox', { name: 'Message' }).fill('Sounds good');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(samLog.getByText('Sounds good')).toBeVisible();
  await samLog.getByRole('button', { name: 'Message options' }).last().click();
  await page.getByRole('menuitem', { name: 'Remove message' }).click();
  await expect(samLog.getByText('Message removed')).toBeVisible();
  await page.getByRole('tab', { name: 'Plan' }).click();

  // Seen is what was on the screen: not a message that came while Sam looked at the plan, nor the part of it below the screen.
  const packing = Array.from({ length: 60 }, (_, i) => `Bring ${String(i + 1)}`).join('\n');
  await kaylaBox.fill(packing);
  await kayla.getByRole('button', { name: 'Send' }).click();
  await expect(kaylaLog.getByText('Bring 60')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Messages' })).toContainText('1');
  await expect(kaylaLog.getByText(/^Seen by /)).toBeHidden();
  await page.getByRole('tab', { name: 'Messages' }).click();
  await expect(samLog.getByText('New', { exact: true })).toBeInViewport();
  // Longer than word of it takes to reach Kayla, as above.
  await page.waitForTimeout(1_500);
  await expect(kaylaLog.getByText(/^Seen by /)).toBeHidden();
  await samLog.evaluate((log) => {
    // The mark at the end of the list, brought above the composer as the page does it.
    log.lastElementChild?.scrollIntoView({ block: 'end' });
  });
  await expect(kaylaLog.getByText(/^Seen by /)).toBeVisible();
  await page.getByRole('tab', { name: 'Plan' }).click();

  // Home safe: the strip goes, and the page says so.
  await page.getByRole('button', { name: 'Check in' }).click();
  await sheet.getByText('Home safe', { exact: true }).click();
  await sheet.getByRole('button', { name: 'I’m home safe' }).click();
  await expect(page.getByText('You’re home safe', { exact: true })).toBeVisible();
  await page.screenshot({ path: `test-results/trip-home-${project}.png` });
  await page.goto('/trips');
  await expect(page.getByRole('link', { name: 'New trip' })).toBeVisible();
  await expect(strip).toBeHidden();
  await close();
});

test.describe('without signal', () => {
  test.use({ serviceWorkers: 'allow' });

  // Addresses of its own: one may choose only five passwords in 15 minutes, and the other tests here use them up.
  test.beforeEach(async ({ context }, testInfo) => {
    await context.setExtraHTTPHeaders({ 'x-forwarded-for': `10.0.7.${testInfo.project.name === 'phone' ? '1' : '2'}` });
  });

  /** The trips' pages and the trip itself are on the phone. */
  const kept = (page: Page): Promise<boolean> =>
    page.evaluate(async () => {
      const files = (await caches.has('ga-hunts-trip-pages'))
        ? (await (await caches.open('ga-hunts-trip-pages')).keys()).map((r) => r.url)
        : [];
      // The worker's own list says how many there are.
      const listed = (await (await fetch('/sw.js')).text()).match(/"?revision"?:"trip-pages"/g) ?? [];
      // Noted once a trip was saved.
      const saved = localStorage.getItem('ga-hunts-ui')?.includes('"tripsOnPhone":true') ?? false;
      return saved && listed.length > 0 && files.length === listed.length;
    });

  test('a trip opens from the phone, and a check-in waits there until there is signal', async ({
    page,
    browser,
    context,
  }, testInfo) => {
    test.setTimeout(240_000);
    const project = testInfo.project.name;
    const { kayla, kaylaId, close } = await twoFriends(page, browser, testInfo, '10.0.8');
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: 30.7612, longitude: -84.8701 });
    const today = dayjs(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()));
    const iso = (d: dayjs.Dayjs): string => d.format('YYYY-MM-DD');
    const send = async (from: Page, method: 'post' | 'put', path: string, data: object): Promise<unknown> => {
      const res = await tripRequest(from)[method](path, { ...FRESH, data });
      expect(res.ok(), `${path}: ${String(res.status())}`).toBe(true);
      return res.json();
    };
    const { trip } = (await send(page, 'post', '/api/trips', {
      name: 'Lake weekend',
      from: iso(today),
      to: iso(today.add(2, 'day')),
      hunts: [],
    })) as { trip: { id: number } };
    const tripPath = `/api/trips/${String(trip.id)}`;
    for (const pin of [
      { kind: 'tent', name: 'Camp, site 14', spot: { lat: 30.77, lon: -84.86 }, audience: 'everyone' },
      { kind: 'spot', name: 'Food plot stand', spot: { lat: 30.7612, lon: -84.8701 }, audience: 'one' },
    ]) {
      await send(page, 'post', `${tripPath}/items`, pin);
    }
    await send(page, 'post', `${tripPath}/invites`, { user_ids: [kaylaId] });
    await send(kayla, 'put', `${tripPath}/me`, { status: 'going' });

    // The trip's page was never opened on this phone: any page of the site keeps it.
    await page.goto('/hunt/georgia');
    await expect(page.getByRole('region', { name: 'Your trip now' })).toBeVisible();
    await expect.poll(() => kept(page), { timeout: 60_000 }).toBe(true);
    await page.close();

    await context.setOffline(true);
    const phone = await context.newPage();
    await phone.goto(`/trips/${String(trip.id)}`);
    await expect(phone.getByRole('heading', { name: 'Lake weekend', level: 2 })).toBeVisible();
    await expect(phone.getByText(/^No signal\. This is your trip as it was at /)).toBeVisible();
    await expect(phone.getByRole('button', { name: 'Add a pin (needs signal)' })).toBeDisabled();
    // The pins show although no picture of the ground does.
    await expect(phone.locator('[data-trip-pins]').first()).toHaveAttribute('data-trip-pins', '2');
    await expect(phone.getByRole('button', { name: /^Camp, site 14/ }).first()).toBeVisible();

    await phone.getByRole('button', { name: 'Check in' }).click();
    const sheet = phone.getByRole('dialog', { name: 'Check in' });
    await expect(sheet.getByText(/^Signal is weak here\./)).toBeVisible();
    await sheet.getByText('Arrived', { exact: true }).click();
    await phone.screenshot({ path: `test-results/trip-offline-check-in-${project}.png` });
    await sheet.getByRole('button', { name: 'Check in' }).click();
    const waiting = phone.getByRole('region', { name: 'Waiting for signal' });
    await expect(waiting).toContainText('At Food plot stand, tapped');
    await phone.screenshot({ path: `test-results/trip-waiting-${project}.png` });

    // It outlives the page, and no answer of the site has it yet.
    await phone.reload();
    await expect(waiting).toContainText('At Food plot stand, tapped');
    const log = async (): Promise<string> => (await kayla.request.get(`${tripPath}/changes?after=0`)).text();
    expect(await log()).not.toContain('has arrived at Food plot stand');

    await context.setOffline(false);
    await expect(waiting).toBeHidden({ timeout: 45_000 });
    await expect(phone.getByText(/^No signal\./)).toBeHidden({ timeout: 45_000 });
    await expect(phone.getByRole('region', { name: 'Right now' })).toContainText('At Food plot stand');
    expect((await log()).split('has arrived at Food plot stand')).toHaveLength(2);
    await close();
  });
});

test('a phone set up on the account page marks its owner home safe, who takes it back', async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const project = testInfo.project.name;
  // Addresses of its own, as above.
  await page.context().setExtraHTTPHeaders({ 'x-forwarded-for': `10.0.10.${project === 'phone' ? '1' : '2'}` });
  const { kayla, kaylaId, close } = await twoFriends(page, browser, testInfo, '10.0.11');
  await page.goto('/account');
  const section = page.getByRole('region', { name: 'Home safe from your phone' });
  await section.getByRole('button', { name: 'Set it up' }).click();
  const address = (await section.getByText(/\/api\/trips\/home-shortcut$/).textContent()) ?? '';
  const key = (await section.getByText(/^Bearer gahome_/).textContent()) ?? '';
  await expect(section.getByText('Waiting for your phone…')).toBeVisible();
  await section.screenshot({ path: `test-results/home-shortcut-${project}.png` });

  // The phone's own request: no cookies, no origin, only what the page gave.
  const phone = await playwrightRequest.newContext();
  const callHome = async (authorization: string): Promise<number> =>
    (await phone.post(address, { ...FRESH, headers: { ...FRESH.headers, authorization } })).status();
  expect(await callHome(key)).toBe(200);
  await expect(section.getByText(/^Your phone last got through at /)).toBeVisible({ timeout: 15_000 });

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  const made = await tripRequest(page).post('/api/trips', {
    ...FRESH,
    data: { name: 'Lake weekend', from: today, to: dayjs(today).add(2, 'day').format('YYYY-MM-DD'), hunts: [] },
  });
  const { trip } = (await made.json()) as { trip: { id: number } };
  const tripPath = `/api/trips/${String(trip.id)}`;
  const invited = await tripRequest(page).post(`${tripPath}/invites`, { ...FRESH, data: { user_ids: [kaylaId] } });
  expect(invited.ok(), await invited.text()).toBe(true);
  const joined = await tripRequest(kayla).put(`${tripPath}/me`, { ...FRESH, data: { status: 'going' } });
  expect(joined.ok(), await joined.text()).toBe(true);
  const out = await tripRequest(page).post(`${tripPath}/check-ins`, {
    ...FRESH,
    data: {
      client_id: `out-${project}-${String(Date.now())}`,
      what: 'arrived',
      where: { words: 'The creek' },
      at: new Date().toISOString(),
    },
  });
  expect(out.ok(), await out.text()).toBe(true);

  expect(await callHome(key)).toBe(200);
  await page.goto(`/trips/${String(trip.id)}`);
  const said = page.getByRole('region', { name: /Not home\?$/ });
  await expect(said).toBeVisible();
  await page.screenshot({ path: `test-results/phone-said-home-${project}.png` });
  await kayla.goto(`/trips/${String(trip.id)}`);
  const right = kayla.getByRole('region', { name: 'Right now' });
  await expect(right).toContainText('noticed by the phone');
  await kayla.screenshot({ path: `test-results/phone-said-home-friend-${project}.png` });

  await said.getByRole('button', { name: 'I’m not home' }).click();
  await expect(said).toBeHidden();
  await expect(page.getByRole('region', { name: 'Right now' })).toContainText('The creek');
  await kayla.reload();
  await expect(right).toContainText('The creek');

  await page.goto('/account');
  await section.getByRole('button', { name: 'Turn off' }).click();
  await expect(section.getByRole('button', { name: 'Set it up' })).toBeVisible();
  expect(await callHome(key)).toBe(401);
  await phone.dispose();
  await close();
});

test('someone misses their time: asked, overdue, the other told, and answered from the email', async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(300_000);
  const project = testInfo.project.name;
  const { kayla, kaylaId, samId, close } = await twoFriends(page, browser, testInfo);
  const today = dayjs(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()));
  const iso = (d: dayjs.Dayjs): string => d.format('YYYY-MM-DD');
  const sent = async <T>(res: Promise<{ ok(): boolean; status(): number; json(): Promise<unknown> }>): Promise<T> => {
    const answer = await res;
    expect(answer.ok(), String(answer.status())).toBe(true);
    return (await answer.json()) as T;
  };
  const { trip } = await sent<{ trip: { id: number } }>(
    tripRequest(page).post('/api/trips', {
      ...FRESH,
      data: { name: 'Lake weekend', from: iso(today), to: iso(today.add(2, 'day')), hunts: [] },
    }),
  );
  const tripPath = `/api/trips/${String(trip.id)}`;
  const made = await sent<{ trip: { plans: { id: number; name: string }[] } }>(
    tripRequest(page).post(`${tripPath}/items`, {
      ...FRESH,
      data: { kind: 'spot', name: 'Food plot stand', spot: { lat: 30.7612, lon: -84.8701 }, audience: 'everyone' },
    }),
  );
  await sent(tripRequest(page).post(`${tripPath}/invites`, { ...FRESH, data: { user_ids: [kaylaId] } }));
  await sent(tripRequest(kayla).put(`${tripPath}/me`, { ...FRESH, data: { status: 'going' } }));
  const contact = { status: 'going', phone: '(404) 555-0142', vehicle: 'White Ford F-150', tag: 'ABC 1234' };
  await sent(tripRequest(page).put(`${tripPath}/me`, { ...FRESH, data: contact }));

  // A check-in tapped four hours ago without a signal, whose time to be back has passed: the timer asks at once.
  const ago = (hours: number): string => new Date(Date.now() - hours * 3_600_000).toISOString();
  const { check_in } = await sent<{ check_in: { id: number } }>(
    tripRequest(page).post(`${tripPath}/check-ins`, {
      ...FRESH,
      data: {
        client_id: `late-${project}-${String(Date.now())}`,
        what: 'arrived',
        where: { item_id: made.trip.plans.find((p) => p.name === 'Food plot stand')?.id },
        at: ago(4),
        sent_at: new Date().toISOString(),
        back_by: ago(3),
        vehicle: { here: true },
      },
    }),
  );
  // Somewhere no pin is, so it can be looked for in every answer.
  await sent(
    tripRequest(page).put(`${tripPath}/check-ins/${String(check_in.id)}/place`, {
      ...FRESH,
      data: { lat: 30.7634, lon: -84.8729, accuracy_m: 9 },
    }),
  );
  const phoneIn = async (from: Page): Promise<boolean> => {
    const answers = await Promise.all(
      [tripPath, `${tripPath}/changes?after=0`, '/api/me'].map(async (path) => (await from.request.get(path)).text()),
    );
    return answers.some((a) => a.includes('30.7634'));
  };
  /** The timer looks every 30 seconds. */
  const soon = async (on: Page, shows: () => Promise<void>): Promise<void> => {
    await expect(async () => {
      await on.goto(`/trips/${String(trip.id)}`);
      await shows();
    }).toPass({ timeout: 60_000 });
  };

  await soon(page, () => expect(page.getByRole('region', { name: 'Are you back?' })).toBeVisible({ timeout: 4_000 }));
  await expect(page.getByRole('button', { name: '1 more hour' })).toBeVisible();
  await page.screenshot({ path: `test-results/trip-asked-${project}.png` });
  expect(await phoneIn(kayla)).toBe(false);

  // An hour later: overdue for everyone, and where the phone was stays unsaid.
  nextStepNow(trip.id, samId);
  const line = kayla.getByRole('region', { name: 'Right now' }).getByRole('listitem').last();
  await soon(kayla, () => expect(line).toContainText('Overdue · due back by', { timeout: 4_000 }));
  await expect(line).toContainText('Last at Food plot stand');
  expect(await phoneIn(kayla)).toBe(false);

  // Two more: Kayla gets what it takes to find Sam. Sam's own page doesn't repeat the phone's place.
  nextStepNow(trip.id, samId);
  const missing = kayla.getByRole('region', { name: /is 3 hours overdue$/ });
  await soon(kayla, () => expect(missing).toBeVisible({ timeout: 4_000 }));
  await expect(missing).toContainText('White Ford F-150, tag ABC 1234');
  await expect(missing).toContainText(/say it’s for .+ County, Georgia\. Don’t wait for morning\./);
  await expect(missing.getByRole('link', { name: /^Call / })).toHaveAttribute('href', 'tel:+14045550142');
  const map = kayla.locator('[data-map-idle]').first();
  await expect(map).toHaveAttribute('data-trip-phones', '1');
  await expect(map).toHaveAttribute('data-map-idle', 'true', { timeout: 30_000 });
  await kayla.screenshot({ path: `test-results/trip-missing-${project}.png` });
  await missing.scrollIntoViewIfNeeded();
  await kayla.screenshot({ path: `test-results/trip-missing-panel-${project}.png` });
  expect([await phoneIn(kayla), await phoneIn(page)]).toEqual([true, false]);

  // Sam answers from the email, in a browser that isn't signed in. The key stays out of every address sent.
  const link = answerLink(trip.id, samId);
  const mail = await browser.newContext({ ...testInfo.project.use, baseURL: ADMIN_E2E_URL });
  const opened = await mail.newPage();
  const addresses: string[] = [];
  opened.on('request', (r) => addresses.push(r.url()));
  await opened.goto(link);
  await expect(opened.getByRole('heading', { name: 'You’re overdue. Are you OK?' })).toBeVisible();
  await opened.screenshot({ path: `test-results/trip-answer-${project}.png` });
  await opened.getByRole('button', { name: 'I’m back' }).click();
  await expect(opened.getByRole('heading', { name: 'Thanks for answering' })).toBeVisible();
  const key = link.split('#')[1] ?? '';
  expect(addresses.filter((a) => a.split('#')[0]?.includes(key))).toEqual([]);

  // Kayla's open page takes the notice away by itself, and the phone's place is gone from the answers.
  await expect(missing).toBeHidden({ timeout: 45_000 });
  expect(await phoneIn(kayla)).toBe(false);
  await opened.goto('/login');
  await opened.goto(link);
  await expect(opened.getByRole('heading', { name: 'This link has stopped working' })).toBeVisible();
  await mail.close();
  await close();
});

test('someone at home follows by a link, a friend by their account, until it is turned off', async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(300_000);
  const project = testInfo.project.name;
  const { stamp, kayla, samId, close } = await twoFriends(page, browser, testInfo);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  const post = async <T>(path: string, data: object): Promise<T> => {
    const res = await tripRequest(page).post(path, { ...FRESH, data });
    expect(res.ok(), await res.text()).toBe(true);
    return (await res.json()) as T;
  };
  const { trip } = await post<{ trip: { id: number } }>('/api/trips', {
    name: 'Lake weekend',
    from: today,
    to: dayjs(today).add(2, 'day').format('YYYY-MM-DD'),
    hunts: [],
  });
  const tripPath = `/api/trips/${String(trip.id)}`;
  const pin = { kind: 'spot', spot: { lat: 30.7612, lon: -84.8701 }, audience: 'everyone' };
  await post(`${tripPath}/items`, {
    ...pin,
    name: 'Secret honey hole',
    spot: { lat: 30.7731, lon: -84.8911 },
    audience: 'one',
    seen_by: 'me',
  });
  const made = await post<{ trip: { plans: { id: number; name: string }[] } }>(`${tripPath}/items`, {
    ...pin,
    name: 'Food plot stand',
  });
  const contact = { status: 'going', phone: '(404) 555-0142', vehicle: 'White Ford F-150', tag: 'ABC 1234' };
  expect((await tripRequest(page).put(`${tripPath}/me`, { ...FRESH, data: contact })).ok()).toBe(true);
  await post(`${tripPath}/check-ins`, {
    client_id: `follow-${project}-${String(Date.now())}`,
    what: 'arrived',
    where: { item_id: made.trip.plans.find((p) => p.name === 'Food plot stand')?.id },
    at: new Date().toISOString(),
    back_by: new Date(Date.now() + 3_600_000).toISOString(),
    vehicle: { here: true },
  });

  // Sam shares the trip with Mom, who has no account.
  await page.goto(`/trips/${String(trip.id)}`);
  await page.getByRole('button', { name: 'Share' }).click();
  const share = page.getByRole('dialog', { name: 'Let someone follow you' });
  await share.getByRole('textbox', { name: 'Who is it for?' }).fill('Mom');
  await page.screenshot({ path: `test-results/trip-share-${project}.png` });
  await share.getByRole('button', { name: 'Make the link' }).click();
  const linkSheet = page.getByRole('dialog', { name: 'Mom can follow you' });
  const link = await linkSheet.getByRole('textbox', { name: 'The link' }).inputValue();
  expect(link).toMatch(/\/t#\d+\.[\w-]+$/);
  await page.screenshot({ path: `test-results/trip-share-link-${project}.png` });
  await linkSheet.getByRole('button', { name: 'Done' }).click();

  // Mom's own browser: Sam's part and nothing kept back, with the key in no address sent.
  const home = await browser.newContext({ ...testInfo.project.use, baseURL: ADMIN_E2E_URL });
  const mom = await home.newPage();
  const addresses: string[] = [];
  const answers: Promise<string>[] = [];
  mom.on('request', (r) => addresses.push(r.url()));
  mom.on('response', (r) => {
    if (r.url().endsWith('/api/follow')) answers.push(r.text());
  });
  await mom.goto(link);
  await expect(mom.getByRole('region', { name: 'At Food plot stand' })).toContainText('back by');
  await expect(mom.getByRole('region', { name: /^Where .+ plans to be$/ })).toContainText('Food plot stand');
  await expect(mom.getByRole('region', { name: /^If you can’t reach / })).toContainText(
    'White Ford F-150, tag ABC 1234',
  );
  await expect(mom.locator('[data-map-idle]').first()).toHaveAttribute('data-map-idle', 'true', { timeout: 30_000 });
  await mom.screenshot({ path: `test-results/trip-follow-${project}.png`, fullPage: true });
  const said = (await Promise.all(answers)).join('');
  expect(said).toContain('Food plot stand');
  for (const hidden of ['honey hole', '30.7731', samId, '@example.org']) expect(said).not.toContain(hidden);
  expect(addresses.filter((a) => a.split('#')[0]?.includes(link.split('#')[1] ?? ''))).toEqual([]);

  // A friend who isn't on the trip follows under Trips. The trip itself stays closed to them.
  await page.getByRole('button', { name: 'Share' }).click();
  await share.getByText('Friend on this site', { exact: true }).click();
  await share.getByRole('radio', { name: new RegExp(`kayla-${stamp}`) }).click();
  await share.getByRole('button', { name: 'Let them follow' }).click();
  await expect(share).toBeHidden();
  await kayla.goto('/trips');
  const following = kayla.getByRole('region', { name: 'Following' });
  await expect(following).toBeVisible();
  await kayla.screenshot({ path: `test-results/trip-following-${project}.png` });
  await following.getByRole('link').first().click();
  await expect(kayla.getByRole('region', { name: 'At Food plot stand' })).toBeVisible();
  await expect(kayla.getByRole('button', { name: /^Stop following / })).toBeVisible();
  expect((await kayla.request.get(tripPath)).status()).toBe(404);

  // Three hours late: Mom's page puts what to do first, and Mom hears from Sam.
  putAtStep(trip.id, samId, 3);
  await mom.reload();
  await expect(mom.getByRole('alert').first()).toContainText('is 3 hours overdue');
  await expect(mom.getByRole('region', { name: 'What to do' })).toContainText(/say it’s for .+ County, Georgia/);
  await mom.screenshot({ path: `test-results/trip-follow-overdue-${project}.png`, fullPage: true });
  await mom.getByRole('button', { name: /^I’ve heard from / }).click();
  const heard = mom.getByRole('dialog', { name: /^You’ve heard from / });
  await heard
    .getByText(/ is home safe$/)
    .first()
    .click();
  await heard.getByRole('button', { name: 'Tell everyone' }).click();
  await expect(mom.getByRole('region', { name: /is home safe$/ })).toBeVisible();
  await page.reload();
  await page.getByRole('tab', { name: 'Messages' }).click();
  await expect(page.getByText(/^Mom says .+ is home safe\.$/)).toBeVisible();

  // Sam turns the link off, and it stops at once.
  await page.getByRole('tab', { name: 'People' }).click();
  await expect(page.getByRole('region', { name: 'Following you from home' })).toContainText('last opened');
  await page.screenshot({ path: `test-results/trip-followers-${project}.png`, fullPage: true });
  await page.getByRole('button', { name: 'More for Mom' }).click();
  await page.getByRole('menuitem', { name: 'Turn off the link' }).click();
  await page.getByRole('dialog', { name: 'Stop sharing with Mom?' }).getByRole('button', { name: 'Turn off' }).click();
  await expect(page.getByRole('button', { name: 'More for Mom' })).toBeHidden();
  await mom.reload();
  await expect(mom.getByRole('heading', { name: 'This link has stopped working' })).toBeVisible();
  await home.close();
  await close();
});

test('sends a photo and the other person sees it appear live and opens the lightbox', async ({
  page,
  browser,
  context,
}, testInfo) => {
  test.setTimeout(180_000);
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `10.0.5.${testInfo.project.name === 'phone' ? '11' : '12'}` });
  const { kayla, kaylaId, close } = await twoFriends(page, browser, testInfo);
  const today = dayjs(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date())).format(
    'YYYY-MM-DD',
  );
  const created = await tripRequest(page).post('/api/trips', {
    ...FRESH,
    data: { name: 'Photo E2E trip', from: today, to: today, hunts: [], invite: [kaylaId] },
  });
  expect(created.ok(), String(created.status())).toBe(true);
  const { trip } = (await created.json()) as { trip: { id: number } };
  const joined = await tripRequest(kayla).put(`/api/trips/${String(trip.id)}/me`, {
    ...FRESH,
    data: { status: 'going' },
  });
  expect(joined.ok(), String(joined.status())).toBe(true);

  await kayla.goto(`/trips/${String(trip.id)}?tab=messages`);
  await page.goto(`/trips/${String(trip.id)}?tab=messages`);
  await expect(kayla.getByRole('textbox', { name: 'Message' })).toBeVisible();

  // Minimal valid 1×1 JPEG bytes.
  const jpeg = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00,
    0x00, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01,
    0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01,
    0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01,
    0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00,
    0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x00, 0xff,
    0xd9,
  ]);
  const msgRes = await tripRequest(page).post(`/api/trips/${String(trip.id)}/messages`, {
    ...FRESH,
    data: {
      client_id: `e2e-photo-${String(Date.now())}`,
      text: 'Look at this spot',
      photos: [{ width: 800, height: 600, alt: 'Camp view' }],
      at: new Date().toISOString(),
    },
  });
  expect(msgRes.ok(), String(msgRes.status())).toBe(true);
  const msgBody = (await msgRes.json()) as { message: { photos: { id: number }[] } };
  const photoId = msgBody.message.photos[0]?.id;
  expect(photoId).toBeTruthy();

  // Wait for pending slot to show up live on Kayla's open page without reload.
  await expect(kayla.getByText('Photo on its way')).toBeVisible({ timeout: 10_000 });

  const uploadRes = await tripRequest(page).put(`/api/trips/${String(trip.id)}/photos/${String(photoId)}`, {
    ...FRESH,
    headers: { 'content-type': 'image/jpeg' },
    data: jpeg,
  });
  expect(uploadRes.ok(), String(uploadRes.status())).toBe(true);

  const openPhoto = kayla.getByRole('button', { name: /Open .*’s photo/ });
  await expect(openPhoto).toBeVisible({ timeout: 10_000 });
  await openPhoto.click();
  const dialog = kayla.getByRole('dialog', { name: /Photo from / });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'Save' })).toBeVisible();
  await close();
});

test('a member reports a message with a photo, staff sees only that message and removes it, and audit logs it', async ({
  page,
  context,
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const phone = testInfo.project.name === 'phone';
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `10.0.5.${phone ? '15' : '16'}` });
  const { kayla, kaylaId, stamp, close } = await twoFriends(page, browser, testInfo, '10.0.7');
  const today = dayjs(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date())).format(
    'YYYY-MM-DD',
  );
  const secretTripName = `PrivateTripName-${stamp}`;
  const created = await tripRequest(page).post('/api/trips', {
    ...FRESH,
    data: { name: secretTripName, from: today, to: today, hunts: [], invite: [kaylaId] },
  });
  expect(created.ok(), String(created.status())).toBe(true);
  const { trip } = (await created.json()) as { trip: { id: number } };
  const joined = await tripRequest(kayla).put(`/api/trips/${String(trip.id)}/me`, {
    ...FRESH,
    data: { status: 'going' },
  });
  expect(joined.ok(), String(joined.status())).toBe(true);

  const jpeg = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00,
    0x00, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01,
    0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01,
    0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01,
    0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00,
    0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x00, 0xff,
    0xd9,
  ]);
  const badText = `ReportedText-${stamp}`;
  const msgRes = await tripRequest(page).post(`/api/trips/${String(trip.id)}/messages`, {
    ...FRESH,
    data: {
      client_id: `e2e-rep-${stamp}`,
      text: badText,
      photos: [{ width: 800, height: 600, alt: 'Reported view' }],
      at: new Date().toISOString(),
    },
  });
  expect(msgRes.ok(), String(msgRes.status())).toBe(true);
  const { message } = (await msgRes.json()) as { message: { photos: { id: number }[] } };
  const photoId = message.photos[0]?.id;
  expect(photoId).toBeTruthy();
  const uploadRes = await tripRequest(page).put(`/api/trips/${String(trip.id)}/photos/${String(photoId)}`, {
    ...FRESH,
    headers: { 'content-type': 'image/jpeg' },
    data: jpeg,
  });
  expect(uploadRes.ok(), String(uploadRes.status())).toBe(true);

  // Kayla reports Sam's message through the UI.
  await kayla.goto(`/trips/${String(trip.id)}?tab=messages`);
  const log = kayla.getByRole('log', { name: 'Messages' });
  await expect(log.getByText(badText)).toBeVisible();
  await log.getByRole('button', { name: 'Message options' }).click();
  await kayla.getByRole('menuitem', { name: 'Report' }).click();
  const reportDialog = kayla.getByRole('dialog', { name: 'Report message' });
  await reportDialog.getByLabel('Reason').fill('Should not be here');
  await reportDialog.getByRole('button', { name: 'Send report' }).click();
  await expect(kayla.getByText('Report sent. Staff will review this message.')).toBeVisible();

  // Admin opens /admin/reports, sees ONLY the reported message and photo (not the trip name), and removes it.
  const adminContext = await browser.newContext({
    ...testInfo.project.use,
    baseURL: ADMIN_E2E_URL,
    extraHTTPHeaders: { 'x-forwarded-for': `10.0.8.${phone ? '11' : '12'}` },
  });
  const adminPage = await adminContext.newPage();
  await staffSignIn(adminPage, adminContext, `mod-${stamp}@example.org`, '/admin/reports');
  await expect(adminPage.getByRole('heading', { name: 'Reported messages' })).toBeVisible();
  await expect(adminPage.getByText(badText)).toBeVisible();
  await expect(adminPage.getByText(secretTripName)).toHaveCount(0);
  const reportPhoto = adminPage.getByAltText('Reported view');
  await expect(reportPhoto).toBeVisible();
  await adminPage.getByRole('button', { name: 'Remove' }).first().click();
  const confirm = adminPage.getByRole('dialog', { name: /Remove message from report/ });
  await confirm.getByRole('button', { name: 'Remove message' }).click();
  await expect(adminPage.getByText(/Removed message from report/)).toBeVisible();

  // Trip conversation now shows "Message removed" without the text.
  await kayla.reload();
  await expect(kayla.getByRole('log', { name: 'Messages' }).getByText('Message removed')).toBeVisible();
  await expect(kayla.getByRole('log', { name: 'Messages' }).getByText(badText)).toHaveCount(0);

  // Audit log records report.view and report.remove.
  await adminPage.goto('/admin/audit?entity=report');
  await expect(adminPage.getByText('report.remove').first()).toBeVisible();
  await expect(adminPage.getByText('report.view').first()).toBeVisible();

  await adminContext.close();
  await close();
});

test('a page left open changes nothing, and signs nobody out, once someone else signed in here', async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(300_000);
  const context = page.context();
  // An address of its own, as the sign-in limit counts the specs before it.
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `10.0.13.${testInfo.project.name === 'phone' ? '1' : '2'}` });
  const { kayla, kaylaId, close } = await twoFriends(page, browser, testInfo, '10.0.12');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  const created = await tripRequest(page).post('/api/trips', {
    ...FRESH,
    data: { name: 'Shared computer', from: today, to: dayjs(today).add(2, 'day').format('YYYY-MM-DD'), hunts: [] },
  });
  expect(created.ok(), String(created.status())).toBe(true);
  const { trip } = (await created.json()) as { trip: { id: number } };
  const tripPath = `/api/trips/${String(trip.id)}`;
  const invited = await tripRequest(page).post(`${tripPath}/invites`, { ...FRESH, data: { user_ids: [kaylaId] } });
  expect(invited.ok(), String(invited.status())).toBe(true);
  const joined = await tripRequest(kayla).put(`${tripPath}/me`, { ...FRESH, data: { status: 'going' } });
  expect(joined.ok(), String(joined.status())).toBe(true);

  // Any answer can tell the page that Kayla is in, before the tap: what it only reads waits until the tap was answered.
  const holdReads = async (): Promise<() => void> => {
    let open = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    await page.route('**/api/**', async (route) => {
      if (route.request().method() === 'GET') await gate;
      await route.continue();
    });
    return () => {
      open();
    };
  };

  // Sam's page stays open while Kayla signs in on the same browser: its cookies are hers from here on.
  const sams = await context.cookies();
  await page.goto(`/trips/${String(trip.id)}`);
  await page.getByRole('button', { name: 'Share' }).click();
  const share = page.getByRole('dialog', { name: 'Let someone follow you' });
  await share.getByRole('textbox', { name: 'Who is it for?' }).fill('Mom');
  const letGo = await holdReads();
  await context.addCookies(await kayla.context().cookies());

  // Sam's tap would have shared where Kayla is. The page turns out to be Kayla's now, and nothing was made.
  const refused = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes(tripPath));
  await share.getByRole('button', { name: 'Make the link' }).click();
  expect((await refused).status()).toBe(401);
  letGo();
  await expect(page.getByText(/^Someone else is signed in here now/)).toBeVisible();
  const hers = await kayla.request.get(tripPath);
  expect(hers.ok(), String(hers.status())).toBe(true);
  expect(await hers.text()).not.toContain('Mom');

  // The same again with "Sign out": Kayla stays signed in.
  await context.addCookies(sams);
  await page.goto(`/trips/${String(trip.id)}`);
  await expect(page.getByRole('button', { name: 'Share' })).toBeVisible();
  await page.getByRole('button', { name: /^Account/ }).click();
  const letGoAgain = await holdReads();
  await context.addCookies(await kayla.context().cookies());
  const notHers = page.waitForResponse('**/api/auth/sign-out');
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  expect((await notHers).status()).toBe(401);
  letGoAgain();
  await expect(page.getByText('Someone else is signed in here now. They stay signed in.')).toBeVisible();
  const me = (await (await kayla.request.get('/api/me')).json()) as { user: { id: string } | null };
  expect(me.user?.id).toBe(kaylaId);
  await close();
});

test('Stage 4 nearby opt-in settings persist and Seen/StopAsk routes render safely', async ({
  page,
  context,
}, testInfo) => {
  const phone = testInfo.project.name === 'phone';
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `10.0.9.${phone ? '1' : '2'}` });
  const stamp = `${testInfo.project.name}-${Date.now()}`;
  const email = `nearby-${stamp}@example.org`;
  await acceptInviteAndSignIn(page, invite(email, 'user'), email);
  await expect(page).toHaveURL(/\/account/);

  const allow = page.getByLabel(/Let others ask nearby groups if I’m overdue/i);
  const receive = page.getByLabel(/Let nearby groups ask me if someone is overdue/i);
  await expect(allow).not.toBeChecked();
  await expect(receive).not.toBeChecked();

  await allow.click();
  await receive.click();
  await page.getByRole('button', { name: 'Save nearby settings' }).click();
  await expect(page.getByText('Nearby settings saved')).toBeVisible();

  await page.reload();
  await expect(page.getByLabel(/Let others ask nearby groups if I’m overdue/i)).toBeChecked();
  await expect(page.getByLabel(/Let nearby groups ask me if someone is overdue/i)).toBeChecked();

  // Unknown request shows a clean 404 state without leaking details.
  await page.goto('/trips/seen/999999');
  await expect(page.getByText('This request could not be found.')).toBeVisible();

  // Missing key on StopAskPage shows clean error state.
  await page.goto('/t/stop-ask');
  await expect(page.getByText('This link is missing its key.')).toBeVisible();
});
