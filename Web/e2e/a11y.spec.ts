import AxeBuilder from '@axe-core/playwright';
import { writeFile } from 'node:fs/promises';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ADMIN_E2E_URL } from './support/admin-env';
import { acceptInviteAndSignIn, fillRegistration, inviteAll, staffSignIn } from './support/accounts';
import { answerLink, putAtStep } from './support/late';
import { couldNotify } from './support/push';
import { tripRequest } from './support/trip-requests';

/**
 * Accessibility checks with axe on the main pages, phone and desktop, light and dark. Unit tests run in jsdom,
 * which can't measure colour, so contrast and other rendered problems are caught here. A "serious" or
 * "critical" finding fails the test; lesser ones are left to review.
 */

/** A seeded public land's id, from the filter options. */
async function landId(request: APIRequestContext, name = 'Allatoona WMA'): Promise<number> {
  const res = await request.get('/api/hunts/filters?season=2026');
  const body = (await res.json()) as { publicLands: { id: number; name: string }[] };
  const land = body.publicLands.find((l) => l.name === name);
  if (!land) throw new Error(`${name} is not in the seeded data`);
  return land.id;
}

interface Problem {
  readonly rule: string;
  readonly impact: string | null | undefined;
  readonly help: string;
  readonly where: string[];
}

async function seriousProblems(page: Page): Promise<Problem[]> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
    .analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => ({
      rule: v.id,
      impact: v.impact,
      help: v.help,
      where: v.nodes
        .slice(0, 5)
        .map((n) => `${n.target.join(' ')}: ${n.failureSummary ?? ''}\n${n.html.slice(0, 300)}`),
    }));
}

/** Fails on any serious problem, writing the whole list beside the test's output for when the message is cut short. */
async function expectNone(found: Record<string, Problem[]>): Promise<void> {
  const serious = Object.fromEntries(Object.entries(found).filter(([, problems]) => problems.length > 0));
  if (Object.keys(serious).length > 0) {
    await writeFile(test.info().outputPath('axe.json'), JSON.stringify(serious, null, 2));
  }
  expect(serious, JSON.stringify(serious, null, 2)).toEqual({});
}

async function expectNoSeriousProblems(page: Page): Promise<void> {
  await expectNone({ [new URL(page.url()).pathname]: await seriousProblems(page) });
}

interface Hunt {
  readonly id: number;
  readonly start_date: string | null;
  readonly end_date: string | null;
}

/**
 * Three hunts at a seeded land for the signed-in checks: the first that hasn't ended, and two whose
 * seasons are open on its first day where there are such, so all three show in the same calendar days.
 */
async function threeHunts(request: APIRequestContext): Promise<[Hunt, Hunt, Hunt]> {
  const res = await request.post('/api/hunts/search', {
    data: { season: ['2026'], public_land: [String(await landId(request))], hide_specialty: true, limit: 1000 },
  });
  const { hunts } = (await res.json()) as { hunts: Hunt[] };
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  const dated = hunts
    .filter((h) => h.start_date !== null && h.end_date !== null)
    .sort((a, b) => (a.start_date ?? '').localeCompare(b.start_date ?? ''));
  const open = dated.filter((h) => (h.end_date ?? '') >= today);
  const pool = open.length >= 3 ? open : dated;
  const [first] = pool;
  if (!first?.start_date) throw new Error('no dated hunts at Allatoona WMA');
  const day = first.start_date;
  const rest = pool.filter((h) => h !== first);
  const overlapping = rest.filter((h) => (h.start_date ?? '') <= day && (h.end_date ?? '') >= day);
  const [second, third] = [...overlapping, ...rest.filter((h) => !overlapping.includes(h))];
  if (!second || !third) throw new Error('fewer than three dated hunts at Allatoona WMA');
  return [first, second, third];
}

async function markHunt(request: APIRequestContext, hunt: Hunt, status: 'going' | 'interested'): Promise<void> {
  expect((await request.put(`/api/me/marks/${String(hunt.id)}`, { data: { status } })).ok()).toBe(true);
}

async function userIdOf(request: APIRequestContext, email: string): Promise<string> {
  const res = await request.post('/api/me/friends/search', { data: { query: email } });
  const { results } = (await res.json()) as { results: { id: string }[] };
  const [found] = results;
  if (!found) throw new Error(`${email} not found`);
  return found.id;
}

