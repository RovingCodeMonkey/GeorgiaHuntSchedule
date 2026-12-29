import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { summaryPdf } from '../../API/test/helpers/bear-pdf';
import { miniBooklet } from '../../API/test/helpers/booklet-pdf';
import { ADMIN_E2E_URL } from './support/admin-env';
import { acceptInviteAndSignIn, invite, staffSignIn } from './support/accounts';

/**
 * Staff flows against the admin e2e server: a fresh database of its own (see playwright.config.ts),
 * so these tests may write. Each project (phone, desktop) uses its own accounts.
 */
test.use({ baseURL: ADMIN_E2E_URL });

/**
 * Each test is its own client address, so Better Auth's per-address sign-in limits (5 a minute)
 * apply per test as they would per person, instead of to every test at once.
 */
test.beforeEach(async ({ context }, testInfo) => {
  let hash = 7;
  for (let i = 0; i < testInfo.testId.length; i++) hash = (hash * 31 + testInfo.testId.charCodeAt(i)) % 250;
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `10.0.0.${String(hash + 1)}` });
});

interface HuntRow {
  readonly id: number;
  readonly location_name: string;
  readonly animal: string;
  readonly weapon_type: string;
  readonly start_date: string | null;
  readonly origin: string;
}

test('staff import a booklet in the background: refused by the checks, then forced', async ({
  page,
  context,
}, testInfo) => {
  const phone = (page.viewportSize()?.width ?? 1440) < 1200;
  // Each project its own hunt year, long before those the other tests search.
  const year = phone ? 2001 : 2002;
  const file = `booklet-${testInfo.project.name}.pdf`;
  await staffSignIn(page, context, `import-${testInfo.project.name}@example.org`, '/admin/imports');
  await expect(page.getByRole('heading', { name: 'Booklet imports', level: 1 })).toBeVisible();
  await page
    .locator('form input[type="file"]')
    .setInputFiles({ name: file, mimeType: 'application/pdf', buffer: Buffer.from(await miniBooklet()) });
  await page.getByRole('textbox', { name: 'Hunt year' }).fill(String(year));
  await page.getByRole('button', { name: 'Import', exact: true }).click();

  // One small area is no whole booklet, so nothing is stored. A job starts a thread of its own, which takes seconds.
  const jobs = page.getByRole('article', { name: `Import of ${file}` });
  await expect(jobs.getByText('Verification failed, so the booklet was not imported')).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole('cell', { name: file, exact: true })).toHaveCount(0);

  await page.getByRole('checkbox', { name: /^Import even if verification fails/ }).check();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  // Leaving the page stops nothing.
  await expect(jobs).toHaveCount(2);
  await page.goto('/admin/audit');
  await page.goto('/admin/imports');
  await expect(jobs.getByText(`Booklet ${String(year)}–${String(year + 1)} imported`)).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole('cell', { name: file, exact: true })).toBeVisible(); // the history
  if (!phone) await page.screenshot({ path: 'test-results/admin-imports-desktop.png', fullPage: true });

  const link = await jobs.getByRole('link', { name: 'Download the rows (CSV)' }).getAttribute('href');
  const rows = await page.request.get(link ?? '', { headers: { connection: 'close' } });
  expect(rows.headers()['content-disposition']).toContain(`${file.replace('.pdf', '')}-output.csv`);
  expect(await rows.text()).toContain('Sample Creek WMA');
});

