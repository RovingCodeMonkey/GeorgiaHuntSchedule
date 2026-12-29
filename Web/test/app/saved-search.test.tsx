import type { MeUser, SavedSearch } from '@ga-hunts/api/rpc';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FilterOptions, HuntSearchResponse } from '../../src/api/client';
import { SEARCH_LINK } from '../../src/app/addresses';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { resetSavedSearchVisit, SAVE_DELAY_MS } from '../../src/search/useSavedSearch';
import { useUiStore } from '../../src/state/ui';
import { accountHandlers, friendMarksHandler, INVITE_CONFIG, meHandler, meUser } from '../msw/auth';
import { calendarMonthsHandler } from '../msw/calendar';
import { animalGroupsOf, huntPage } from '../msw/hunts';
import { QUICK_FILTERS, quickFiltersHandler } from '../msw/quickFilters';
import { IN_SEASON } from '../msw/season';

const options: FilterOptions = {
  seasons: [2025, 2026],
  locationTypes: ['WMA'],
  locationNames: ['Allatoona WMA'],
  animals: ['Bear', 'Deer'],
  weaponTypes: ['Archery', 'Firearms'],
  specifications: [],
  dateRange: { min: '2026-08-15', max: '2027-06-30' },
  weaponOrder: ['Archery', 'Firearms'],
  recommendAnimals: ['Deer', 'Bear'],
  trophyAnimals: ['Deer'],
  landChanges: [],
  statsUrl: null,
  assistantUrl: null,
  contactEmail: null,
  ...IN_SEASON,
  quickFilters: QUICK_FILTERS,
  publicLands: [{ id: 1, name: 'Allatoona WMA' }],
  animalGroups: animalGroupsOf(['Bear', 'Deer']),
};

/** What the page saved (PUT bodies) and forgot (DELETEs), oldest first. */
const saves: { search: SavedSearch }[] = [];
let forgets = 0;
const settings: unknown[] = [];

const server = setupServer(
  meHandler(),
  quickFiltersHandler(),
  http.get('*/api/hunts/filters', () => HttpResponse.json(options)),
  http.post('*/api/hunts/search', () => HttpResponse.json<HuntSearchResponse>(huntPage([], { limit: 25 }))),
  http.post('*/api/hunts/locations/search', () =>
    HttpResponse.json({ type: 'FeatureCollection', features: [], unmapped: 0 }),
  ),
  calendarMonthsHandler([]),
  http.put('*/api/me/searches/search', async ({ request }) => {
    saves.push((await request.json()) as { search: SavedSearch });
    return HttpResponse.json({ saved: true });
  }),
  http.delete('*/api/me/searches/search', () => {
    forgets++;
    return HttpResponse.json({ cleared: 'search' });
  }),
  http.put('*/api/me/settings', async ({ request }) => {
    const body = (await request.json()) as { remember_search?: boolean };
    settings.push(body);
    return HttpResponse.json({ show_marks: ['none', 'interested', 'going'], remember_search: body.remember_search });
  }),
);

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
beforeEach(() => {
  resetSavedSearchVisit();
});
afterEach(() => {
  server.resetHandlers();
  saves.length = 0;
  forgets = 0;
  settings.length = 0;
  useUiStore.setState({ userLocation: null, removedOnSeasonChange: [], filtersHidden: false });
  localStorage.removeItem('ga-hunts-ui');
});
afterAll(() => {
  server.close();
});

/** A signed-in user's marks: none. */
const marks = http.get('*/api/me/marks', () => HttpResponse.json({ marks: [] }));

const BEAR: SavedSearch = { animal: ['Bear'], when: 'any', view: 'list' };

function signedIn(overrides: Partial<MeUser> = {}): MeUser {
  const user = meUser({ role: 'user', staff: false, ...overrides });
  server.use(meHandler({ config: INVITE_CONFIG, user }), ...accountHandlers(user), friendMarksHandler(), marks);
  return user;
}

function renderAt(url: string) {
  const router = createAppRouter(url);
  render(<App router={router} queryClient={createQueryClient({ retry: false })} />);
  return router;
}

const pause = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

async function pickAnimal(name: string): Promise<void> {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Filters' }));
  const drawer = await screen.findByRole('dialog', { name: 'Filters' });
  await user.click(within(drawer).getByRole('combobox', { name: 'Animal' }));
  await user.click(await screen.findByRole('option', { name, hidden: true }));
}

