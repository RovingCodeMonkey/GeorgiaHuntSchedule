import { expect, test, type APIResponse } from '@playwright/test';
import dayjs from 'dayjs';
import { twoFriends } from './support/accounts';
import { ADMIN_E2E_URL } from './support/admin-env';
import { deliver, onScreen, pushesTo, tapButton, withPush } from './support/push';
import { tripRequest } from './support/trip-requests';

/**
 * Notifications on a phone, against the sign-in e2e server: turned on from a trip's page, another's check-in arrives, and
 * "Are you back?" is answered from its button without the site open. No push service takes part (support/push.ts).
 */
// The whole browser: the small one Playwright uses without a window (its headless shell) refuses every notification.
test.use({ baseURL: ADMIN_E2E_URL, serviceWorkers: 'allow', channel: 'chromium' });

test.beforeEach(async ({ context }, testInfo) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `10.0.9.${testInfo.project.name === 'phone' ? '1' : '2'}` });
});

const FRESH = { headers: { connection: 'close' } } as const;

async function given<T>(asked: Promise<APIResponse>): Promise<T> {
  const answer = await asked;
  expect(answer.ok(), `${answer.url()}: ${String(answer.status())}`).toBe(true);
  return (await answer.json()) as T;
}

test('a trip’s news comes to the phone, and “Are you back?” is answered from it', async ({
  page,
  browser,
  context,
}, testInfo) => {
  test.setTimeout(240_000);
  const project = testInfo.project.name;
  const { stamp, kayla, kaylaId, close } = await twoFriends(page, browser, testInfo, '10.0.10');
  const endpoint = await withPush(context);
  const today = dayjs(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()));
  const { trip } = await given<{ trip: { id: number } }>(
    tripRequest(page).post('/api/trips', {
      ...FRESH,
      data: {
        name: 'Lake weekend',
        from: today.format('YYYY-MM-DD'),
        to: today.add(2, 'day').format('YYYY-MM-DD'),
        hunts: [],
      },
    }),
  );
  const tripPath = `/api/trips/${String(trip.id)}`;
  const { trip: withStand } = await given<{ trip: { plans: { id: number }[] } }>(
    tripRequest(page).post(`${tripPath}/items`, {
      ...FRESH,
      data: { kind: 'spot', name: 'Food plot stand', spot: { lat: 30.7612, lon: -84.8701 }, audience: 'everyone' },
    }),
  );
  await given(tripRequest(page).post(`${tripPath}/invites`, { ...FRESH, data: { user_ids: [kaylaId] } }));
  await given(tripRequest(kayla).put(`${tripPath}/me`, { ...FRESH, data: { status: 'going' } }));

  // The trip's page asks, and the browser only after a tap.
  await page.goto(`/trips/${String(trip.id)}`);
  const card = page.getByRole('region', { name: /^Hear about it on this/ });
  await expect(card).toContainText('When someone on this trip checks in or is overdue.');
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/notify-card-${project}.png` });
  await card.getByRole('button', { name: 'Turn on' }).click();
  await expect(page.getByText(/^Notifications are on for this/)).toBeVisible();
  await expect(card).toBeHidden();

  // Kayla's check-in is sent to this phone, and shows on it.
  const checkIn = (hoursAgo: number, backBy: number | null): object => {
    const at = (hours: number): string => new Date(Date.now() - hours * 3_600_000).toISOString();
    return {
      client_id: `notify-${stamp}-${String(hoursAgo)}`,
      what: 'arrived',
      where: { item_id: withStand.plans[0]?.id },
      at: at(hoursAgo),
      sent_at: at(0),
      ...(backBy === null ? {} : { back_by: at(backBy) }),
    };
  };
  await given(tripRequest(kayla).post(`${tripPath}/check-ins`, { ...FRESH, data: checkIn(0, null) }));
  await expect.poll(() => pushesTo(endpoint).length, { timeout: 60_000 }).toBe(1);
  const [news] = pushesTo(endpoint);
  if (!news) throw new Error('nothing was sent');
  expect(news.path).toBe(`/trips/${String(trip.id)}`);
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const [arrived, ...others] = await deliver(worker, news);
  expect(others).toEqual([]);
  expect(arrived).toEqual({ title: news.title, body: news.body, buttons: [] });

  // Sam's own time to be back passed three hours ago: the phone asks, and one tap answers with no page open.
  await given(tripRequest(page).post(`${tripPath}/check-ins`, { ...FRESH, data: checkIn(4, 3) }));
  await expect.poll(() => pushesTo(endpoint).some((m) => m.question !== null), { timeout: 60_000 }).toBe(true);
  const question = pushesTo(endpoint).find((m) => m.question !== null);
  if (!question) throw new Error('nothing was asked');
  const shown = await deliver(worker, question);
  expect(shown.find((n) => n.title === question.title)?.buttons).toHaveLength(2);
  await page.goto('about:blank');
  await tapButton(worker, question.title, 'back');
  expect((await onScreen(worker)).map((n) => n.title)).toContain('You’re checked in');
  // It is in the log the others read.
  const log = await given<{ events: { text: string }[] }>(kayla.request.get(`${tripPath}/changes?after=0`));
  expect(log.events.at(-1)?.text).toMatch(new RegExp(`^sam-${stamp} is back`));

  // The account page: on, a test, a choice kept, and off.
  await page.goto('/account');
  const section = page.getByRole('region', { name: 'Notifications' });
  await expect(section).toContainText('on since');
  const before = pushesTo(endpoint).length;
  await section.getByRole('button', { name: 'Send a test' }).click();
  await expect.poll(() => pushesTo(endpoint).length).toBe(before + 1);
  await section.getByRole('switch', { name: /^Check-ins/ }).click();
  await expect(section.getByRole('switch', { name: /^Check-ins/ })).not.toBeChecked();
  await section.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/notify-account-${project}.png` });
  const settings = async (): Promise<unknown> => (await page.request.get('/api/me/notifications')).json();
  await expect.poll(settings).toMatchObject({ check_ins: false });
  await section.getByRole('button', { name: 'Turn off' }).click();
  await expect(section.getByRole('button', { name: 'Turn on' })).toBeVisible();
  expect(await settings()).toMatchObject({ on_since: null });
  await close();
});