test('staff hide a guessed published outline, and restore it', async ({ page, context, request }, testInfo) => {
  const phone = (page.viewportSize()?.width ?? 1440) < 1200;
  // Each project its own area: both write to the same database. The owner's file spells them with
  // non-breaking spaces, so match loosely.
  const land = phone ? /^Oconee WMA— Dan\s+Denton Waterfowl Area$/ : /^Oconee WMA—Rock\s+Hawk Trails & Effigy$/;
  await staffSignIn(
    page,
    context,
    `outline-${testInfo.project.name}@example.org`,
    '/admin/public-lands?outline=guessed',
  );
  await expect(page.getByRole('heading', { name: 'Public lands', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: land }).click();

  const row = page.getByRole('row', { name: /Published outline \(Georgia DNR hunting map\)/ });
  await expect(row.getByText('Guessed: please check')).toBeVisible();
  await expect(row.getByText(/It shows all of Oconee WMA/)).toBeVisible();
  if (!phone) {
    await expect(page.locator('[data-map-idle="true"]')).toBeVisible({ timeout: 30_000 }); // lazy map + WebGL
    await page.screenshot({ path: 'test-results/admin-land-outline-desktop.png', fullPage: true });
  }
  const id = /\/admin\/public-lands\/(\d+)/.exec(page.url())?.[1] ?? '0';
  // `connection: close`: a reused idle keep-alive socket was reset by the server (as in the data sources tests).
  const outlineShapes = async (): Promise<number> =>
    (
      (await (await request.get(`/api/public-lands/${id}`, { headers: { connection: 'close' } })).json()) as {
        outline: unknown[];
      }
    ).outline.length;
  expect(await outlineShapes()).toBe(1);

  await row.getByRole('button', { name: 'Remove' }).click();
  await page
    .getByRole('dialog', { name: 'Hide the published outline?' })
    .getByRole('button', { name: 'Hide outline' })
    .click();
  await expect(page.getByText(/Staff removed the Georgia DNR hunting map outline/)).toBeVisible();
  expect(await outlineShapes()).toBe(0);

  await page.getByRole('button', { name: 'Restore published outline' }).click();
  await expect(row.getByText('Guessed: please check')).toBeVisible();
  expect(await outlineShapes()).toBe(1);
});

test('staff restore a seeded load of WMA hunt summaries, preview it and apply it', async ({
  page,
  context,
}, testInfo) => {
  const phone = (page.viewportSize()?.width ?? 1440) < 1200;
  // Each project its own season: both write to the same database.
  const season = phone ? '2019–20' : '2020–21';
  await staffSignIn(page, context, `data-${testInfo.project.name}@example.org`, '/admin/data');
  await expect(page.getByRole('heading', { name: 'Data sources', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'WMA hunt summaries' }).click();

  // The seed files were applied at start-up; restoring one stages the same data again.
  await page.getByRole('row').filter({ hasText: season }).first().getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByRole('heading', { name: `WMA hunt summaries, ${season}`, level: 1 })).toBeVisible();
  await expect(page.getByText('Waiting for review')).toBeVisible();
  const changes = page.getByRole('group', { name: 'Changes' });
  await expect(changes.getByText('0 added')).toBeVisible();
  await expect(changes.getByText('0 changed')).toBeVisible();
  await expect(changes.getByText('0 removed')).toBeVisible();
  if (!phone) await page.screenshot({ path: 'test-results/admin-data-load-desktop.png', fullPage: true });

  const id = /\/admin\/data\/loads\/(\d+)/.exec(page.url())?.[1] ?? '0';
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByRole('button', { name: 'Apply' })).toBeHidden();
  const load = (await (await page.request.get(`/api/admin/data/loads/${id}`)).json()) as {
    status: string;
    origin: string;
  };
  expect(load).toMatchObject({ status: 'applied', origin: 'restore' });
});

