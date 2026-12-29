/** The Help and FAQ page: its contents list, the address of each question, and the way to it. */
import { helpSections } from '@ga-hunts/api/help-page';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FilterOptions } from '../../src/api/client';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { HELP_PICTURES } from '../../src/help/pictures';
import { INVITE_CONFIG, meHandler } from '../msw/auth';
import { animalGroupsOf } from '../msw/hunts';
import { QUICK_FILTERS } from '../msw/quickFilters';
import { IN_SEASON } from '../msw/season';

const OPTIONS: FilterOptions = {
  seasons: [2025, 2026],
  locationTypes: ['WMA'],
  locationNames: [],
  animals: ['Deer'],
  weaponTypes: ['Archery'],
  specifications: [],
  dateRange: { min: '2026-08-14', max: '2027-05-31' },
  weaponOrder: ['Archery'],
  recommendAnimals: ['Deer'],
  trophyAnimals: ['Deer'],
  landChanges: [],
  statsUrl: null,
  assistantUrl: null,
  contactEmail: null,
  ...IN_SEASON,
  quickFilters: QUICK_FILTERS,
  publicLands: [],
  animalGroups: animalGroupsOf(['Deer']),
};

const options = (more: Partial<FilterOptions> = {}) =>
  http.get('*/api/hunts/filters', () => HttpResponse.json({ ...OPTIONS, ...more }));

const server = setupServer();
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
beforeEach(() => {
  server.use(meHandler({ config: { ...INVITE_CONFIG, signupMode: 'open' }, user: null }), options());
});
afterEach(() => {
  server.resetHandlers();
  vi.restoreAllMocks();
});
afterAll(() => {
  server.close();
});

function renderAt(url: string) {
  const router = createAppRouter(url);
  render(<App router={router} queryClient={createQueryClient({ retry: false })} />);
  return router;
}

const sections = (on = false) =>
  helpSections({
    stateName: 'Georgia',
    regulationsUrl: IN_SEASON.regulations.url,
    contact: on,
    assistants: on,
  });

const question = (name: string) => screen.findByRole('button', { name });
const QUOTA = 'Why don’t I see quota hunts?';

describe('the Help and FAQ page', () => {
  it('has one heading, its title, every section, and a contents list that leads to each', async () => {
    renderAt('/help');
    const topics = within(await screen.findByRole('navigation', { name: 'Topics' }));
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['Help and FAQ']);
    expect(document.title).toBe('Help and FAQ · Georgia Hunting Seasons');
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(
      sections().map((s) => s.title),
    );
    expect(topics.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(
      sections().map((s) => `/help#${s.id}`),
    );
    for (const { id } of sections()) expect(document.getElementById(id)).not.toBeNull();
  });

  it('tells of assistants and of reporting a wrong date only where the site has them', async () => {
    server.use(options({ assistantUrl: 'https://hunts.example.org/mcp', contactEmail: 'help@hunts.example.org' }));
    renderAt('/help');
    expect(await screen.findByRole('heading', { name: 'Plan with an AI assistant' })).toBeInTheDocument();
    expect(await question('A date looks wrong. What do I do?')).toBeInTheDocument();
  });

  it('opens, scrolls to and focuses the question its address names', async () => {
    const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => undefined);
    renderAt('/help#faq-quota-hunts');
    const control = await question(QUOTA);
    expect(control).toHaveAttribute('aria-expanded', 'true');
    await waitFor(() => {
      expect(control).toHaveFocus();
    });
    expect(scrolled.mock.contexts).toContain(document.getElementById('faq-quota-hunts'));
    expect(await question('How do I see only quota hunts?')).toHaveAttribute('aria-expanded', 'false');
  });

  it('puts a question opened by hand in the address, without a step back for each', async () => {
    const router = renderAt('/help');
    const user = userEvent.setup();
    const steps = router.history.length;
    await user.click(await question(QUOTA));
    await waitFor(() => {
      expect(router.state.location.hash).toBe('faq-quota-hunts');
    });
    expect(router.history.length).toBe(steps);
    await user.click(await question('How do I see only quota hunts?'));
    expect(await question(QUOTA)).toHaveAttribute('aria-expanded', 'true');
    await user.click(await question(QUOTA));
    expect(await question(QUOTA)).toHaveAttribute('aria-expanded', 'false');
  });

  it('is in the menu', async () => {
    renderAt('/terms');
    await screen.findByText(/call 911/);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Share and settings' }));
    const menu = within(await screen.findByRole('menu', { hidden: true }));
    expect(menu.getByRole('menuitem', { name: 'Help and FAQ', hidden: true })).toHaveAttribute('href', '/help');
  });
});

describe('its pictures', () => {
  const dir = resolve(import.meta.dirname, '../../public/help');
  /** A PNG's width and height stand at bytes 16 and 20. */
  const sizeOf = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

  it('are each there, shown on the page, and small', () => {
    const shown = sections(true).flatMap((s) => (s.picture ? [`${s.picture}.png`] : []));
    expect(readdirSync(dir).sort()).toEqual([...shown].sort());
    expect(Object.keys(HELP_PICTURES).map((name) => `${name}.png`)).toHaveLength(shown.length);
    for (const [name, { width, height }] of Object.entries(HELP_PICTURES)) {
      const png = readFileSync(resolve(dir, `${name}.png`));
      expect(png.length, name).toBeLessThan(150 * 1024);
      const real = sizeOf(png);
      expect(real.width / real.height, `${name}: its size in pictures.ts`).toBeCloseTo(width / height, 2);
    }
  });
});
