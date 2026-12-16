import { expect, test, type Browser, type Page } from '@playwright/test';
import dayjs from 'dayjs';
import { ADMIN_E2E_URL } from './support/admin-env';
import { acceptInviteAndSignIn, invite } from './support/accounts';

/**
 * Friends against the sign-in e2e server (its own fresh database, so these tests may write).
 * Two hunters, each in their own browser context: one finds the other by email and asks to be
 * friends; the other sees the request on their avatar and accepts it. Then one marks a hunt
 * Going for a day of it, the other sees that on the hunt, is invited to that day and accepts.
 */
test.use({ baseURL: ADMIN_E2E_URL });

/** Each person gets their own client address, so Better Auth's per-address sign-in limit isn't shared. */
function address(project: string, person: number): string {
  return `10.0.2.${String((project === 'phone' ? 10 : 20) + person)}`;
}

test.beforeEach(async ({ context }, testInfo) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': address(testInfo.project.name, 0) });
});

/** A second signed-in hunter in a browser context of their own. */
async function secondHunter(browser: Browser, project: string, email: string): Promise<Page> {
  const context = await browser.newContext({
    baseURL: ADMIN_E2E_URL,
    extraHTTPHeaders: { 'x-forwarded-for': address(project, 1) },
  });
  const page = await context.newPage();
  await acceptInviteAndSignIn(page, invite(email, 'user'), email);
  await expect(page).toHaveURL(/\/account/);
  return page;
}