test('staff add a county to the CWD area, see the notice on its deer hunts, and restore the earlier list', async ({
  page,
  context,
}, testInfo) => {
  const phone = (page.viewportSize()?.width ?? 1440) < 1200;
  // Each project its own county and land: both write to the same database.
  const [county, land] = phone ? ['Bartow', 'Allatoona WMA'] : ['Murray', 'Cohutta WMA'];
  const cwdOnDeerHunts = async (): Promise<boolean[]> => {
    const res = await page.request.post('/api/hunts/search', {
      data: { season: ['2026'], location_name: [land], animal: ['Deer'], limit: 100 },
      // A fresh connection: an idle kept-alive one can be closed by the server as it is reused.
      headers: { connection: 'close' },
    });
    const { hunts } = (await res.json()) as { hunts: { notices: { kind: string }[] }[] };
    expect(hunts.length).toBeGreaterThan(0);
    return [...new Set(hunts.map((h) => h.notices.some((n) => n.kind === 'cwd')))];
  };
  expect(await cwdOnDeerHunts()).toEqual([false]);

  await staffSignIn(page, context, `cwd-${testInfo.project.name}@example.org`, '/admin/data');
  await page.getByRole('link', { name: 'CWD Management Area' }).click();
  await page.getByRole('link', { name: 'Edit the list' }).click();
  await expect(page.getByText('Counties (6)')).toBeVisible();
  await page.getByRole('combobox', { name: 'Add a county' }).fill(county);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByLabel(`${county}: since`).fill('2026-12-05');
  await expect(page.getByText(`+ ${county}`)).toBeVisible();
  await page.getByRole('button', { name: 'Preview changes' }).click();

  await expect(page.getByRole('heading', { name: 'CWD Management Area', level: 1 })).toBeVisible();
  const changes = page.getByRole('group', { name: 'Changes' });
  await expect(changes.getByText('1 added')).toBeVisible();
  await expect(page.getByText(land).first()).toBeVisible(); // the county's public lands
  await expect(page.getByText(/^Deer hunts gaining the notice/)).toBeVisible();
  if (!phone) await page.screenshot({ path: 'test-results/admin-cwd-preview-desktop.png', fullPage: true });
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByRole('button', { name: 'Apply' })).toBeHidden();
  expect(await cwdOnDeerHunts()).toEqual([true]);

  // Restore the list in use before this change: the newest replaced load.
  await page.getByRole('link', { name: 'All CWD Management Area loads' }).click();
  await page.getByRole('row').filter({ hasText: 'Replaced' }).first().getByRole('button', { name: 'Restore' }).click();
  await expect(changes.getByText('1 removed')).toBeVisible();
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByRole('button', { name: 'Apply' })).toBeHidden();
  expect(await cwdOnDeerHunts()).toEqual([false]);
});

test('staff mark a land as having feral hogs, find its hog hunts in the search, and undo it', async ({
  page,
  context,
}, testInfo) => {
  const phone = (page.viewportSize()?.width ?? 1440) < 1200;
  // Each project its own land: both write to the same database. Neither has hogs in the seed.
  const land = phone ? 'Keg Creek WMA' : 'Walton WMA';
  const filters = (await (await page.request.get('/api/hunts/filters?season=2026')).json()) as {
    publicLands: { id: number; name: string }[];
  };
  const id = filters.publicLands.find((l) => l.name === land)?.id ?? 0;
  expect(id).toBeGreaterThan(0);
  const hogHunts = async (): Promise<{ hog_rule: { seasons: unknown[] } | null }[]> => {
    const res = await page.request.post('/api/hunts/search', {
      data: { season: ['2026'], public_land: [String(id)], animal: ['Feral Hog'], limit: 100 },
      headers: { connection: 'close' },
    });
    return ((await res.json()) as { hunts: { hog_rule: { seasons: unknown[] } | null }[] }).hunts;
  };
  expect(await hogHunts()).toEqual([]);

  await staffSignIn(page, context, `hogs-${testInfo.project.name}@example.org`, `/admin/public-lands/${String(id)}`);
  const section = page.getByRole('region', { name: 'Feral hogs' });
  const whole = section.getByRole('group', { name: 'Whole land' });
  await expect(whole.getByText('Unknown: no hog hunts · 0 hog hunts')).toBeVisible();
  await whole.getByText('Has hogs', { exact: true }).click();
  await whole.getByLabel('Note').fill('Seen on trail cameras');
  await expect(section.getByRole('status')).toHaveText(/^Adds \d+ hog hunts in the latest season$/);
  if (!phone) await page.screenshot({ path: 'test-results/admin-land-feral-hogs-desktop.png', fullPage: true });
  await section.getByRole('button', { name: 'Save feral hogs' }).click();
  await expect(whole.getByText(/^Has hogs \(staff\) · \d+ hog hunts$/)).toBeVisible();

  // Retried: on Windows the server has reset this request's socket once, right after the save.
  await expect(async () => {
    const made = await hogHunts();
    expect(made.length).toBeGreaterThan(0);
    expect(made.every((h) => (h.hog_rule?.seasons.length ?? 0) > 0)).toBe(true);
  }).toPass({ timeout: 15_000 });

  // The public search lists them only with Feral Hog picked; each card names the seasons it follows.
  await page.goto(`/hunt/georgia?view=list&when=any&public_land=%5B${String(id)}%5D&animal=%5B%22Feral+Hog%22%5D`);
  await expect(page.getByText(/^During .+ seasons?$/).first()).toBeVisible();

  // Back to the evidence (none): the hog hunts go.
  await page.goto(`/admin/public-lands/${String(id)}`);
  await whole.getByText('Use the evidence', { exact: true }).click();
  await expect(section.getByRole('status')).toHaveText(/^Removes \d+ hog hunts$/);
  await section.getByRole('button', { name: 'Save feral hogs' }).click();
  await expect(whole.getByText('Unknown: no hog hunts · 0 hog hunts')).toBeVisible();
  await expect(async () => {
    expect(await hogHunts()).toEqual([]);
  }).toPass({ timeout: 15_000 });
});

