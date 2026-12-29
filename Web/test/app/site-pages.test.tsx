/** The About, Privacy and Terms pages, the ways to them, and "Report a problem". */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { FilterOptions } from '../../src/api/client';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { HuntCard } from '../../src/components/results/HuntCard';
import { INVITE_CONFIG, meHandler } from '../msw/auth';
import { animalGroupsOf, huntDto } from '../msw/hunts';
import { QUICK_FILTERS } from '../msw/quickFilters';
import { IN_SEASON } from '../msw/season';
import { InRouter } from '../router';

const EMAIL = 'help@hunts.example.org';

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
  contactEmail: EMAIL,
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
afterEach(() => {
  server.resetHandlers();
});
afterAll(() => {
  server.close();
});

const signedOut = (signupMode: 'invite' | 'open' = 'invite') =>
  meHandler({ config: { ...INVITE_CONFIG, signupMode }, user: null });

function renderAt(url: string) {
  const router = createAppRouter(url);
  render(<App router={router} queryClient={createQueryClient({ retry: false })} />);
  return router;
}

describe('the About, Privacy and Terms pages', () => {
  it.each([
    ['/about', 'About this site', 'About Georgia Hunting Seasons', /This is not a Georgia DNR site/],
    ['/privacy', 'Privacy', 'Privacy · Georgia Hunting Seasons', /rounded to about 0\.6 miles/],
    ['/terms', 'Terms', 'Terms · Georgia Hunting Seasons', /call 911/],
  ])('%s has one heading, its title and the contact address', async (path, heading, title, words) => {
    server.use(signedOut(), options());
    renderAt(path);
    expect(await screen.findByText(words)).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual([heading]);
    expect(document.title).toBe(title);
    for (const link of screen.getAllByRole('link', { name: EMAIL })) {
      expect(link).toHaveAttribute('href', `mailto:${EMAIL}`);
    }
  });

  it('name no address without one, and say nothing of a counter or assistants the site hasn’t got', async () => {
    server.use(signedOut(), options({ contactEmail: null }));
    renderAt('/privacy');
    expect(await screen.findByRole('heading', { name: 'Children' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Questions' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Counting visits' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'AI assistants' })).not.toBeInTheDocument();
    expect(document.querySelector('a[href^="mailto:"]')).toBeNull();
  });

  it('lead to each other', async () => {
    server.use(signedOut(), options());
    const router = renderAt('/about');
    await userEvent.setup().click(await screen.findByRole('link', { name: 'privacy page' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Privacy' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/privacy');
    // Privacy's own words name neither of the others: its foot does, with the way to the hunts.
    const more = within(await screen.findByRole('navigation', { name: 'More about this site' }));
    expect(more.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/about', '/terms', '/hunt/georgia']);
    expect(screen.getByRole('link', { name: 'Hunt search' })).toHaveAttribute('href', '/hunt/georgia');
  });

  it('are linked from the menu', async () => {
    server.use(signedOut(), options());
    renderAt('/terms');
    await screen.findByText(/call 911/);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Share and settings' }));
    const menu = within(await screen.findByRole('menu', { hidden: true }));
    expect(menu.getByRole('menuitem', { name: 'About, privacy and terms', hidden: true })).toHaveAttribute(
      'href',
      '/about',
    );
  });

  it('are linked where an account is made', async () => {
    server.use(signedOut('open'), options());
    renderAt('/register');
    expect(await screen.findByRole('link', { name: 'terms' })).toHaveAttribute('href', '/terms');
    expect(screen.getByRole('link', { name: 'privacy page' })).toHaveAttribute('href', '/privacy');
  });
});

describe('"Report a problem" in a hunt’s details', () => {
  const card = () => (
    <InRouter>
      <HuntCard hunt={huntDto({ location_name: 'Allatoona WMA', has_excerpt: false, source_text: 'HC Oct. 18-31' })} />
    </InRouter>
  );

  it('starts a mail about that hunt', async () => {
    server.use(options());
    render(card());
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Details' }));
    const link = await screen.findByRole('link', { name: 'Report a problem' });
    expect(link.getAttribute('href')).toMatch(/^mailto:help@hunts\.example\.org\?subject=Problem.*Allatoona/);
  });

  it('is not there while the site has no address', async () => {
    let asked = false;
    server.use(
      http.get('*/api/hunts/filters', () => {
        asked = true;
        return HttpResponse.json({ ...OPTIONS, contactEmail: null });
      }),
    );
    render(card());
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Details' }));
    expect(await screen.findByText(/HC Oct\. 18-31/)).toBeInTheDocument();
    await waitFor(() => {
      expect(asked).toBe(true);
    });
    expect(screen.queryByRole('link', { name: 'Report a problem' })).not.toBeInTheDocument();
  });
});