/** Each test's people get their own client address, so Better Auth's per-address sign-in limit isn't shared. */
function address(project: string, colorScheme: string, person: number): string {
  return `10.0.3.${String((project === 'phone' ? 30 : 60) + (colorScheme === 'dark' ? 10 : 0) + person)}`;
}

test('with reduced motion, a colour changes at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/hunt/georgia?view=list&when=any&animal=%5B%22Turkey%22%5D');
  const button = page.getByRole('button', { name: 'Export or ask AI' });
  await expect(button).toBeVisible();
  // All in one task, so no frame is drawn between the change and the reading.
  const colour = await button.evaluate((el) => {
    getComputedStyle(el).getPropertyValue('color');
    el.style.color = 'rgb(1, 2, 3)';
    return getComputedStyle(el).color;
  });
  expect(colour).toBe('rgb(1, 2, 3)');
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} mode`, () => {
    // Mantine ends its transitions at once with reduced motion, so axe never reads a colour mid-fade.
    test.use({ colorScheme, reducedMotion: 'reduce' });

    test('search results', async ({ page }) => {
      await page.goto('/hunt/georgia?view=list&when=any&animal=%5B%22Deer%22%5D');
      await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
      await expectNoSeriousProblems(page);
      // Over 500 hunts: the panel in connected mode, then spreadsheet mode with its "narrow the search" note.
      await page.goto('/hunt/georgia?view=list&when=any&animal=%5B%22Deer%22%2C%22Bear%22%2C%22Turkey%22%5D');
      await page.getByRole('button', { name: 'Export or ask AI' }).click();
      await page.getByRole('menuitem', { name: 'Ask an AI about these hunts' }).click();
      await expect(page.getByRole('dialog').getByText('Is your assistant connected to this site?')).toBeVisible();
      await expectNoSeriousProblems(page);
      await page.getByRole('dialog').getByText('No, or not sure').click();
      await expect(page.getByRole('dialog').getByText(/Narrow the search first/)).toBeVisible();
      await expectNoSeriousProblems(page);
    });

    test('AI assistant guide', async ({ page }) => {
      await page.goto('/ai-assistant');
      await expect(
        page.getByRole('heading', { level: 1, name: 'Plan your season with an AI assistant' }),
      ).toBeVisible();
      await expectNoSeriousProblems(page);
    });

    test('Help, with a question open', async ({ page }) => {
      await page.goto('/help#faq-quota-hunts');
      await expect(page.getByText('They are hidden unless you ask for them.')).toBeVisible();
      await expectNoSeriousProblems(page);
    });

    test('About, Privacy and Terms', async ({ page }) => {
      for (const [path, name] of [
        ['/about', 'About this site'],
        ['/privacy', 'Privacy'],
        ['/terms', 'Terms'],
      ] as const) {
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
        await expectNoSeriousProblems(page);
      }
    });

    test('statewide hunts', async ({ page }) => {
      await page.goto('/hunt/georgia?view=list&scope=statewide&when=any');
      await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
      await expectNoSeriousProblems(page);
    });

    test('calendar', async ({ page }) => {
      await page.goto('/hunt/georgia?view=calendar&on=2026-09-10&when=any');
      await expect(page.getByRole('group', { name: 'Months' })).toBeVisible();
      await expect(page.getByRole('button', { name: /^Sep, September 2026/ })).toBeVisible();
      await expectNoSeriousProblems(page);
    });

    test('harvest results', async ({ page }) => {
      await page.goto('/hunt/georgia/harvest');
      await expect(page.getByText(/results? in 2025–2026$/)).toBeVisible();
      await expectNoSeriousProblems(page);
    });

    test('area page', async ({ page, request }) => {
      await page.goto(`/hunt/georgia/area/${String(await landId(request))}?season=2026`);
      await expect(page.getByRole('heading', { level: 1, name: 'Allatoona WMA' })).toBeVisible();
      await expectNoSeriousProblems(page);
    });

    test.describe('sign-in pages', () => {
      // The staff server has sign-in on; the public one has it off.
      test.use({ baseURL: ADMIN_E2E_URL });

      test('sign in', async ({ page }) => {
        await page.goto('/login');
        await expect(page.getByRole('main')).toBeVisible();
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await expectNoSeriousProblems(page);
      });

      test('register, then "Check your email"', async ({ page, context }, testInfo) => {
        await context.setExtraHTTPHeaders({ 'x-forwarded-for': address(testInfo.project.name, colorScheme, 9) });
        await page.goto('/register');
        await expect(page.getByRole('heading', { level: 1, name: 'Create an account' })).toBeVisible();
        await expectNoSeriousProblems(page);
        await fillRegistration(page, 'Ana', `a11y-new-${testInfo.project.name}-${colorScheme}@example.org`);
        await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
        await expectNoSeriousProblems(page);
      });

      test('search with the Sign in button', async ({ page }) => {
        await page.goto('/hunt/georgia?view=list&when=any&animal=%5B%22Turkey%22%5D');
        await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible();
        await expect(page.getByText(/hunts? in 2026–2027$/)).toBeVisible();
        await expectNoSeriousProblems(page);
      });
    });

    test.describe('signed in', () => {
      test.use({ baseURL: ADMIN_E2E_URL });

      test('calendar with marks and a friend, account and friends pages', async ({ page, browser }, testInfo) => {
        // Two accounts, a friendship and four marks before the first check.
        test.setTimeout(240_000);
        const project = testInfo.project.name;
        const who = `${project}-${colorScheme}`;
        const annEmail = `a11y-ann-${who}@example.org`;
        const bobEmail = `a11y-bob-${who}@example.org`;
        const [annLink, bobLink] = inviteAll([annEmail, bobEmail], 'user');
        if (!annLink || !bobLink) throw new Error('missing invitation links');

        await page.context().setExtraHTTPHeaders({ 'x-forwarded-for': address(project, colorScheme, 0) });
        await acceptInviteAndSignIn(page, annLink, annEmail);
        await expect(page).toHaveURL(/\/account/);
        const bobContext = await browser.newContext({
          baseURL: ADMIN_E2E_URL,
          colorScheme,
          extraHTTPHeaders: { 'x-forwarded-for': address(project, colorScheme, 1) },
        });
        const bob = await bobContext.newPage();
        await acceptInviteAndSignIn(bob, bobLink, bobEmail);
        await expect(bob).toHaveURL(/\/account/);

        // Ann asks Bob to be friends; Bob accepts.
        const bobId = await userIdOf(page.request, bobEmail);
        expect((await page.request.post('/api/me/friends/requests', { data: { user_id: bobId } })).ok()).toBe(true);
        const annId = await userIdOf(bob.request, annEmail);
        // A body-less POST reads as a form post to the CSRF check, which wants the page's origin, as a browser sends.
        const accept = await bob.request.post(`/api/me/friends/requests/${annId}/accept`, {
          headers: { origin: new URL(ADMIN_E2E_URL).origin },
        });
        expect(accept.ok(), String(accept.status())).toBe(true);

        // Ann: Going and Interested. Bob: Going on Ann's Going hunt (her companion) and on one she hasn't
        // marked (his hunt on her calendar).
        const [going, interested, bobsHunt] = await threeHunts(page.request);
        await markHunt(page.request, going, 'going');
        await markHunt(page.request, interested, 'interested');
        await markHunt(bob.request, going, 'going');
        await markHunt(bob.request, bobsHunt, 'going');
        const on = going.start_date ?? '';

        const found: Record<string, Problem[]> = {};
        await page.goto(`/hunt/georgia?view=calendar&on=${on}&when=any`);
        await expect(page.getByRole('group', { name: 'Months' })).toBeVisible();
        await expect(page.getByRole('button', { name: /you're going; friends: a11y-bob-/ }).first()).toBeVisible();
        found['All hunts'] = await seriousProblems(page);

        for (const period of ['month', 'week'] as const) {
          await page.goto(`/hunt/georgia?view=calendar&cal=mine&period=${period}&on=${on}`);
          await expect(page.getByRole('button', { name: /^Change days: / }).first()).toBeVisible();
          found[`My hunts (${period})`] = await seriousProblems(page);
        }

        // Availability: eleven free days from two days on (Ann's Going hunt books them: its card shows), and
        // eleven after that hunt ends (a free bar); then a first day picked, waiting for its last.
        const ahead = (from: number, days: number): string =>
          new Date(from + days * 86_400_000).toISOString().slice(0, 10);
        const after = Date.parse(going.end_date ?? ahead(Date.now(), 30));
        const free = await page.request.patch('/api/me/free-days', {
          data: {
            add: [
              { from: ahead(Date.now(), 2), to: ahead(Date.now(), 12) },
              { from: ahead(after, 1), to: ahead(after, 11) },
            ],
          },
        });
        expect(free.ok(), String(free.status())).toBe(true);
        await page.goto(`/hunt/georgia?view=calendar&cal=availability&on=${ahead(after, 1)}`);
        await expect(page.getByRole('link', { name: /^Free: / }).first()).toBeVisible();
        found.Availability = await seriousProblems(page);
        await page
          .getByRole('button', { name: /: not marked$/ })
          .last()
          .click();
        await expect(page.getByText(/^Free from .+\. Now pick your last free day\.$/)).toBeVisible();
        found['Availability (first day picked)'] = await seriousProblems(page);
        await page.keyboard.press('Escape');
        if (project === 'phone') {
          const views = page.getByRole('radiogroup', { name: 'Availability view' });
          await views.getByText('My free dates', { exact: true }).click();
        }
        await expect(page.getByRole('complementary', { name: 'My free dates' })).toBeVisible();
        found['My free dates'] = await seriousProblems(page);

        await couldNotify(page.context());
        await page.goto('/account');
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await expect(page.getByRole('region', { name: 'Notifications' })).toContainText('Someone overdue');
        found.Account = await seriousProblems(page);
        const fromPhone = page.getByRole('region', { name: 'Home safe from your phone' });
        await fromPhone.getByRole('button', { name: 'Set it up' }).click();
        const homeKey = fromPhone.getByText(/^Bearer gahome_/);
        await expect(homeKey).toBeVisible();
        const phoneKey = (await homeKey.textContent()) ?? '';
        found['Home safe from your phone'] = await seriousProblems(page);

        await page.goto('/friends');
        await expect(page.getByRole('region', { name: 'Your friends' }).getByText(`a11y-bob-${who}`)).toBeVisible();
        found.Friends = await seriousProblems(page);

        // Trips: New trip opened from Ann's Going hunt; then a trip (made through the API, so its dates don't hang on
        // the hunt's), its pin placer and pin sheet, and the list.
        await page.goto(`/trips/new?hunt=${String(going.id)}`);
        await expect(page.getByRole('heading', { name: 'What’s in this trip?' })).toBeVisible();
        await expect(page.getByRole('group', { name: 'Hunts you’re going on' })).toBeVisible();
        found['New trip'] = await seriousProblems(page);
        const made = await tripRequest(page).post('/api/trips', {
          data: { name: 'Lake weekend', from: ahead(Date.now(), 2), to: ahead(Date.now(), 4), hunts: [] },
        });
        expect(made.ok(), String(made.status())).toBe(true);
        const { trip } = (await made.json()) as { trip: { id: number } };
        await page.goto(`/trips/${String(trip.id)}`);
        await expect(page.getByRole('button', { name: 'Add a pin' })).toBeVisible();
        found.Trip = await seriousProblems(page);
        await page.getByRole('button', { name: 'Add a pin' }).click();
        await expect(page.getByRole('button', { name: 'Put it here' })).toBeEnabled();
        found['Pin placer'] = await seriousProblems(page);
        await page.getByRole('button', { name: 'Put it here' }).click();
        await expect(page.getByRole('dialog', { name: 'New pin' })).toBeVisible();
        found['New pin'] = await seriousProblems(page);

        // The People tab with its sheets; then Ann invites Bob, and Bob's page to answer.
        await page.goto(`/trips/${String(trip.id)}`);
        await page.getByRole('tab', { name: 'People' }).click();
        await page.getByRole('button', { name: 'Your dates' }).click();
        await expect(page.getByRole('dialog', { name: 'Your dates' })).toBeVisible();
        found['Your dates'] = await seriousProblems(page);
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: 'Invite friends' }).click();
        const sheet = page.getByRole('dialog', { name: 'Invite friends' });
        await sheet.getByRole('checkbox', { name: `a11y-bob-${who}` }).check();
        found['Invite friends'] = await seriousProblems(page);
        await sheet.getByRole('button', { name: 'Send invite' }).click();
        await expect(sheet).toBeHidden();
        await expect(page.getByText('No answer yet')).toBeVisible();
        found['Trip people'] = await seriousProblems(page);
        await bob.goto(`/trips/${String(trip.id)}`);
        await expect(bob.getByRole('button', { name: 'Join the trip' })).toBeVisible();
        found['Trip invite'] = await seriousProblems(bob);
        await page.goto('/trips');
        await expect(page.getByRole('heading', { name: 'Coming up' }).or(page.getByText('Past trips'))).toBeVisible();
        found.Trips = await seriousProblems(page);

        // A trip that is on (or starts tomorrow, by Georgia's clock): checking in, Right now, the log, and the strip.
        const started = await tripRequest(page).post('/api/trips', {
          data: { name: 'On now', from: ahead(Date.now(), 0), to: ahead(Date.now(), 1), hunts: [] },
        });
        expect(started.ok(), String(started.status())).toBe(true);
        const { trip: now } = (await started.json()) as { trip: { id: number } };
        await page.goto(`/trips/${String(now.id)}`);
        await expect(page.getByRole('region', { name: /^Hear about it on this/ })).toBeVisible();
        found['Notifications card'] = await seriousProblems(page);
        await page.getByRole('button', { name: 'Check in' }).click();
        const checkIn = page.getByRole('dialog', { name: 'Check in' });
        await checkIn.getByText('Arrived', { exact: true }).click();
        await checkIn.getByRole('textbox', { name: 'Say where' }).fill('The boat ramp');
        await checkIn.getByText('Right here', { exact: true }).click();
        found['Check in'] = await seriousProblems(page);
        await checkIn.getByRole('button', { name: 'Check in' }).click();
        await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
        await expect(page.getByRole('region', { name: 'Right now' })).toContainText('At The boat ramp');
        found['Right now'] = await seriousProblems(page);
        await page.getByRole('tab', { name: 'Messages' }).click();
        await expect(page.getByText('has arrived at The boat ramp')).toBeVisible();
        found.Messages = await seriousProblems(page);
        await page.goto('/trips');
        await expect(page.getByRole('region', { name: 'Your trip now' })).toContainText('at The boat ramp');
        found['Trip strip'] = await seriousProblems(page);

        // The signal goes while the sheet is open: the check-in waits on the phone.
        await page.goto(`/trips/${String(now.id)}`);
        await page.getByRole('button', { name: 'Check in' }).click();
        await checkIn.getByText('Arrived', { exact: true }).click();
        await checkIn.getByRole('textbox', { name: 'Say where' }).fill('The boat ramp');
        await page.context().setOffline(true);
        await expect(checkIn.getByText(/^Signal is weak here\./)).toBeVisible();
        found['Check in, no signal'] = await seriousProblems(page);
        await checkIn.getByRole('button', { name: 'Check in' }).click();
        const waiting = page.getByRole('region', { name: 'Waiting for signal' });
        await expect(waiting).toBeVisible();
        found['Waiting for signal'] = await seriousProblems(page);
        await page.context().setOffline(false);
        await expect(waiting).toBeHidden({ timeout: 45_000 });

        // Ann misses the time: the question, the page its email opens, and what Bob gets once the others are told.
        const nowPath = `/api/trips/${String(now.id)}`;
        expect((await tripRequest(page).post(`${nowPath}/invites`, { data: { user_ids: [bobId] } })).ok()).toBe(true);
        expect((await tripRequest(bob).put(`${nowPath}/me`, { data: { status: 'going' } })).ok()).toBe(true);
        const contact = { status: 'going', phone: '404 555 0142', vehicle: 'White Ford F-150', tag: 'ABC 1234' };
        expect((await tripRequest(page).put(`${nowPath}/me`, { data: contact })).ok()).toBe(true);
        putAtStep(now.id, annId, 1);
        await page.goto(`/trips/${String(now.id)}`);
        await expect(page.getByRole('region', { name: 'Are you back?' })).toBeVisible();
        found['Are you back?'] = await seriousProblems(page);
        await page.getByRole('tab', { name: 'People' }).click();
        await page.getByRole('button', { name: /^Change what the others see/ }).click();
        await expect(page.getByRole('dialog', { name: 'If you’re overdue' })).toBeVisible();
        found['If you’re overdue'] = await seriousProblems(page);
        await page.goto(answerLink(now.id, annId));
        await expect(page.getByRole('button', { name: '1 more hour' })).toBeVisible();
        found['Answer page'] = await seriousProblems(page);
        putAtStep(now.id, annId, 3);
        await bob.goto(`/trips/${String(now.id)}`);
        await expect(bob.getByRole('region', { name: /is 3 hours overdue$/ })).toBeVisible();
        found['3 hours overdue'] = await seriousProblems(bob);
        await bob.getByRole('button', { name: /^I’ve heard from/ }).click();
        await expect(bob.getByRole('dialog', { name: /^You’ve heard from/ })).toBeVisible();
        found['You’ve heard from'] = await seriousProblems(bob);

        // Someone at home follows Ann by a private link: Share, the link, the page it opens, and the list.
        await page.goto(`/trips/${String(now.id)}`);
        await page.getByRole('button', { name: 'Share' }).click();
        const share = page.getByRole('dialog', { name: 'Let someone follow you' });
        await share.getByRole('textbox', { name: 'Who is it for?' }).fill('Mom');
        found.Share = await seriousProblems(page);
        await share.getByRole('button', { name: 'Make the link' }).click();
        const linkSheet = page.getByRole('dialog', { name: 'Mom can follow you' });
        const link = await linkSheet.getByRole('textbox', { name: 'The link' }).inputValue();
        found['The link'] = await seriousProblems(page);
        await linkSheet.getByRole('button', { name: 'Done' }).click();
        await page.getByRole('tab', { name: 'People' }).click();
        await expect(page.getByRole('button', { name: 'More for Mom' })).toBeVisible();
        found.Followers = await seriousProblems(page);
        await bob.goto(link);
        await expect(bob.getByRole('region', { name: 'What to do' })).toBeVisible();
        found['Follow page, overdue'] = await seriousProblems(bob);
        const back = {
          client_id: `back-${project}-${colorScheme}-${String(Date.now())}`,
          what: 'home',
          at: new Date().toISOString(),
        };
        const answered = await tripRequest(page).post(`${nowPath}/check-ins`, { data: back });
        expect(answered.ok(), await answered.text()).toBe(true);
        await bob.reload();
        await expect(bob.getByRole('region', { name: /is home safe$/ })).toBeVisible();
        found['Follow page, home'] = await seriousProblems(bob);

        // Ann goes out again, and this time her phone says that it got home.
        const again = {
          client_id: `again-${project}-${colorScheme}-${String(Date.now())}`,
          what: 'arrived',
          where: { words: 'The creek' },
        };
        const out = await tripRequest(page).post(`${nowPath}/check-ins`, {
          data: { ...again, at: new Date().toISOString() },
        });
        expect(out.ok(), await out.text()).toBe(true);
        const called = await page.request.post('/api/trips/home-shortcut', { headers: { authorization: phoneKey } });
        expect(called.ok(), await called.text()).toBe(true);
        await page.goto(`/trips/${String(now.id)}`);
        await expect(page.getByRole('region', { name: /Not home\?$/ })).toBeVisible();
        found['The phone got home'] = await seriousProblems(page);
        await bobContext.close();

        await expectNone(found);
      });

      test('staff pages', async ({ page, context }, testInfo) => {
        // Setting up the authenticator app and signing in again with a code.
        test.setTimeout(180_000);
        const project = testInfo.project.name;
        await context.setExtraHTTPHeaders({ 'x-forwarded-for': address(project, colorScheme, 2) });
        await staffSignIn(page, context, `a11y-staff-${project}-${colorScheme}@example.org`, '/admin/hunts');

        const found: Record<string, Problem[]> = {};
        await expect(page.getByRole('heading', { name: 'Hunts', level: 1 })).toBeVisible();
        await expect(page.getByRole('table').first()).toBeVisible();
        found.Hunts = await seriousProblems(page);

        await page.goto('/admin/audit');
        await expect(page.getByRole('heading', { name: 'Change history', level: 1 })).toBeVisible();
        await expect(page.getByRole('table').first()).toBeVisible();
        found['Change history'] = await seriousProblems(page);

        await page.goto('/admin/public-lands');
        await expect(page.getByRole('heading', { name: 'Public lands', level: 1 })).toBeVisible();
        await expect(page.getByRole('table').first()).toBeVisible();
        found['Public lands'] = await seriousProblems(page);

        await page.goto('/admin/data/antlers/edit');
        await expect(page.getByRole('heading', { name: 'Edit: Trophy antler records', level: 1 })).toBeVisible();
        await expect(page.getByRole('table').first()).toBeVisible();
        found['Trophy list form'] = await seriousProblems(page);

        await expectNone(found);
      });
    });
  });
}