test('staff remove a land’s New flag, and restore it', async ({ page, context }, testInfo) => {
  const phone = (page.viewportSize()?.width ?? 1440) < 1200;
  // Each project its own land: both write to the same database. Both are New in 2026.
  const land = phone ? 'Rayonier Corridor Lands WMA' : 'Upatoi Natural Area';
  const flagged = async (): Promise<number> => {
    const res = await page.request.post('/api/hunts/search', {
      data: { season: ['2026'], location_name: [land], land_change: ['new'], limit: 1 },
      headers: { connection: 'close' },
    });
    return ((await res.json()) as { total: number }).total;
  };
  expect(await flagged()).toBeGreaterThan(0);

  await staffSignIn(page, context, `flags-${testInfo.project.name}@example.org`, '/admin/public-lands/changes');
  await expect(page.getByRole('heading', { name: 'New and expanded land' })).toBeVisible();
  const remove = page.getByRole('button', { name: `Remove ${land}'s flag` });
  await expect(remove).toBeVisible();
  if (!phone) await page.screenshot({ path: 'test-results/admin-land-changes-desktop.png', fullPage: true });
  await remove.click();
  await page.getByRole('button', { name: 'Remove flag' }).click();
  const restore = page.getByRole('button', { name: `Restore ${land}'s flag` });
  await expect(restore).toBeVisible();
  await expect(async () => {
    expect(await flagged()).toBe(0);
  }).toPass({ timeout: 15_000 });

  await restore.click();
  await expect(page.getByRole('button', { name: `Remove ${land}'s flag` })).toBeVisible();
  await expect(async () => {
    expect(await flagged()).toBeGreaterThan(0);
  }).toPass({ timeout: 15_000 });
});

test('staff upload a rut map as a CSV, see its preview, and discard it', async ({ page, context }, testInfo) => {
  const phone = (page.viewportSize()?.width ?? 1440) < 1200;
  // The committed map as a CSV, one county moved (each project its own), M/D weeks and yes/no flags.
  const map = JSON.parse(await readFile(new URL('../../API/seed/rut-ga.json', import.meta.url), 'utf8')) as {
    counties: { county: string; peak_start: string; low_sample: boolean }[];
  };
  const moved = phone ? 'Appling' : 'Bacon';
  const rows = map.counties.map((c) => {
    const [month, day] = (c.county === moved ? '12-22' : c.peak_start).split('-').map(Number);
    return `${c.county},${String(month)}/${String(day)},${c.low_sample ? 'yes' : 'no'}`;
  });
  const csv = ['county,peak_start,low_sample', ...rows].join('\n');

  await staffSignIn(page, context, `rut-${testInfo.project.name}@example.org`, '/admin/data');
  await page.getByRole('link', { name: 'Deer rut map' }).click();
  await expect(page.getByRole('link', { name: 'Fix a county' })).toBeVisible();
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: 'rut-test.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.getByRole('textbox', { name: /^Map key/ })).toHaveValue('ga-dnr-dvc-2015');
  await page.getByRole('button', { name: 'Upload and preview' }).click();

  await expect(page.getByText('Waiting for review')).toBeVisible();
  const changes = page.getByRole('group', { name: 'Changes' });
  await expect(changes.getByText('1 changed')).toBeVisible();
  await expect(page.getByText(`${moved} County`)).toBeVisible();
  if (!phone) await page.screenshot({ path: 'test-results/admin-rut-upload-desktop.png', fullPage: true });
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByRole('button', { name: 'Apply' })).toBeHidden();
});

