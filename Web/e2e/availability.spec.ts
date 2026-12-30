import { expect, test, type Page } from '@playwright/test';
import dayjs from 'dayjs';
import { ADMIN_E2E_URL } from './support/admin-env';
import { acceptInviteAndSignIn, invite } from './support/accounts';

/**
 * The calendar's Availability tab against the sign-in e2e server (its own database). The owner's
 * example: mark eleven days free (Dec 24 to Jan 3 while that is ahead; the same length from two days
 * ahead later on), check that the button's number is the List's own, come back, plan a Going hunt
 * inside the days and see the set split in two, and find the days still there after a reload. The API
 * drops days before its own today, so the days follow the real date, not a fixed clock.
 */
test.use({ baseURL: ADMIN_E2E_URL });

test.beforeEach(async ({ context }, testInfo) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `10.0.4.${testInfo.project.name === 'phone' ? '1' : '2'}` });
});

const FRESH = { headers: { connection: 'close' } } as const;

/** The first and last free day: the owner's example while it is ahead, else eleven days from two days on. */
function freeDays(): { readonly first: string; readonly last: string } {
  const today = dayjs().format('YYYY-MM-DD');
  if (today < '2026-12-23') return { first: '2026-12-24', last: '2027-01-03' };
  const first = dayjs().add(2, 'day');
  return { first: first.format('YYYY-MM-DD'), last: first.add(10, 'day').format('YYYY-MM-DD') };
}

/** A day's toggle in the weeks' header (its spoken name starts with what it shows, "Thu 24 Dec"). */
const dayButton = (page: Page, day: string) =>
  page.getByRole('button', { name: new RegExp(`^${dayjs(day).format('ddd D MMM')}:`) }).first();

/** Phones keep My free dates in a tab of its own; its radio is hidden, so the test presses the label. */
async function pickView(page: Page, phone: boolean, name: 'Calendar' | 'My free dates'): Promise<void> {
  if (!phone) return;
  const views = page.getByRole('radiogroup', { name: 'Availability view' });
  await views.getByText(name, { exact: true }).click();
  await expect(views.getByRole('radio', { name })).toBeChecked();
}

const showPanel = (page: Page, phone: boolean) => pickView(page, phone, 'My free dates');
const showCalendar = (page: Page, phone: boolean) => pickView(page, phone, 'Calendar');

test('marks free days, opens their hunts in the List, and loses booked days', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const phone = testInfo.project.name === 'phone';
  const email = `free-${testInfo.project.name}-${String(Date.now())}@example.org`;
  await acceptInviteAndSignIn(page, invite(email, 'user'), email);
  await expect(page).toHaveURL(/\/account/);

  const { first, last } = freeDays();
  // Deer while deer season runs (to Jan 1 in Zone Green); any animal later in the year.
  const deer = first <= '2026-12-31';
  const animal = deer ? '&animal=Deer' : '';
  await page.goto(`/hunt/georgia?view=calendar&cal=availability&on=${first}${animal}`);
  await expect(page.getByRole('radio', { name: 'Availability' })).toBeChecked();
  await expect(page.getByText('Pick the first and last day you can hunt.')).toBeVisible();

  // First day, then (in the next month if need be) the last.
  await dayButton(page, first).click();
  await expect(
    page.getByText(`Free from ${dayjs(first).format('ddd, MMM D')}. Now pick your last free day.`),
  ).toBeVisible();
  if (first.slice(0, 7) !== last.slice(0, 7)) await page.getByRole('button', { name: 'Next month' }).click();
  await dayButton(page, last).click();
  await expect(dayButton(page, last)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Pick the first and last day you can hunt.')).toBeVisible();

  // The panel's number is the List's.
  await showPanel(page, phone);
  const panel = page.getByRole('complementary', { name: 'My free dates' });
  await expect(panel.getByText('11 days free')).toBeVisible();
  // Every animal's hunts are over a thousand: "1,917".
  const show = panel.getByRole('link', { name: /^Show [1-9][\d,]* hunts?,/ });
  await expect(show).toBeVisible();
  const count = /Show ([\d,]+)/.exec((await show.textContent()) ?? '')?.[1] ?? 'no number';
  await show.click();
  await expect(page).toHaveURL(/view=list/);
  // Without an animal the List goes by area: "153 areas · 1,917 hunts".
  await expect(page.getByText(new RegExp(`^(\\d+ areas? · )?${count} hunts?`)).first()).toBeVisible();
  const back = page.getByRole('link', { name: /^Back to Availability · / });
  await expect(back).toBeVisible();
  await back.click();
  await expect(page.getByRole('radio', { name: 'Availability' })).toBeChecked();

  // A Going hunt on a day in the middle splits the set in two.
  const middle = dayjs(first).add(4, 'day').format('YYYY-MM-DD');
  const search = await page.request.post('/api/hunts/search', {
    ...FRESH,
    data: { season: [2026], start_date: middle, end_date: middle, limit: 1, ...(deer ? { animal: ['Deer'] } : {}) },
  });
  const [hunt] = ((await search.json()) as { hunts: { id: number }[] }).hunts;
  expect(hunt).toBeDefined();
  const going = await page.request.put(`/api/me/marks/${String(hunt?.id)}`, {
    ...FRESH,
    data: { status: 'going', days: [{ from: middle, to: middle }] },
  });
  expect(going.ok(), String(going.status())).toBe(true);

  // A reload keeps the days, now less the booked one.
  await page.reload();
  await showPanel(page, phone);
  await expect(panel.getByText('10 days free · 1 day booked')).toBeVisible();
  await expect(panel.getByRole('link', { name: /^Show / })).toHaveCount(2);
  await showCalendar(page, phone);
  const shown = new URL(page.url()).searchParams.get('on')?.slice(0, 7) ?? first.slice(0, 7);
  const middleMonth = middle.slice(0, 7);
  if (shown < middleMonth) await page.getByRole('button', { name: 'Next month' }).click();
  else if (shown > middleMonth) await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(dayButton(page, middle)).toHaveAttribute('aria-pressed', 'false');
  await expect(dayButton(page, middle)).toHaveAccessibleName(/: booked, /);
  // The design brief's pictures: the free days split by the Going hunt, with My free dates beside them on desktop.
  await page.goto(`/hunt/georgia?view=calendar&cal=availability&on=${first}${animal}`);
  // The number alone where the bar is one day wide on a phone, as when the first free day is a Sunday.
  await expect(page.getByRole('link', { name: /^Free: / }).first()).toContainText(/show the hunts\d+/);
  await page.screenshot({ path: `test-results/calendar-availability-${testInfo.project.name}.png` });
});