test('a hunter finds another by email, they become friends, and each sees the other’s marks', async ({
  page,
  browser,
}, testInfo) => {
  // Two hunters, each signing up and in, then requests, marks, an invite and its answer: on desktop
  // this runs close to the default 60 s, so it gets double.
  test.setTimeout(120_000);
  const project = testInfo.project.name;
  const annEmail = `friends-ann-${project}@example.org`;
  const bobEmail = `friends-bob-${project}@example.org`;
  await acceptInviteAndSignIn(page, invite(annEmail, 'user'), annEmail);
  await expect(page).toHaveURL(/\/account/);
  const bob = await secondHunter(browser, project, bobEmail);

  // Ann finds Bob by his exact email and asks.
  await page.goto('/friends');
  await page.getByRole('textbox', { name: 'Email, phone or name' }).fill(bobEmail);
  await page.getByRole('button', { name: 'Search' }).click();
  const found = page.getByRole('list', { name: 'People found' });
  await expect(found.getByText(`friends-bob-${project}`)).toBeVisible();
  await found.getByRole('button', { name: 'Add friend' }).click();
  await expect(found.getByText('Request sent')).toBeVisible();

  // Bob sees the request on his avatar and accepts it on the Friends page.
  await bob.goto('/');
  await bob.getByRole('button', { name: 'Account menu (1 friend request)' }).click();
  await bob.getByRole('menuitem', { name: /Friends/ }).click();
  const requests = bob.getByRole('region', { name: 'Friend requests' });
  await expect(requests.getByText(`friends-ann-${project}`)).toBeVisible();
  await requests.getByRole('button', { name: 'Accept' }).click();
  await expect(bob.getByRole('region', { name: 'Your friends' }).getByText(`friends-ann-${project}`)).toBeVisible();

  await page.reload();
  await expect(page.getByRole('region', { name: 'Your friends' }).getByText(`friends-bob-${project}`)).toBeVisible();
  await page.screenshot({ path: `test-results/friends-${project}.png`, fullPage: true });

  // Ann marks a hunt Going for one of its days; Bob sees her bubble on it, with the day.
  const landId = await landIdOf(page, LAND);
  // Hunts that haven't ended: invites on ended hunts aren't listed. "Today" is Georgia's, as the
  // server reckons it, whatever the time zone of the machine running the tests.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  const list = `/?view=list&when=dates&start_date=${today}&public_land=%5B${String(landId)}%5D`;
  await page.goto(list);
  await page
    .getByRole('button', { name: /^Mark / })
    .first()
    .click();
  await page.getByRole('menuitem', { name: 'Going' }).click();
  await page.getByRole('button', { name: /^Going: / }).click();
  await page.getByRole('menuitem', { name: 'Set my days…' }).click();
  const hunt = await markedHunt(page, landId);
  const day = dayjs(hunt.start_date);
  const dialog = page.getByRole('dialog', { name: /^Your days: / });
  // One day: a tap picks it.
  await dialog.getByRole('button', { name: day.format('D MMMM YYYY'), exact: true }).click();
  await dialog.getByRole('button', { name: 'Save days' }).click();
  await expect(page.getByRole('button', { name: new RegExp(`^Going · ${day.format('MMM D')}: `) })).toBeVisible();

  await bob.goto(list);
  const bubbles = bob.getByRole('button', { name: `1 friend going: friends-ann-${project}.` });
  await expect(bubbles).toBeVisible();
  await bubbles.click();
  await expect(bob.getByText(`friends-ann-${project} · ${day.format('MMM D')}`)).toBeVisible();
  if (project === 'desktop') await bob.screenshot({ path: 'test-results/friend-bubbles-desktop.png' });

  // Ann invites Bob to her day; Bob sees it on his avatar and accepts, and is then going too.
  await page.getByRole('button', { name: new RegExp(`^Going · ${day.format('MMM D')}: `) }).click();
  await page.getByRole('menuitem', { name: 'Invite friends…' }).click();
  const inviteDialog = page.getByRole('dialog', { name: /^Invite friends: / });
  await inviteDialog.getByRole('checkbox', { name: new RegExp(`friends-bob-${project}`) }).check();
  await inviteDialog.getByRole('textbox', { name: 'Note (optional)' }).fill('Meet at the check station');
  await inviteDialog.getByRole('button', { name: 'Invite', exact: true }).click();
  await expect(page.getByText('Invite sent')).toBeVisible();

  await bob.goto('/');
  await bob.getByRole('button', { name: 'Account menu (1 hunt invite)' }).click();
  await bob.getByRole('menuitem', { name: /Friends/ }).click();
  const invites = bob.getByRole('region', { name: 'Hunt invites' });
  const received = invites.getByRole('group', { name: new RegExp(`^friends-ann-${project} invited you`) });
  await expect(received.getByText(day.format('MMM D'), { exact: true })).toBeVisible();
  await expect(received.getByText('“Meet at the check station”')).toBeVisible();
  if (project === 'phone') await bob.screenshot({ path: 'test-results/hunt-invites-phone.png', fullPage: true });
  await received.getByRole('button', { name: 'Accept' }).click();
  await expect(bob.getByText(/marked Going for those days/)).toBeVisible();
  await bob.goto(list);
  await expect(bob.getByRole('button', { name: new RegExp(`^Going · ${day.format('MMM D')}: `) })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('button', { name: `1 friend going: friends-bob-${project}.` })).toBeVisible();
  await page.goto('/friends');
  const sent = page.getByRole('region', { name: 'Hunt invites' });
  await expect(
    sent.getByRole('group', { name: new RegExp(`^You invited friends-bob-${project}`) }).getByText('Accepted'),
  ).toBeVisible();
  await bob.context().close();
});

const LAND = 'Allatoona WMA';

async function landIdOf(page: Page, name: string): Promise<number> {
  const filters = (await (await page.request.get('/api/hunts/filters?season=2026')).json()) as {
    publicLands: { id: number; name: string }[];
  };
  const id = filters.publicLands.find((l) => l.name === name)?.id;
  if (id === undefined) throw new Error(`${name} is not in the seeded data`);
  return id;
}

/** The one hunt the page's user marked, with its dates (from the API). */
async function markedHunt(page: Page, landId: number): Promise<{ id: number; start_date: string }> {
  // The list shows the latest hunt year; so does a search without a season.
  const { marks } = (await (await page.request.get('/api/me/marks')).json()) as { marks: { hunt_id: number }[] };
  const id = marks[0]?.hunt_id;
  const { hunts } = (await (
    await page.request.post('/api/hunts/search', {
      data: { public_land: [String(landId)], limit: 1000 },
    })
  ).json()) as { hunts: { id: number; start_date: string | null }[] };
  const hunt = hunts.find((h) => h.id === id);
  if (!hunt?.start_date) throw new Error('the marked hunt has no dates');
  return { id: hunt.id, start_date: hunt.start_date };
}