describe('remembering the search', () => {
  it('opens a bare address on the saved search, once a visit', async () => {
    signedIn({ saved_search: BEAR });
    const router = renderAt('/hunt/georgia');
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ animal: ['Bear'], when: 'any' });
    });

    // The title link later in the visit opens the default search.
    await router.navigate({ ...SEARCH_LINK, search: {} });
    await pause(100);
    expect(router.state.location.search).toEqual({});
  });

  it('opens the site’s first address on it too, and an old link with filters as written', async () => {
    signedIn({ saved_search: BEAR });
    const router = renderAt('/');
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ animal: ['Bear'], when: 'any' });
    });
    expect(router.state.location.pathname).toBe('/hunt/georgia');

    cleanup();
    resetSavedSearchVisit();
    const query = `?animal=${encodeURIComponent('["Deer"]')}`;
    const old = renderAt(`/${query}`);
    await screen.findByRole('button', { name: 'Filters' });
    await pause(200);
    expect(old.state.location.href).toBe(`/hunt/georgia${query}`);
  });

  it('opens a link with filters as written', async () => {
    signedIn({ saved_search: BEAR });
    const router = renderAt(`/hunt/georgia?animal=${encodeURIComponent('["Deer"]')}`);
    await screen.findByRole('button', { name: 'Filters' });
    await pause(200);
    expect(router.state.location.search).toEqual({ animal: ['Deer'] });
  });

  it('restores nothing with remembering off, or signed out', async () => {
    signedIn({ saved_search: BEAR, remember_search: false });
    const router = renderAt('/hunt/georgia');
    await screen.findByRole('button', { name: 'Filters' });
    await pause(200);
    expect(router.state.location.search).toEqual({});
  });

  it('saves the user’s change a moment later, without the hunt year or page', async () => {
    signedIn();
    renderAt('/hunt/georgia?season=2026');
    await pickAnimal('Bear');
    await waitFor(() => {
      expect(saves).toEqual([{ search: { animal: ['Bear'] } }]);
    });
  });

  it('never saves it for someone who signs in while it waits', async () => {
    const sam = signedIn();
    const queryClient = createQueryClient({ retry: false });
    render(<App router={createAppRouter('/hunt/georgia')} queryClient={queryClient} />);
    await pickAnimal('Bear');
    const next = signedIn({ ...sam, id: 'u2' });
    act(() => {
      queryClient.setQueryData(['me'], { config: INVITE_CONFIG, user: next });
    });
    await pause(SAVE_DELAY_MS + 300);
    expect(saves).toEqual([]);
    expect(queryClient.getQueryData(['me'])).toMatchObject({ user: { id: 'u2', saved_search: null } });
  });

  it('never saves a link only opened', async () => {
    signedIn();
    renderAt(`/hunt/georgia?animal=${encodeURIComponent('["Deer"]')}`);
    await screen.findByRole('button', { name: 'Filters' });
    await pause(SAVE_DELAY_MS + 300);
    expect(saves).toEqual([]);
  });

  it('saves nothing for a signed-out visitor', async () => {
    renderAt('/hunt/georgia');
    await pickAnimal('Bear');
    await pause(SAVE_DELAY_MS + 300);
    expect(saves).toEqual([]);
  });
});

describe('the account page’s Search section', () => {
  it('turns remembering off and forgets the saved search', async () => {
    signedIn({ saved_search: BEAR });
    const user = userEvent.setup();
    renderAt('/account');
    const section = await screen.findByRole('region', { name: 'Search' });
    const toggle = within(section).getByRole('switch', { name: 'Remember my last search' });
    expect(toggle).toBeChecked();

    await user.click(within(section).getByRole('button', { name: 'Forget my saved search' }));
    expect(await screen.findByText('Saved search forgotten.')).toBeInTheDocument();
    expect(forgets).toBe(1);
    expect(within(section).getByRole('button', { name: 'Forget my saved search' })).toBeDisabled();

    await user.click(toggle);
    await waitFor(() => {
      expect(settings).toEqual([{ remember_search: false }]);
    });
    expect(toggle).not.toBeChecked();
  });
});