test('staff set a trophy score, settle its clash with a new list, and the list’s score is used', async ({
  page,
  context,
}, testInfo) => {
  test.slow(); // a sign-in with a code, then six pages
  const phone = (page.viewportSize()?.width ?? 1440) < 1200;
  // Each project its own scored area: both write to the same database.
  const name = phone ? 'Ocmulgee WMA' : 'Flint River WMA';
  await staffSignIn(page, context, `antlers-${testInfo.project.name}@example.org`, '/admin/public-lands');
  await expect(page.getByRole('heading', { name: 'Public lands', level: 1 })).toBeVisible();
  const get = async <T>(path: string): Promise<T> =>
    // A fresh connection: an idle kept-alive one can be closed by the server as it is reused.
    (await (await page.request.get(path, { headers: { connection: 'close' } })).json()) as T;
  const { lands } = await get<{ lands: { id: number; name: string }[] }>('/api/admin/public-lands');
  const id = String(lands.find((l) => l.name === name)?.id ?? 0);

  await page.goto(`/admin/public-lands/${id}`);
  const section = page.getByRole('region', { name: 'Trophy antlers' });
  await section.getByRole('button', { name: 'Set a score…' }).click();
  await section.getByRole('textbox', { name: /^Score \(inches\)/ }).fill('151');
  await section.getByRole('textbox', { name: /^Why/ }).fill('Seen the score sheet');
  await expect(section.getByText(/^Effect: (from|stays)/)).toBeVisible();
  await section.getByRole('button', { name: 'Save score' }).click();
  await expect(section.getByText('Set by staff', { exact: true })).toBeVisible();
  // The form stays open on the saved score.
  await expect(section.getByRole('button', { name: 'Use the list’s score' })).toBeVisible();
  await expect(section.getByRole('textbox', { name: /^Why/ })).toHaveValue('Seen the score sheet');
  if (!phone) await section.screenshot({ path: 'test-results/admin-land-antlers-desktop.png' });

  // The list in use, with this area's score changed.
  const { input } = await get<{ input: { areas: { name: string; score_eighths: number; non_typical: boolean }[] } }>(
    '/api/admin/data/sources/antlers/current',
  );
  const list = {
    ...input,
    areas: input.areas.map((a) => (a.name === name ? { ...a, score_eighths: 1364, non_typical: false } : a)),
  };
  await page.goto('/admin/data/antlers');
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: 'list.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(list)) });
  await page.getByRole('button', { name: 'Upload and preview' }).click();

  await expect(page.getByText('1 area clashes with a score staff set')).toBeVisible();
  const apply = page.getByRole('button', { name: 'Apply', exact: true });
  await expect(apply).toBeDisabled();
  if (!phone) await page.screenshot({ path: 'test-results/admin-antler-clashes-desktop.png', fullPage: true });

  await page.goto('/admin');
  await page.getByRole('link', { name: 'Choose which scores to use' }).click();
  await page.getByRole('radio', { name: /Use the new list’s: 170 4\/8″/ }).check();
  await expect(apply).toBeEnabled();
  await apply.click();
  await expect(apply).toBeHidden();
  const after = await get<{ staff: unknown; effective: { source: string; score_eighths: number } }>(
    `/api/admin/public-lands/${id}/antlers`,
  );
  expect(after).toMatchObject({ staff: null, effective: { source: 'list', score_eighths: 1364 } });

  // Hunters see the applied score.
  await page.goto(`/hunt/georgia/area/${id}`);
  const trophy = page.getByRole('region', { name: 'Trophy bucks' });
  await expect(trophy.getByText('170 4/8″')).toBeVisible();
});

test('staff correct a rating in the held acorn survey, see its preview, and discard it', async ({
  page,
  context,
}, testInfo) => {
  const phone = (page.viewportSize()?.width ?? 1440) < 1200;
  const route = phone ? 'Allatoona' : 'Berry College';
  await staffSignIn(page, context, `mast-${testInfo.project.name}@example.org`, '/admin/data');
  await page.getByRole('link', { name: 'Acorn survey', exact: true }).click();
  await page.getByRole('link', { name: 'Enter a survey' }).click();

  // The committed 2026 survey is held; picking it starts the grid from its ratings.
  await page.getByRole('combobox', { name: 'Survey year' }).click();
  await page.getByRole('option', { name: '2026', exact: true }).click();
  const hickory = page.getByRole('combobox', { name: `${route}: Hickory` });
  await expect(page.getByLabel(/^Surveyed on/)).toHaveValue('2026-09-08');
  await hickory.selectOption('Good');
  if (!phone) await page.screenshot({ path: 'test-results/admin-mast-form-desktop.png', fullPage: true });
  await page.getByRole('button', { name: 'Preview changes' }).click();

  await expect(page.getByText('Waiting for review')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Changes' }).getByText('1 changed')).toBeVisible();
  await expect(page.getByRole('cell', { name: route, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByRole('button', { name: 'Apply' })).toBeHidden();
});

test('staff upload a bear summary PDF, type the row it couldn’t read, and discard both loads', async ({
  page,
  context,
}, testInfo) => {
  const phone = (page.viewportSize()?.width ?? 1440) < 1200;
  await staffSignIn(page, context, `bear-${testInfo.project.name}@example.org`, '/admin/data');
  await page.getByRole('link', { name: 'Bear harvest summary', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Type a summary' })).toBeVisible();
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: 'bear-2026.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await summaryPdf()) });
  await page.getByRole('textbox', { name: /^Season/ }).fill('2026');
  await page.getByRole('textbox', { name: /^DNR's link to the PDF/ }).fill('https://georgiawildlife.com/bear-2026.pdf');
  await page.getByRole('button', { name: 'Upload and preview' }).click();

  // The test PDF's Dawson row has lost a number, so the reader leaves it for staff.
  await expect(page.getByText('Type these counties from the PDF: Dawson')).toBeVisible();
  const uploaded = page.url();
  await page.getByRole('link', { name: 'Finish in the form' }).click();
  await expect(page.getByText('1 rows to type from the PDF: Dawson')).toBeVisible();
  await page.getByRole('textbox', { name: 'Dawson: female' }).fill('4');
  await page.getByRole('textbox', { name: 'Dawson: male' }).fill('4');
  await expect(page.getByText('Every row is typed.')).toBeVisible();
  if (!phone) await page.screenshot({ path: 'test-results/admin-bear-form-desktop.png', fullPage: true });
  await page.getByRole('button', { name: 'Preview changes' }).click();

  await expect(page.getByText('Waiting for review')).toBeVisible();
  await expect(page.getByText('Errors: this load can’t be applied')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Apply' })).toBeEnabled();
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByRole('button', { name: 'Apply' })).toBeHidden();
  await page.goto(uploaded);
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByRole('button', { name: 'Discard' })).toBeHidden();
});

test('staff accept an invite, set up an authenticator app, sign in with a code and correct a hunt the public sees', async ({
  page,
  context,
}, testInfo) => {
  const email = `admin-${testInfo.project.name}@example.org`;
  await staffSignIn(page, context, email, '/admin/hunts');
  await expect(page.getByRole('heading', { name: 'Hunts', exact: true, level: 1 })).toBeVisible();

  // Any dated booklet hunt of the latest year.
  const search = await page.request.post('/api/admin/hunts/search', {
    data: { season: [2026], origin: 'import', animal: ['Deer'], weapon: ['Archery'], limit: 50 },
  });
  expect(search.ok()).toBe(true);
  const { hunts } = (await search.json()) as { hunts: HuntRow[] };
  const hunt = hunts.find((h) => h.start_date !== null);
  if (!hunt?.start_date) throw new Error('no dated archery deer hunt in 2026');

  const note = `E2E ${testInfo.project.name} ${String(Date.now())}`;
  await page.goto(`/admin/hunts/${String(hunt.id)}`);
  const notes = page.getByLabel('Bag limits and notes');
  await notes.fill(note);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Hunt saved')).toBeVisible();
  await expect(page.getByText('Staff edit').first()).toBeVisible();

  // The public search shows the correction to anyone, signed in or not.
  await context.clearCookies();
  const publicSearch = await page.request.post('/api/hunts/search', {
    data: {
      season: [2026],
      location_name: [hunt.location_name],
      animal: ['Deer'],
      weapon: ['Archery'],
      start_date: hunt.start_date,
      end_date: hunt.start_date,
    },
  });
  expect(publicSearch.ok()).toBe(true);
  const found = ((await publicSearch.json()) as { hunts: { id: number; bag_limit_notes: string }[] }).hunts;
  expect(found.find((h) => h.id === hunt.id)?.bag_limit_notes).toBe(note);

  const list = (values: string[]): string => encodeURIComponent(JSON.stringify(values));
  await page.goto(
    `/hunt/georgia?season=2026&when=dates&start_date=${hunt.start_date}&end_date=${hunt.start_date}` +
      `&location_name=${list([hunt.location_name])}&animal=${list(['Deer'])}&weapon=${list(['Archery'])}&view=list`,
  );
  await expect(page.getByText(/^\d+ hunts? in 2026–2027$/)).toBeVisible();
  // Phones show results as cards with the notes under "Details"; desktop shows a table without them.
  if ((page.viewportSize()?.width ?? 1440) < 1200) {
    await page.getByRole('button', { name: 'Details', exact: true }).click();
    await expect(page.getByText(note)).toBeVisible();
  }
});

test('staff rename a land, and an area page left open shows the new name when it is looked at again', async ({
  page,
  context,
  browser,
}, testInfo) => {
  // Each project its own area: both write to the same database.
  const name = testInfo.project.name === 'phone' ? 'Alexander WMA' : 'Beaverdam WMA';
  const renamed = `${name} renamed`;
  const filters = (await (await page.request.get('/api/hunts/filters')).json()) as {
    publicLands: { id: number; name: string }[];
  };
  const id = String(filters.publicLands.find((l) => l.name === name)?.id);

  const visitor = await browser.newContext({ baseURL: ADMIN_E2E_URL, serviceWorkers: 'block' });
  try {
    const open = await visitor.newPage();
    await open.clock.install();
    await open.goto(`/hunt/georgia/area/${id}`);
    await expect(open.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();

    await staffSignIn(page, context, `rename-${testInfo.project.name}@example.org`, `/admin/public-lands/${id}`);
    const box = page.getByRole('textbox', { name: 'Name' });
    await box.fill(renamed);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('heading', { level: 1, name: renamed })).toBeVisible();

    // The visitor comes back to the tab: who is signed in is asked again after a minute, and its answer tells.
    await expect(open.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
    await open.clock.fastForward('02:00');
    await open.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));
    await expect(open.getByRole('heading', { level: 1, name: renamed })).toBeVisible();

    await box.fill(name);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
  } finally {
    await visitor.close();
  }
});

test('accounts without admin access are kept out of the admin area and its API', async ({ page }, testInfo) => {
  const email = `user-${testInfo.project.name}@example.org`;
  await acceptInviteAndSignIn(page, invite(email, 'user'), email);
  await expect(page).toHaveURL(/\/account/);

  await page.goto('/admin/hunts');
  await expect(page).not.toHaveURL(/\/admin/);
  expect((await page.request.get('/api/admin/overview')).status()).toBe(403);
  expect((await page.request.get('/api/admin/users')).status()).toBe(403);
  const write = await page.request.post('/api/admin/lookups/animal', { data: { name: 'Unicorn' } });
  expect(write.status()).toBe(403);
});
