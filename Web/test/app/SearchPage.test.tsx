import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { notifications } from '@mantine/notifications';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FriendMarksResponse, MarkView, MeUser } from '@ga-hunts/api/rpc';
import type { FilterOptions, HuntDto } from '../../src/api/client';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { dateWindow, todayIso } from '../../src/search/when';
import { resetCalendarFriends } from '../../src/state/calendarFriends';
import { useCalendarReturn } from '../../src/state/calendarReturn';
import { useUiStore } from '../../src/state/ui';
import {
  freeDaysHandlers,
  friendMark,
  friendMarksHandler,
  friendsHandler,
  huntMark,
  INVITE_CONFIG,
  marksHandlers,
  meHandler,
  meUser,
} from '../msw/auth';
import { captureDownloads, icsEvents } from '../download';
import {
  calendarHandler,
  calendarMonthHandler,
  calendarMonthsHandler,
  calendarRangesHandler,
  calendarSpan,
} from '../msw/calendar';
import { animalGroupsOf, ANY_SEARCH, huntPage, searchAnswer } from '../msw/hunts';
import { QUICK_FILTERS, quickFiltersHandler } from '../msw/quickFilters';
import { IN_SEASON } from '../msw/season';
import { DALE, KAYLA, NO_TRIPS, SAM, samTrip, tripHandlers, tripSummary, type Sent } from '../msw/trips';

const options = (season: number | null): FilterOptions => ({
  seasons: [2024, 2025, 2026],
  locationTypes: ['WMA'],
  locationNames: ['Allatoona WMA', 'Paulding Forest WMA'],
  animals: season === 2024 ? ['Deer'] : ['Bear', 'Deer'],
  weaponTypes: ['Archery', 'Firearms'],
  specifications: ['Bonus', 'Dog Hunting', 'Quota', 'Youth'],
  dateRange: { min: `${String(season ?? 2026)}-08-15`, max: `${String((season ?? 2026) + 1)}-06-30` },
  weaponOrder: ['Archery', 'Primitive Weapons', 'Firearms'],
  recommendAnimals: ['Deer', 'Bear', 'Turkey'],
  trophyAnimals: ['Deer'],
  landChanges: [],
  statsUrl: null,
  assistantUrl: null,
  contactEmail: null,
  ...IN_SEASON,
  quickFilters: QUICK_FILTERS,
  publicLands: [{ id: 1, name: 'Allatoona WMA' }],
  animalGroups: animalGroupsOf(season === 2024 ? ['Deer'] : ['Bear', 'Deer']),
});

const hunt = (id: number, animal: string): HuntDto => ({
  id,
  season_start_year: 2026,
  import_id: 1,
  public_land_id: 1,
  location_type: 'WMA',
  location_name: 'Allatoona WMA',
  counties: ['Bartow'],
  animal,
  weapon_type: 'Archery',
  start_date: '2026-09-12',
  end_date: '2026-10-16',
  specifications: ['Quota'],
  specifications_text: 'Quota; Quota: 30',
  bag_limit_notes: '',
  source_page: 34,
  source_text: '» Q30 Sept. 12-Oct. 16',
  distance_miles: null,
  last_season: null,
  last_hunters: null,
  last_harvest: null,
  last_success: null,
  avg_success: null,
  avg_seasons: null,
  avg_first_season: null,
  rut: null,
  notices: [],
  nearby_harvest: null,
  acorns: null,
  hog_rule: null,
  has_excerpt: false,
  corps: null,
  land_change: null,
  land_map: null,
  antlers: null,
  buck_history: null,
});

/** Search request bodies the page sent, newest last. */
const searches: Record<string, unknown>[] = [];

const server = setupServer(
  meHandler(),
  quickFiltersHandler(),
  http.get('*/api/hunts/filters', ({ request }) => {
    const season = new URL(request.url).searchParams.get('season');
    return HttpResponse.json(options(season ? Number(season) : null));
  }),
  http.post(ANY_SEARCH, async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    searches.push(body);
    const animals = (body.animal as string[] | undefined) ?? ['Deer', 'Bear', 'Deer'];
    const hunts = animals.map((a, i) => hunt(i + 1, a));
    return HttpResponse.json(searchAnswer(request, huntPage(hunts, { limit: 25 })));
  }),
  http.post('*/api/hunts/locations/search', () =>
    HttpResponse.json({ type: 'FeatureCollection', features: [], unmapped: 0 }),
  ),
  // The calendar's month rail (no counts unless a test gives them).
  calendarMonthsHandler([]),
);

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' }); // any request without a handler fails the test
});
afterEach(() => {
  server.resetHandlers();
  searches.length = 0;
  useUiStore.setState({ userLocation: null, removedOnSeasonChange: [], filtersHidden: false });
  localStorage.removeItem('ga-hunts-ui');
});
afterAll(() => {
  server.close();
});

function renderAt(url: string, queryClient: QueryClient = createQueryClient({ retry: false })) {
  const router = createAppRouter(url);
  render(<App router={router} queryClient={queryClient} />);
  return router;
}

describe('SearchPage (phone layout)', () => {
  it('defaults to the latest hunt year and shows results', async () => {
    renderAt('/hunt/georgia');
    expect(await screen.findByText('1 area · 3 hunts')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Hunt year' })).toHaveValue('2026–27'); // compact label on phones
    // The latest hunt year opens on hunts open today.
    expect(searches).toHaveLength(1);
    expect(searches[0]).toMatchObject({
      season: ['latest'],
      start_date: todayIso(),
      end_date: todayIso(),
      limit: 25,
      offset: 0,
    });
    expect(screen.getByText('Open now')).toBeInTheDocument();
    expect(screen.getAllByText('Allatoona WMA').length).toBeGreaterThan(0);
  });

  describe('the first search', () => {
    /** Holds an answer back until the test lets it go (at the latest when the test ends). */
    const held: (() => void)[] = [];
    afterEach(() => {
      for (const release of held.splice(0)) release();
    });
    function hold(): { readonly until: Promise<void>; readonly release: () => void } {
      let release = (): void => undefined;
      const until = new Promise<void>((resolve) => {
        release = resolve;
      });
      held.push(release);
      return { until, release };
    }
    /** `/api/me` and the hunt years, each answering only when released. */
    function slowStart(user: MeUser | null = null): { readonly me: () => void; readonly years: () => void } {
      const me = hold();
      const years = hold();
      server.use(
        http.get('*/api/me', async () => {
          await me.until;
          return HttpResponse.json({ config: INVITE_CONFIG, user });
        }),
        http.get('*/api/hunts/filters', async ({ request }) => {
          await years.until;
          const season = new URL(request.url).searchParams.get('season');
          return HttpResponse.json(options(season ? Number(season) : null));
        }),
      );
      return { me: me.release, years: years.release };
    }

    it('starts before the hunt years and the sign-in answer, and is not asked again after them', async () => {
      const slow = slowStart();
      const queryClient = createQueryClient({ retry: false });
      renderAt('/hunt/georgia', queryClient);
      expect(await screen.findByText('1 area · 3 hunts')).toHaveTextContent('1 area · 3 hunts in 2026–2027');
      expect(screen.getByText('Open now')).toBeInTheDocument();
      expect(searches).toHaveLength(1);

      slow.years();
      slow.me();
      await waitFor(() => {
        expect(screen.getByRole('combobox', { name: 'Hunt year' })).toHaveValue('2026–27');
      });
      await waitFor(() => {
        expect(queryClient.getQueryData(['me'])).toBeDefined();
      });
      expect(searches).toHaveLength(1);
      // Kept as signed out, so offline field mode still has it.
      expect(queryClient.getQueryData(['hunts', 'areas', 'anon', searches[0]])).toBeDefined();
    });

    it("is followed by the user's own search once the sign-in answer comes", async () => {
      const slow = slowStart(meUser({ role: 'user', staff: false }));
      server.use(...marksHandlers([]).handlers);
      const queryClient = createQueryClient({ retry: false });
      renderAt('/hunt/georgia', queryClient);
      await screen.findByText('1 area · 3 hunts');
      expect(searches).toHaveLength(1);
      expect(searches[0]).not.toHaveProperty('marks');

      slow.me();
      slow.years();
      await waitFor(() => {
        expect(searches).toHaveLength(2);
      });
      expect(searches[1]).toEqual({ ...searches[0], marks: ['none', 'interested', 'going'] });
      expect(queryClient.getQueryData(['hunts', 'areas', 'anon', searches[1]])).toBeUndefined();
    });

    it("waits for the sign-in answer where someone was signed in, so hunts they ignore don't show first", async () => {
      useUiStore.setState({ wasSignedIn: true });
      const slow = slowStart(meUser({ role: 'user', staff: false }));
      server.use(...marksHandlers([]).handlers);
      renderAt('/hunt/georgia');
      await screen.findByRole('button', { name: 'Filters' });
      slow.years();
      await waitFor(() => {
        expect(screen.getByRole('combobox', { name: 'Hunt year' })).toHaveValue('2026–27');
      });
      expect(searches).toHaveLength(0);
      slow.me();
      await screen.findByText('1 area · 3 hunts');
      expect(searches).toHaveLength(1);
      expect(searches[0]).toMatchObject({ marks: ['none', 'interested', 'going'] });
    });

    it('remembers whether someone is signed in, for the next visit', async () => {
      renderAt('/hunt/georgia');
      await screen.findByText('1 area · 3 hunts');
      expect(useUiStore.getState().wasSignedIn).toBe(false);
      cleanup();
      slowStart(meUser({ role: 'user', staff: false })).me();
      server.use(...marksHandlers([]).handlers);
      renderAt('/hunt/georgia');
      await waitFor(() => {
        expect(useUiStore.getState().wasSignedIn).toBe(true);
      });
    });

    it('waits for both when animals are picked: their sort depends on the options and on who asks', async () => {
      const slow = slowStart();
      renderAt('/hunt/georgia?animal=Bear');
      await screen.findByRole('button', { name: 'Filters' });
      slow.years();
      await waitFor(() => {
        expect(screen.getByRole('combobox', { name: 'Hunt year' })).toHaveValue('2026–27');
      });
      expect(searches).toHaveLength(0);
      slow.me();
      expect(await screen.findByText('1 hunt')).toBeInTheDocument();
      expect(searches).toHaveLength(1);
      expect(searches[0]).toMatchObject({ season: ['latest'], sort: ['-recommended', 'start_date'] });
    });

    it('waits for the hunt years when the link names one', async () => {
      const slow = slowStart();
      renderAt('/hunt/georgia?season=2025');
      await screen.findByRole('button', { name: 'Filters' });
      expect(searches).toHaveLength(0);
      slow.years();
      await screen.findByText('1 area · 3 hunts');
      expect(searches).toHaveLength(1);
      expect(searches[0]).toMatchObject({ season: ['2025'] });
    });
  });

  it('switches to a quick date choice, or to any date, from the filters', async () => {
    const user = userEvent.setup();
    const router = renderAt('/hunt/georgia');
    await screen.findByText('1 area · 3 hunts');
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    const drawer = await screen.findByRole('dialog', { name: 'Filters' });
    expect(within(drawer).getByRole('radio', { name: 'Open now' })).toBeChecked();

    await user.click(within(drawer).getByRole('radio', { name: 'This weekend' }));
    const weekend = dateWindow('weekend', todayIso());
    await waitFor(() => {
      expect(searches.at(-1)).toMatchObject({ start_date: weekend.start, end_date: weekend.end });
    });
    expect(router.state.location.search).toMatchObject({ when: 'weekend' });

    await user.click(within(drawer).getByRole('radio', { name: 'Any time' }));
    await waitFor(() => {
      expect(searches.at(-1)?.start_date).toBeUndefined();
    });
    expect(searches.at(-1)?.end_date).toBeUndefined();
  });

  it('searches from a start date with no end date', async () => {
    renderAt('/hunt/georgia?when=dates&start_date=2026-10-01');
    expect(await screen.findByText('Open from Oct 1, 2026')).toBeInTheDocument();
    await waitFor(() => {
      expect(searches.at(-1)).toMatchObject({ start_date: '2026-10-01' });
    });
    expect(searches.at(-1)?.end_date).toBeUndefined();
  });

  it('older hunt years default to any date', async () => {
    renderAt('/hunt/georgia?season=2025');
    await screen.findByText('1 area · 3 hunts');
    expect(searches.at(-1)).toMatchObject({ season: ['2025'] });
    expect(searches.at(-1)?.start_date).toBeUndefined();
  });

  it('filters by animal from the filters drawer and keeps it in the URL', async () => {
    const user = userEvent.setup();
    const router = renderAt('/hunt/georgia');
    await screen.findByText('1 area · 3 hunts');

    await user.click(screen.getByRole('button', { name: 'Filters' }));
    const drawer = await screen.findByRole('dialog', { name: 'Filters' });
    await user.click(within(drawer).getByRole('combobox', { name: 'Animal' }));
    await user.click(await screen.findByRole('option', { name: 'Bear', hidden: true }));

    await waitFor(() => {
      expect(searches.at(-1)).toMatchObject({ animal: ['Bear'], season: ['latest'] });
    });
    expect(router.state.location.search).toMatchObject({ animal: ['Bear'] });
    expect(await screen.findByText('1 hunt')).toBeInTheDocument();
  });

  it('picks a whole animal group, which counts Deer for the rut filter', async () => {
    const user = userEvent.setup();
    const router = renderAt('/hunt/georgia');
    await screen.findByText('1 area · 3 hunts');
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    const drawer = await screen.findByRole('dialog', { name: 'Filters' });
    expect(within(drawer).queryByRole('button', { name: /^Deer rut/ })).not.toBeInTheDocument();
    await user.click(within(drawer).getByRole('combobox', { name: 'Animal' }));
    await user.click(await screen.findByRole('option', { name: 'Big game (all)', hidden: true }));

    await waitFor(() => {
      expect(searches.at(-1)).toMatchObject({ animal_group: ['big-game'] });
    });
    expect(router.state.location.search).toMatchObject({ animal_group: ['big-game'] });
    expect(router.state.location.search).not.toHaveProperty('animal');
    expect(within(drawer).getByRole('button', { name: 'Deer rut, Any stage' })).toBeInTheDocument();
    // The picker's pill and the active-filter chip (behind the drawer) name the group.
    expect(screen.getAllByText('Big game', { selector: '.mantine-Pill-label' })).toHaveLength(2);
  });

  it('hides specialty hunts unless picked, and adds the picked ones', async () => {
    const user = userEvent.setup();
    const router = renderAt('/hunt/georgia');
    await screen.findByText('1 area · 3 hunts');
    expect(searches.at(-1)).toMatchObject({ hide_specialty: true });
    expect(searches.at(-1)).not.toHaveProperty('specialty');

    await user.click(screen.getByRole('button', { name: 'Filters' }));
    const drawer = await screen.findByRole('dialog', { name: 'Filters' });
    await user.click(within(drawer).getByRole('button', { name: 'Specialty hunts, Hidden' }));
    const specialty = await within(drawer).findByRole('group', { name: 'Specialty hunts' });
    // The switch shows only once a kind is picked.
    expect(within(specialty).queryByRole('radio', { name: 'Only these' })).not.toBeInTheDocument();
    await user.click(within(specialty).getByRole('checkbox', { name: 'Quota' }));

    await waitFor(() => {
      expect(searches.at(-1)).toMatchObject({ hide_specialty: true, specialty: ['Quota'] });
    });
    expect(searches.at(-1)).not.toHaveProperty('only_specialty');
    expect(router.state.location.search).toMatchObject({ specialty: ['Quota'] });
    expect(screen.getByText('Also: Quota')).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: 'Specialty hunts, Also quota' })).toBeInTheDocument();
    expect(within(specialty).getByRole('radio', { name: 'With regular hunts' })).toBeChecked();
  });

  it('shows only the picked specialty kinds with "Only these", as one chip', async () => {
    const user = userEvent.setup();
    const router = renderAt('/hunt/georgia?specialty=%5B%22Quota%22%5D');
    await screen.findByText('1 area · 3 hunts');
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    const drawer = await screen.findByRole('dialog', { name: 'Filters' });
    await user.click(within(drawer).getByRole('button', { name: 'Specialty hunts, Also quota' }));
    const specialty = await within(drawer).findByRole('group', { name: 'Specialty hunts' });
    await user.click(within(specialty).getByRole('radio', { name: 'Only these' }));
    await user.click(within(specialty).getByRole('checkbox', { name: 'Youth' }));

    await waitFor(() => {
      expect(searches.at(-1)).toMatchObject({
        hide_specialty: true,
        only_specialty: true,
        specialty: ['Quota', 'Youth'],
      });
    });
    expect(router.state.location.search).toMatchObject({ specialty: ['Quota', 'Youth'], specialty_only: true });
    expect(within(drawer).getByRole('button', { name: 'Specialty hunts, Only quota, youth' })).toBeInTheDocument();
    expect(within(specialty).getByText('Just the kinds picked, no regular hunts.')).toBeInTheDocument();
    expect(screen.queryByText('Also: Quota')).not.toBeInTheDocument();

    // One chip for every kind: removing it goes back to hidden, regular hunts and all.
    await user.keyboard('{Escape}');
    await user.click(await screen.findByRole('button', { name: 'Remove Only: Quota, youth' }));
    await waitFor(() => {
      expect(router.state.location.search).not.toHaveProperty('specialty');
    });
    expect(router.state.location.search).not.toHaveProperty('specialty_only');
    expect(searches.at(-1)).not.toHaveProperty('only_specialty');
  });

  it('drops "Only these" with the last kind, so the next pick adds to the regular hunts', async () => {
    const user = userEvent.setup();
    const router = renderAt('/hunt/georgia?specialty=%5B%22Quota%22%5D&specialty_only=true');
    await screen.findByText('1 area · 3 hunts');
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    const drawer = await screen.findByRole('dialog', { name: 'Filters' });
    await user.click(within(drawer).getByRole('button', { name: 'Specialty hunts, Only quota' }));
    const specialty = await within(drawer).findByRole('group', { name: 'Specialty hunts' });
    await user.click(within(specialty).getByRole('checkbox', { name: 'Quota' }));
    await waitFor(() => {
      expect(router.state.location.search).not.toHaveProperty('specialty_only');
    });
    await user.click(within(specialty).getByRole('checkbox', { name: 'Youth' }));
    await waitFor(() => {
      expect(searches.at(-1)).toMatchObject({ specialty: ['Youth'] });
    });
    expect(searches.at(-1)).not.toHaveProperty('only_specialty');
    expect(within(specialty).getByRole('radio', { name: 'With regular hunts' })).toBeChecked();
  });

  it('offers the regular hunts when "Only these" finds nothing', async () => {
    const user = userEvent.setup();
    server.use(
      http.post(ANY_SEARCH, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        searches.push(body);
        return HttpResponse.json(searchAnswer(request, huntPage(body.only_specialty ? [] : [hunt(1, 'Deer')])));
      }),
    );
    const router = renderAt('/hunt/georgia?specialty=%5B%22Youth%22%5D&specialty_only=true');
    await user.click(await screen.findByRole('button', { name: 'Show regular hunts too' }));
    expect(await screen.findByText('1 area · 1 hunt')).toBeInTheDocument();
    expect(router.state.location.search).toMatchObject({ specialty: ['Youth'] });
    expect(router.state.location.search).not.toHaveProperty('specialty_only');
    expect(screen.queryByRole('button', { name: /^Include specialty hunts/ })).not.toBeInTheDocument();
  });

  it('starts every filter section closed, and keeps the ones opened after a reload', async () => {
    const user = userEvent.setup();
    renderAt('/hunt/georgia?weapon=%5B%22Archery%22%5D');
    await screen.findByText('1 area · 3 hunts');
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    let drawer = await screen.findByRole('dialog', { name: 'Filters' });
    // A pick no longer opens its section: the line says it.
    const weapon = within(drawer).getByRole('button', { name: 'Weapon, Archery' });
    expect(weapon).toHaveAttribute('aria-expanded', 'false');
    await user.click(weapon);
    expect(weapon).toHaveAttribute('aria-expanded', 'true');

    cleanup();
    renderAt('/hunt/georgia');
    await screen.findByText('1 area · 3 hunts');
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    drawer = await screen.findByRole('dialog', { name: 'Filters' });
    expect(within(drawer).getByRole('button', { name: 'Weapon, All' })).toHaveAttribute('aria-expanded', 'true');
    expect(within(drawer).getByRole('button', { name: 'Location, All' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('offers the hidden specialty hunts when nothing else matches', async () => {
    const user = userEvent.setup();
    server.use(
      http.post(ANY_SEARCH, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        searches.push(body);
        const page = body.specialty ? huntPage([hunt(1, 'Deer')]) : huntPage([], { hidden_specialty: 4 });
        return HttpResponse.json(searchAnswer(request, page));
      }),
    );
    const router = renderAt('/hunt/georgia');
    expect(await screen.findByText(/4 quota, youth or other specialty hunts would match/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Include specialty hunts (4)' }));
    expect(await screen.findByText('1 area · 1 hunt')).toBeInTheDocument();
    // Every Specialty choice the year has, so nothing is reported as removed.
    expect(router.state.location.search).toMatchObject({ specialty: ['Quota', 'Youth'] });
    expect(screen.queryByText(/so removed from your filters/)).not.toBeInTheDocument();
  });

  it('offers deer-only hunt specifics with Deer only', async () => {
    const user = userEvent.setup();
    renderAt('/hunt/georgia?animal=%5B%22Bear%22%5D');
    await screen.findByText('1 hunt');
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    const drawer = await screen.findByRole('dialog', { name: 'Filters' });
    await user.click(within(drawer).getByRole('button', { name: /Hunt specifics/ }));
    const specifics = await within(drawer).findByRole('group', { name: 'Hunt specifics' });
    expect(within(specifics).queryByRole('checkbox', { name: 'Bonus' })).not.toBeInTheDocument();
    expect(within(specifics).getByRole('checkbox', { name: 'Dog hunting' })).toBeInTheDocument();
  });

  it('drops deer-only specifics from a link without Deer', async () => {
    const router = renderAt(
      '/hunt/georgia?animal=%5B%22Bear%22%5D&specification=%5B%22Bonus%22%2C%22Dog%20Hunting%22%5D',
    );
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ specification: ['Dog Hunting'] });
    });
    await waitFor(() => {
      expect(searches.at(-1)).toMatchObject({ specification: ['Dog Hunting'] });
    });
  });

  it('opens an old link’s specialty tag as a Specialty pick', async () => {
    const router = renderAt('/hunt/georgia?specification=%5B%22Quota%22%5D');
    await screen.findByText('Also: Quota');
    expect(router.state.location.search).toMatchObject({ specialty: ['Quota'] });
    expect(router.state.location.search).not.toHaveProperty('specification');
  });

  it('switches between public land and statewide, keeping only the shared filters', async () => {
    const user = userEvent.setup();
    const router = renderAt(
      '/hunt/georgia?animal=%5B%22Deer%22%5D&location_name=%5B%22Allatoona%20WMA%22%5D&county=%5B%22Bartow%22%5D',
    );
    await screen.findByText('1 hunt');
    expect(searches.at(-1)).toMatchObject({ scope: 'public', location_name: ['Allatoona WMA'], county: ['Bartow'] });
    expect(screen.getByText('Bartow County')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Public land' })).toBeChecked();

    await user.click(screen.getByRole('radio', { name: 'Statewide' }));
    await waitFor(() => {
      expect(searches.at(-1)).toMatchObject({ scope: 'statewide', animal: ['Deer'] });
    });
    expect(searches.at(-1)?.location_name).toBeUndefined();
    expect(searches.at(-1)?.county).toBeUndefined();
    expect(router.state.location.search).toMatchObject({ scope: 'statewide', animal: ['Deer'] });
    expect(router.state.location.search).not.toHaveProperty('location_name');
    expect(router.state.location.search).not.toHaveProperty('county');

    // The statewide side has no distance filter (its hunts have no place to measure from).
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    const drawer = await screen.findByRole('dialog', { name: 'Filters' });
    expect(within(drawer).getByRole('combobox', { name: 'Animal' })).toBeInTheDocument();
    expect(within(drawer).queryByText(/distance/i)).not.toBeInTheDocument();
  });

  it('opens a shared link with its filters, and drops values the year does not have', async () => {
    const router = renderAt('/hunt/georgia?season=2024&animal=%5B%22Bear%22%2C%22Deer%22%5D');
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ season: 2024, animal: ['Deer'] });
    });
    expect(await screen.findByText(/Not among 2024–2025 public land hunts/)).toHaveTextContent('Bear');
    expect(searches.at(-1)).toMatchObject({ season: ['2024'], animal: ['Deer'] });
  });

  it('shows the server message when the search fails', async () => {
    server.use(
      http.post(ANY_SEARCH, () =>
        HttpResponse.json(
          {
            error: {
              code: 'VALIDATION_FAILED',
              message: 'end_date must be on or after start_date',
              requestId: 'req-42',
            },
          },
          { status: 400 },
        ),
      ),
    );
    renderAt('/hunt/georgia');
    expect(await screen.findByText('end_date must be on or after start_date')).toBeInTheDocument();
    expect(screen.getByText('Reference: req-42')).toBeInTheDocument();
  });
});

describe('SearchPage quick filters (phone row)', () => {
  const bar = async () => screen.findByRole('group', { name: 'Quick filters' });

  it('shows only the buttons that find hunts, and starts a fresh search', async () => {
    const bodies: unknown[] = [];
    server.use(quickFiltersHandler(undefined, bodies));
    const user = userEvent.setup();
    const router = renderAt('/hunt/georgia?weapon=Archery&season=2025');
    const group = await bar();
    expect(await within(group).findByRole('button', { name: 'Bear' })).toHaveAttribute('aria-pressed', 'false');
    expect(within(group).queryByRole('button', { name: 'Turkey' })).not.toBeInTheDocument();
    expect(
      within(group)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Deer', 'Bear', 'Migratory birds', 'Small game']);
    // Counted over the buttons' own search: latest year, public side, Open soon from today.
    const soon = dateWindow('soon', todayIso());
    expect(bodies[0]).toEqual({
      scope: 'public',
      season: ['2026'],
      hide_specialty: true,
      start_date: soon.start,
      end_date: soon.end,
    });

    await user.click(within(group).getByRole('button', { name: 'Bear' }));
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ animal: ['Bear'], when: 'soon' });
    });
    expect(within(group).getByRole('button', { name: 'Bear' })).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => {
      expect(searches.at(-1)).toMatchObject({ animal: ['Bear'], season: ['latest'], start_date: soon.start });
    });
  });

  it('sets a group as animal_group', async () => {
    server.use(
      http.get('*/api/hunts/filters', () => {
        const animals = ['Bear', 'Deer', 'Squirrel'];
        return HttpResponse.json({ ...options(null), animals, animalGroups: animalGroupsOf(animals) });
      }),
    );
    const user = userEvent.setup();
    const router = renderAt('/hunt/georgia');
    await user.click(await within(await bar()).findByRole('button', { name: 'Small game' }));
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ animal_group: ['small-game'], when: 'soon' });
    });
  });

  it('shows Filters before the counts arrive', async () => {
    server.use(http.post('*/api/hunts/quick-filters/search', () => new Promise<never>(() => undefined)));
    renderAt('/hunt/georgia');
    expect(await screen.findByRole('button', { name: 'Filters' })).toBeInTheDocument();
    expect(within(await bar()).queryAllByRole('button')).toHaveLength(0);
  });

  it('says how many filters are active on Filters, and nothing at none', async () => {
    const view = renderAt('/hunt/georgia?when=any');
    expect(await screen.findByRole('button', { name: 'Filters' })).not.toHaveAccessibleDescription();
    await view.navigate({ to: '/', search: { when: 'any', animal: ['Bear'], weapon: ['Archery'] } });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toHaveAccessibleDescription('2 active');
    });
  });

  it('says so when no button finds anything, with a link to the season calendar', async () => {
    server.use(quickFiltersHandler({}));
    renderAt('/hunt/georgia');
    expect(await screen.findByRole('button', { name: 'Filters' })).toBeInTheDocument();
    expect(await screen.findByText(/Nothing open soon/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Season calendar' })).toHaveAttribute(
      'href',
      '/hunt/georgia?view=calendar',
    );
  });

  it('shows every button when the counts fail', async () => {
    server.use(quickFiltersHandler(null));
    renderAt('/hunt/georgia');
    const group = await bar();
    expect(await within(group).findByRole('button', { name: 'Turkey' })).toBeInTheDocument();
    expect(within(group).getAllByRole('button')).toHaveLength(6);
  });
});

describe('SearchPage calendar', () => {
  const asked: Record<string, unknown>[] = [];
  const septemberSpans = [
    // Week of Monday Sep 7: Deer · Archery opens Saturday; Deer · Firearms at two areas closes
    // Wednesday; Bear · Archery runs all week.
    calendarSpan(),
    calendarSpan({
      weapon_type: 'Firearms',
      from: '2026-09-07',
      to: '2026-09-09',
      opens: false,
      closes: true,
      first_open: '2026-08-15',
      last_close: '2026-09-09',
      first_close: '2026-09-09',
      areas: 2,
      // Names the year's filter options know (the List drops the others).
      names: ['Allatoona WMA', 'Paulding Forest WMA'],
    }),
    calendarSpan({
      animal: 'Bear',
      icon: 'bear',
      from: '2026-09-07',
      to: '2026-09-13',
      opens: false,
      first_open: '2026-09-01',
      last_close: '2026-09-30',
      first_close: '2026-09-30',
      areas: 17,
    }),
    // Week of Sep 14: Deer · Archery keeps going from Monday.
    calendarSpan({
      from: '2026-09-14',
      to: '2026-09-20',
      opens: false,
      areas: 2,
      names: ['Allatoona WMA', 'Paulding Forest WMA'],
    }),
  ];
  /** The bars in a section (each a button opening its hunts under it). */
  const barLinks = (section: HTMLElement) => within(section).getAllByRole('button', { name: /; .+, (open|close)/ });
  afterEach(() => {
    asked.length = 0;
    useCalendarReturn.getState().clear();
  });

  it('shows a Monday-first week of bars under a heading per animal, and links a bar to its hunts', async () => {
    server.use(calendarHandler(septemberSpans, { undated: 4 }, asked));
    const user = userEvent.setup();
    const router = renderAt('/hunt/georgia?view=calendar&on=2026-09-10&animal=%5B%22Deer%22%2C%22Bear%22%5D');
    const deer = await screen.findByRole('region', { name: 'Deer' });
    expect(screen.getByRole('heading', { name: 'Sep 7 – 13, 2026' })).toBeInTheDocument();
    // Each animal's heading has its icon.
    expect(within(deer).getByRole('heading', { name: 'Deer' }).querySelector('svg')).not.toBeNull();
    expect(screen.getByRole('region', { name: 'Bear' })).toBeInTheDocument();
    expect(
      within(deer).getByRole('button', {
        name: 'Archery · 138 areas · Opens Sat · until Oct 16; Deer, opens Saturday, Sep 12',
      }),
    ).toBeInTheDocument();
    // A closed bar lists nothing under it, and runs no search.
    expect(within(deer).queryByRole('region', { name: 'Deer · Archery hunts' })).not.toBeInTheDocument();
    // Signed out: no All hunts / My hunts switch, no Friends (DESIGN.md rule 8).
    expect(screen.queryByRole('radio', { name: 'My hunts' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Friends' })).not.toBeInTheDocument();
    // The label's two lines: weapon and place, then what happens this week.
    expect(within(deer).getByText('Firearms · 2 areas')).toBeInTheDocument();
    expect(within(deer).getByText('Closes Wed · since Aug 15')).toBeInTheDocument();
    // The legend names only the weapons on screen.
    const legend = screen.getByRole('group', { name: 'Weapon colours' });
    expect(within(legend).getByText('Archery')).toBeInTheDocument();
    expect(within(legend).getByText('Firearms')).toBeInTheDocument();
    expect(within(legend).queryByText(/Primitive Weapons/)).not.toBeInTheDocument();
    expect(screen.getByText(/4 matching hunts without published dates are not on the calendar/)).toBeInTheDocument();
    // The week replaces the search's dates; no list search runs.
    expect(asked.at(-1)).toMatchObject({
      season: ['2026'],
      animal: ['Deer', 'Bear'],
      from: '2026-09-07',
      to: '2026-09-13',
    });
    expect(asked.at(-1)).not.toHaveProperty('start_date');
    expect(searches).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Next week' }));
    expect(await screen.findByRole('heading', { name: 'Sep 14 – 20, 2026' })).toBeInTheDocument();
    expect(router.state.location.search).toMatchObject({ on: '2026-09-17' });
    const continuing = await screen.findByRole('button', { name: /^Archery · 2 areas · .*; Deer, open all week/ });

    // A bar opens its hunts in place, under it.
    expect(continuing).toHaveAttribute('aria-expanded', 'false');
    await user.click(continuing);
    expect(continuing).toHaveAttribute('aria-expanded', 'true');
    const drawer = await screen.findByRole('region', { name: 'Deer · Archery hunts' });
    expect(continuing).toHaveAttribute('aria-controls', drawer.id);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await within(drawer).findAllByText('Allatoona WMA')).not.toHaveLength(0);
    expect(searches.at(-1)).toMatchObject({
      animal: ['Deer'],
      weapon: ['Archery'],
      start_date: '2026-09-14',
      end_date: '2026-09-20',
      location_name: ['Allatoona WMA', 'Paulding Forest WMA'],
      limit: 10,
      offset: 0,
    });
    expect(router.state.location.search).toMatchObject({ view: 'calendar', on: '2026-09-17' });

    // "Open all in List" leaves for the List on the bar's days.
    await user.click(within(drawer).getByRole('link', { name: /^Open all in List/ }));
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({
        view: 'list',
        when: 'dates',
        start_date: '2026-09-14',
        end_date: '2026-09-20',
        animal: ['Deer'],
        weapon: ['Archery'],
        location_name: ['Allatoona WMA', 'Paulding Forest WMA'],
      });
    });
  });

  it('pages a busy bar ten hunts at a time, with a filter box', async () => {
    server.use(calendarHandler(septemberSpans, {}, asked));
    server.use(
      http.post('*/api/hunts/search', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        searches.push(body);
        const limit = Number(body.limit);
        const page = Array.from({ length: limit }, (_, i) => ({
          ...hunt(i + 1, 'Deer'),
          location_name: `Area ${String(i + 1).padStart(3, '0')} WMA`,
        }));
        return HttpResponse.json({ ...huntPage(page, { limit }), total: 140, hunt_total: 140 });
      }),
    );
    const user = userEvent.setup();
    renderAt('/hunt/georgia?view=calendar&on=2026-09-10');
    const deer = await screen.findByRole('region', { name: 'Deer' });
    await user.click(within(deer).getByRole('button', { name: /^Archery · 138 areas/ }));
    const list = await within(deer).findByRole('region', { name: 'Deer · Archery hunts' });
    expect(await within(list).findByText('Area 010 WMA')).toBeInTheDocument();
    expect(within(list).queryByText('Area 011 WMA')).not.toBeInTheDocument();
    expect(searches.at(-1)).toMatchObject({ limit: 10 });
    expect((searches.at(-1)?.location_name as string[] | undefined)?.length).toBe(138);

    await user.click(within(list).getByRole('button', { name: /^Show 10 more of / }));
    expect(await within(list).findByText('Area 020 WMA')).toBeInTheDocument();
    expect(searches.at(-1)).toMatchObject({ limit: 20 });

    await user.type(within(list).getByRole('textbox', { name: 'Filter Deer · Archery hunts by area' }), '015');
    await waitFor(() => {
      expect(within(list).queryByText('Area 010 WMA')).not.toBeInTheDocument();
    });
    expect(within(list).getByText('Area 015 WMA')).toBeInTheDocument();
  });

  it('brings the List back to the calendar week it came from, until Clear all', async () => {
    server.use(calendarHandler(septemberSpans, {}, asked));
    const user = userEvent.setup();
    const router = renderAt('/hunt/georgia?view=calendar&on=2026-09-17&animal=%5B%22Deer%22%5D');
    const openList = async () => {
      const bar = await screen.findByRole('button', { name: /^Archery · 2 areas · .*; Deer, open all week/ });
      // Back from the List, the bar is still open.
      if (bar.getAttribute('aria-expanded') === 'false') await user.click(bar);
      const rows = await screen.findByRole('region', { name: 'Deer · Archery hunts' });
      await user.click(within(rows).getByRole('link', { name: /^Open all in List/ }));
    };
    await openList();
    const back = await screen.findByRole('link', { name: 'Back to calendar · Sep 14 – 20, 2026' });

    await user.click(back);
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ view: 'calendar', on: '2026-09-17', animal: ['Deer'] });
    });
    // Back on the calendar, the way back is spent, and the bar is still open.
    await screen.findByRole('region', { name: 'Deer' });
    expect(useCalendarReturn.getState().search).toBeNull();
    expect(await screen.findByRole('button', { name: /^Archery · 2 areas · .*; Deer, open all week/ })).toHaveAttribute(
      'aria-expanded',
      'true',
    );

    await openList();
    expect(await screen.findByRole('link', { name: /^Back to calendar/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear all' }));
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: /^Back to calendar/ })).not.toBeInTheDocument();
    });
  });

  it('keeps only the bars that open, and offers the next opening when the week is empty', async () => {
    server.use(calendarHandler(septemberSpans, { next_open: '2026-09-12' }, asked));
    const user = userEvent.setup();
    const router = renderAt('/hunt/georgia?view=calendar&on=2026-08-25');
    expect(await screen.findByText('Nothing open this week')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next opening: Sat, Sep 12' }));
    const deer = await screen.findByRole('region', { name: 'Deer' });
    expect(barLinks(deer)).toHaveLength(2);
    await user.click(screen.getByRole('radio', { name: 'Opens' }));
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Bear' })).not.toBeInTheDocument();
    });
    expect(barLinks(screen.getByRole('region', { name: 'Deer' }))).toHaveLength(1);
    expect(router.state.location.search).toMatchObject({ on: '2026-09-12', events: 'open' });
  });

  it('folds all but big game in a busy week', async () => {
    // 19 bars: 10 deer (big game) and 9 squirrel, each opening on its own day of the week.
    const busy = [
      ...Array.from({ length: 10 }, (_, i) =>
        calendarSpan({ weapon_type: `Weapon ${String(i)}`, names: [`Deer ${String(i)} WMA`], areas: 1, hunts: 2 }),
      ),
      ...Array.from({ length: 9 }, (_, i) =>
        calendarSpan({
          animal: 'Squirrel',
          icon: 'squirrel',
          weapon_type: `Weapon ${String(i)}`,
          names: [`Squirrel ${String(i)} WMA`],
          areas: 1,
          hunts: 3,
        }),
      ),
    ];
    server.use(calendarHandler(busy, {}, asked));
    const user = userEvent.setup();
    renderAt('/hunt/georgia?view=calendar&on=2026-09-10');
    // Once big game is known (the filter options), only the other sections fold.
    await screen.findByRole('button', { name: /^Squirrel/, expanded: false });
    const deer = screen.getByRole('region', { name: 'Deer' });
    expect(within(deer).getByRole('button', { name: 'Deer' })).toHaveAttribute('aria-expanded', 'true');
    const squirrel = screen.getByRole('region', { name: 'Squirrel' });
    const fold = within(squirrel).getByRole('button', { name: /^Squirrel/ });
    expect(fold).toHaveAttribute('aria-expanded', 'false');
    expect(fold).toHaveTextContent('9 bars · 27 hunts · 9 areas');
    expect(within(squirrel).queryByRole('button', { name: /; Squirrel, / })).not.toBeInTheDocument();
    await user.click(fold);
    expect(within(squirrel).getAllByRole('button', { name: /; Squirrel, / })).toHaveLength(9);
  });

  it('jumps to a month from the rail, which counts the hunts open in each', async () => {
    const railAsked: Record<string, unknown>[] = [];
    server.use(calendarHandler(septemberSpans, {}, asked));
    server.use(
      calendarMonthsHandler(
        [
          { month: '2026-09', open: 300, opens: 40 },
          { month: '2026-10', open: 0, opens: 0 },
        ],
        railAsked,
      ),
    );
    const user = userEvent.setup();
    const router = renderAt('/hunt/georgia?view=calendar&on=2026-09-10&animal=%5B%22Deer%22%5D');
    const rail = await screen.findByRole('group', { name: 'Months' });
    expect(await within(rail).findByRole('button', { name: 'Sep, September 2026, 300 hunts open' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(rail).getByRole('button', { name: 'Oct, October 2026, no hunts open' })).toBeInTheDocument();
    // The whole hunt year's filters, without the week's days.
    expect(railAsked.at(-1)).toMatchObject({ season: ['2026'], animal: ['Deer'] });
    expect(railAsked.at(-1)).not.toHaveProperty('from');
    // Week zoom: the month's first week.
    await user.click(within(rail).getByRole('button', { name: /^Nov, November 2026/ }));
    expect(await screen.findByRole('heading', { name: 'Oct 26 – Nov 1, 2026' })).toBeInTheDocument();
    expect(router.state.location.search).toMatchObject({ on: '2026-11-01' });
  });

  it('shows a month of days, and opens a busy day by kind of hunt, a quiet one at once', async () => {
    const monthAsked: Record<string, unknown>[] = [];
    server.use(calendarMonthHandler({ '2026-09-12': 150, '2026-09-13': 3 }, {}, monthAsked));
    // One day at a time (the drawer's): Sep 12 is busy, Sep 13 quiet.
    server.use(
      http.post('*/api/hunts/calendar/search', async ({ request }) => {
        const body = (await request.json()) as { from: string };
        const spans =
          body.from === '2026-09-12'
            ? [
                calendarSpan({ animal: 'Dove', icon: 'paw', weapon_type: 'Not Specified', hunts: 10, areas: 10 }),
                calendarSpan({ hunts: 140 }),
              ]
            : [calendarSpan({ from: '2026-09-13', to: '2026-09-13', opens: false, hunts: 3, areas: 3 })];
        return HttpResponse.json({ spans, undated: 0, next_open: null });
      }),
    );
    const user = userEvent.setup();
    const router = renderAt('/hunt/georgia?view=calendar&period=month&on=2026-09-10');
    expect(await screen.findByRole('heading', { name: 'September 2026' })).toBeInTheDocument();
    // The grid's six weeks at most, Monday first.
    await waitFor(() => {
      expect(monthAsked.at(-1)).toMatchObject({ from: '2026-08-31', to: '2026-10-04' });
    });

    await user.click(await screen.findByRole('button', { name: /^Saturday, Sep 12: 150 hunts open/ }));
    let drawer = await screen.findByRole('dialog', { name: 'Sat, Sep 12' });
    // Busy: kinds of hunt to open, big game first.
    const kinds = await within(drawer).findByRole('region', { name: 'Hunts by kind' });
    const rows = within(kinds).getAllByRole('button');
    expect(rows.map((b) => b.textContent)).toEqual([
      expect.stringMatching(/^Deer · Archery — 140 hunts/),
      expect.stringMatching(/^Dove — 10 hunts/),
    ]);
    await user.click(rows[1] ?? kinds);
    expect(await within(drawer).findByRole('region', { name: 'Dove hunts' })).toBeInTheDocument();
    // "Not Specified" picks no weapon.
    expect(searches.at(-1)).toMatchObject({ animal: ['Dove'], start_date: '2026-09-12', end_date: '2026-09-12' });
    expect(searches.at(-1)).not.toHaveProperty('weapon');
    await user.click(within(drawer).getByRole('button', { name: 'All of Sep 12' }));
    expect(await within(drawer).findByRole('region', { name: 'Hunts by kind' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Sat, Sep 12' })).not.toBeInTheDocument();
    });
    // Quiet: the hunts at once.
    await user.click(screen.getByRole('button', { name: /^Sunday, Sep 13: 3 hunts open/ }));
    drawer = await screen.findByRole('dialog', { name: 'Sun, Sep 13' });
    expect(await within(drawer).findByRole('region', { name: 'Deer · Archery hunts' })).toBeInTheDocument();
    expect(within(drawer).queryByRole('region', { name: 'Hunts by kind' })).not.toBeInTheDocument();
    expect(router.state.location.search).toMatchObject({ view: 'calendar', period: 'month' });
  });

  it("rings a bar holding the user's Going hunt, and pins the week's plans", async () => {
    server.use(calendarHandler(septemberSpans, {}, asked));
    server.use(meHandler({ config: INVITE_CONFIG, user: meUser({ role: 'user', staff: false }) }));
    server.use(
      ...marksHandlers([huntMark({ location_name: 'Area 003 WMA', days: [{ from: '2026-09-12', to: '2026-09-13' }] })])
        .handlers,
      friendsHandler([]),
      friendMarksHandler(),
    );
    renderAt('/hunt/georgia?view=calendar&on=2026-09-10');
    const deer = await screen.findByRole('region', { name: 'Deer' });
    expect(
      await within(deer).findByRole('button', {
        name: "✓ Going Archery · 138 areas · Opens Sat · until Oct 16; Deer, opens Saturday, Sep 12; you're going",
      }),
    ).toBeInTheDocument();
    expect(within(deer).getByText('✓ Going')).toBeInTheDocument();
    const pinned = screen.getByRole('region', { name: 'Your plans and friends this week' });
    expect(
      within(pinned).getByRole('button', { name: /Area 003 WMA · Deer · Archery · Sep 12–13/ }),
    ).toBeInTheDocument();
    // Signed in: the two modes.
    expect(screen.getByRole('radio', { name: 'My hunts' })).toBeInTheDocument();
  });

  describe('bars open in place', () => {
    // Deer and Bear archery with the same days and ends: their bars are keyed apart by the animal.
    const twins = [
      calendarSpan(),
      calendarSpan({ animal: 'Bear', icon: 'bear', areas: 7, hunts: 7 }),
      calendarSpan({
        weapon_type: 'Firearms',
        from: '2026-09-07',
        to: '2026-09-09',
        opens: false,
        closes: true,
        first_open: '2026-08-15',
        last_close: '2026-09-09',
        first_close: '2026-09-09',
        areas: 2,
        hunts: 2,
        names: ['Allatoona WMA', 'Paulding Forest WMA'],
      }),
    ];
    // Unanchored: a highlighted bar's name starts with its pills.
    const deerBar = () => screen.findByRole('button', { name: /Archery · 138 areas · .*; Deer, / });
    const bearBar = () => screen.findByRole('button', { name: /^Archery · 7 areas · .*; Bear, / });

    it('opens several bars at once, the same days under Deer and Bear apart, and closes them', async () => {
      server.use(calendarHandler(twins, {}, asked));
      const user = userEvent.setup();
      renderAt('/hunt/georgia?view=calendar&on=2026-09-10');
      await user.click(await deerBar());
      expect(await screen.findByRole('region', { name: 'Deer · Archery hunts' })).toBeInTheDocument();
      // Bear's bar has the same weapon, days and ends, yet stays closed.
      expect(await bearBar()).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('region', { name: 'Bear · Archery hunts' })).not.toBeInTheDocument();

      await user.click(await bearBar());
      expect(await screen.findByRole('region', { name: 'Bear · Archery hunts' })).toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Deer · Archery hunts' })).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /^Firearms · 2 areas · .*; Deer, / }));
      expect(await screen.findByRole('region', { name: 'Deer · Firearms hunts' })).toBeInTheDocument();

      // Collapse: its rows go, the others stay.
      await user.click(await deerBar());
      expect(await deerBar()).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('region', { name: 'Deer · Archery hunts' })).not.toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Bear · Archery hunts' })).toBeInTheDocument();
    });

    it('signed out, a row links to its area and has no star or Plan', async () => {
      server.use(calendarHandler(twins, {}, asked));
      const user = userEvent.setup();
      renderAt('/hunt/georgia?view=calendar&on=2026-09-10');
      await user.click(await bearBar());
      const rows = await screen.findByRole('region', { name: 'Bear · Archery hunts' });
      expect(await within(rows).findByRole('link', { name: 'Allatoona WMA' })).toHaveAttribute(
        'href',
        '/hunt/georgia/area/1-allatoona-wma?season=2026',
      );
      expect(within(rows).queryByRole('button', { name: /^Interested/ })).not.toBeInTheDocument();
      expect(within(rows).queryByRole('button', { name: /^Plan / })).not.toBeInTheDocument();
      // Under ten hunts: no filter box, just the count.
      expect(within(rows).queryByRole('textbox')).not.toBeInTheDocument();
      expect(within(rows).getByText('7 hunts at 7 areas')).toBeInTheDocument();
    });

    it('keeps a closure notice on a row', async () => {
      server.use(calendarHandler(twins, {}, asked));
      server.use(
        http.post('*/api/hunts/search', () =>
          HttpResponse.json(
            huntPage([{ ...hunt(1, 'Bear'), notices: [{ kind: 'cwd', counties: ['Jones'] }] }], { limit: 10 }),
          ),
        ),
      );
      const user = userEvent.setup();
      renderAt('/hunt/georgia?view=calendar&on=2026-09-10');
      await user.click(await bearBar());
      const rows = await screen.findByRole('region', { name: 'Bear · Archery hunts' });
      expect(await within(rows).findByRole('button', { name: /^CWD area: / })).toBeInTheDocument();
    });

    describe('signed in', () => {
      // A page of ten areas; the user's Going hunt (id 77, Area 077 WMA) is sixth on it.
      const own = { ...hunt(77, 'Deer'), location_name: 'Area 077 WMA' };
      const page = (body: Record<string, unknown>) => {
        if (body.marks && (body.marks as string[]).includes('going') && !(body.marks as string[]).includes('none')) {
          return huntPage([own], { limit: 50 });
        }
        const limit = Number(body.limit);
        const hunts = Array.from({ length: limit }, (_, i) => ({
          ...hunt(i + 1, 'Deer'),
          location_name: `Area ${String(i + 1).padStart(3, '0')} WMA`,
        }));
        hunts[5] = own;
        return { ...huntPage(hunts, { limit }), total: 140, hunt_total: 140 };
      };
      const signIn = (showMarks?: MarkView[]) => {
        server.use(
          meHandler({
            config: INVITE_CONFIG,
            user: { ...meUser({ role: 'user', staff: false }), ...(showMarks ? { show_marks: showMarks } : {}) },
          }),
          ...marksHandlers([
            huntMark({ hunt_id: 77, location_name: 'Area 077 WMA', days: [{ from: '2026-09-12', to: '2026-09-13' }] }),
          ]).handlers,
          friendsHandler([]),
          friendMarksHandler(),
          http.post('*/api/hunts/search', async ({ request }) => {
            const body = (await request.json()) as Record<string, unknown>;
            searches.push(body);
            return HttpResponse.json(page(body));
          }),
        );
      };

      it("puts the user's own hunt first, and only once", async () => {
        server.use(calendarHandler(twins, {}, asked));
        signIn();
        const user = userEvent.setup();
        renderAt('/hunt/georgia?view=calendar&on=2026-09-10');
        const bar = await screen.findByRole('button', {
          name: /^✓ Going Archery · 138 areas.*; Deer, .*you're going$/,
        });
        await user.click(bar);
        const rows = await screen.findByRole('region', { name: 'Deer · Archery hunts' });
        const links = await within(rows).findAllByRole('link', { name: /^Area \d+ WMA$/ });
        await waitFor(() => {
          expect(within(rows).getAllByRole('link', { name: /^Area \d+ WMA$/ })[0]).toHaveTextContent('Area 077 WMA');
        });
        expect(links.length).toBeGreaterThan(0);
        expect(within(rows).getAllByRole('link', { name: 'Area 077 WMA' })).toHaveLength(1);
        // The second search asks only for the user's marks on the bar.
        expect(searches.find((b) => b.limit === 50)).toMatchObject({
          animal: ['Deer'],
          weapon: ['Archery'],
          marks: ['going', 'interested'],
        });
        // Signed in: the star and Plan on each row.
        expect(within(rows).getAllByRole('button', { name: /^Plan Area 0\d\d WMA/ }).length).toBeGreaterThan(0);
      });

      it('asks for no own hunts when My marks hides Going and Interested', async () => {
        server.use(calendarHandler(twins, {}, asked));
        signIn(['none']);
        const user = userEvent.setup();
        renderAt('/hunt/georgia?view=calendar&on=2026-09-10');
        await user.click(await deerBar());
        const rows = await screen.findByRole('region', { name: 'Deer · Archery hunts' });
        expect(await within(rows).findByRole('link', { name: 'Area 001 WMA' })).toBeInTheDocument();
        expect(searches.some((b) => b.limit === 50)).toBe(false);
      });
    });
  });

  describe('desktop', () => {
    const phone = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    beforeEach(() => {
      // Wide screen: min-width queries match (setup.ts matches max-width ones, a phone).
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: vi.fn((query: string) => ({
          matches: query.includes('min-width'),
          media: query,
          onchange: null,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        })),
      });
    });
    afterEach(() => {
      if (phone) Object.defineProperty(window, 'matchMedia', phone);
    });

    it('shows a week too, with the cap words inside the bars', async () => {
      server.use(calendarHandler(septemberSpans, {}, asked));
      renderAt('/hunt/georgia?view=calendar&on=2026-09-10');
      const deer = await screen.findByRole('region', { name: 'Deer' });
      expect(screen.getByRole('heading', { name: 'Sep 7 – 13, 2026' })).toBeInTheDocument();
      expect(asked.at(-1)).toMatchObject({ from: '2026-09-07', to: '2026-09-13' });
      // Drawn by CSS from `data-word`, so they stay out of the bar's text and spoken name.
      expect(deer.querySelector('[data-word="Opens"]')).not.toBeNull();
      expect(deer.querySelector('[data-word="Closes"]')).not.toBeNull();
      // The Date filter gives way to the calendar's own days.
      expect(screen.queryByRole('radio', { name: 'Open now' })).not.toBeInTheDocument();
    });
  });
});

describe('SearchPage My hunts', () => {
  // Deer archery at Allatoona WMA (Sep 12 – Oct 16), Going on two batches of days; bear archery at
  // Cohutta WMA on Sep 14, Interested; deer firearms in the Northern Zone (no land), Going.
  const marks = [
    huntMark({
      hunt_id: 1,
      days: [
        { from: '2026-09-12', to: '2026-09-16' },
        { from: '2026-09-19', to: '2026-09-20' },
      ],
    }),
    huntMark({
      hunt_id: 2,
      status: 'interested',
      animal: 'Bear',
      icon: 'bear',
      public_land_id: 9,
      location_name: 'Cohutta WMA',
      start_date: '2026-09-14',
      end_date: '2026-09-14',
    }),
    huntMark({
      hunt_id: 3,
      public_land_id: null,
      location_type: 'County Zone',
      location_name: 'Northern Zone',
      weapon_type: 'Firearms',
      start_date: '2026-10-17',
      end_date: '2027-01-01',
    }),
    huntMark({ hunt_id: 4, start_date: null, end_date: null }),
  ];
  const sam = { id: 'u-sam', name: 'Sam', image: null };
  const lee = { id: 'u-lee', name: 'Lee', image: null };
  const signedIn = (friends: FriendMarksResponse = { friends: [], marks: [] }) => {
    server.use(meHandler({ config: INVITE_CONFIG, user: meUser({ role: 'user', staff: false }) }));
    server.use(...marksHandlers(marks).handlers);
    server.use(friendsHandler(friends.friends), friendMarksHandler(friends));
  };
  afterEach(() => {
    useCalendarReturn.getState().clear();
    resetCalendarFriends();
  });

  it('My season has the trips of the hunt year; a Going hunt’s plan sheet puts it on one', async () => {
    signedIn();
    const sent: Sent[] = [];
    const weekend = tripSummary({
      name: 'Allatoona weekend',
      from: '2026-09-19',
      to: '2026-09-20',
      people: [{ ...SAM, id: meUser().id }, DALE],
      hunt_ids: [8],
    });
    server.use(
      ...tripHandlers(() => samTrip(), sent, {
        list: {
          ...NO_TRIPS,
          invites: [
            tripSummary({
              id: 6,
              name: 'Hogs',
              status: 'invited',
              invited_by: KAYLA,
              from: '2027-01-09',
              to: '2027-01-09',
            }),
          ],
          coming: [weekend, tripSummary({ id: 7, name: 'Next fall', from: '2027-09-11', to: '2027-09-12' })],
        },
      }),
    );
    const user = userEvent.setup();
    renderAt('/hunt/georgia?view=calendar&cal=mine&on=2026-09-15');
    await user.click(await screen.findByRole('radio', { name: 'My season' }));
    const trips = await screen.findByRole('region', { name: 'Trips' });
    expect(await within(trips).findByRole('link', { name: 'Open Allatoona weekend' })).toHaveAttribute(
      'href',
      '/trips/5',
    );
    expect(trips).toHaveTextContent('Allatoona weekend · Sep 19–20 · 1 hunt · w/ Dale Hughes');
    expect(trips).toHaveTextContent('Hogs · Jan 9 · Kayla Moss invited you');
    expect(within(trips).queryByText(/Next fall/)).not.toBeInTheDocument();
    expect(within(trips).getByRole('link', { name: 'New trip' })).toHaveAttribute('href', '/trips/new');

    const [plan] = screen.getAllByRole('button', { name: /^Plan Allatoona WMA/ });
    await user.click(plan ?? document.body);
    const sheet = await screen.findByRole('dialog', { name: /^Plan: / });
    await user.click(await within(sheet).findByRole('combobox', { name: 'Trip (optional)' }));
    expect(screen.queryByRole('option', { name: /Next fall/, hidden: true })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('option', { name: 'Allatoona weekend, Sep 19–20', hidden: true }));
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(sent).toEqual([{ route: 'POST items', body: { kind: 'hunt', hunt_id: 1, audience: 'everyone' } }]);
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /^Plan: / })).not.toBeInTheDocument();
    });
  });

  it('opens on the month, with My season beside it and friends to join', async () => {
    // Lee goes on the user's Allatoona hunt on Sep 14–15; Sam goes to Piedmont NWR on Sep 15–17.
    signedIn({
      friends: [lee, sam],
      marks: [
        friendMark({ user_id: lee.id, hunt_id: 1, days: [{ from: '2026-09-14', to: '2026-09-15' }] }),
        friendMark({
          user_id: sam.id,
          hunt_id: 5,
          public_land_id: 11,
          location_name: 'Piedmont NWR',
          days: [{ from: '2026-09-15', to: '2026-09-17' }],
        }),
      ],
    });
    const user = userEvent.setup();
    const router = renderAt('/hunt/georgia?view=calendar&cal=mine&on=2026-09-15');
    // My hunts opens on the month.
    expect(await screen.findByRole('heading', { name: 'September 2026' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Month' })).toBeChecked();
    // The rail: August to May, the month shown pressed.
    const rail = screen.getByRole('group', { name: 'Months' });
    expect(within(rail).getAllByRole('button')).toHaveLength(10);
    expect(
      within(rail).getByRole('button', { name: 'Sep, September 2026, 1 going, 1 on your shortlist, 2 friends’ hunts' }),
    ).toHaveAttribute('aria-pressed', 'true');
    // Lee goes along on the user's hunt; Sam's trip is there to join.
    expect(
      (
        await screen.findAllByRole('button', {
          name: /^Change days: Deer · Archery at Allatoona WMA, Going, .*with Lee/,
        })
      ).length,
    ).toBeGreaterThan(0);
    const trips = screen.getAllByRole('region', { name: 'Friends’ hunts' });
    expect(
      within(trips[0] ?? document.body).getByRole('button', {
        name: /^Join Sam’s hunt: Deer · Archery at Piedmont NWR/,
      }),
    ).toBeInTheDocument();

    // My season: the season in numbers, the shortlist, and the trip to join.
    // On phones My season is a tab of its own.
    await user.click(screen.getByRole('radio', { name: 'My season' }));
    const season = await screen.findByRole('complementary', { name: 'My season' });
    expect(within(season).getByText('3 going · 84 days · 1 with friends · 1 interested')).toBeInTheDocument();
    // Its names link to the area pages; the shortlist is called Interested, as the mark is.
    expect(within(season).getAllByRole('link', { name: 'Allatoona WMA' })[0]).toHaveAttribute(
      'href',
      '/hunt/georgia/area/7-allatoona-wma?season=2026',
    );
    expect(within(season).getByRole('region', { name: 'Interested' })).toBeInTheDocument();
    // Its foot saves the Going hunts as a calendar file (the account menu's file).
    const saved = captureDownloads();
    await user.click(within(season).getByRole('button', { name: 'Export .ics: add my Going hunts to my calendar' }));
    await waitFor(() => {
      expect(saved.map((f) => f.name)).toEqual(['my-going-hunts.ics']);
    });
    // Allatoona's two ranges and the Northern Zone's whole hunt; the undated Going hunt has no event.
    const going = icsEvents(await (saved[0]?.text() ?? Promise.resolve('')));
    expect(going.map((e) => e.UID)).toEqual([
      'going-1-0@calendar.ga-hunts',
      'going-1-1@calendar.ga-hunts',
      'going-3-0@calendar.ga-hunts',
    ]);
    expect(going.every((e) => e.SUMMARY?.startsWith('Going: '))).toBe(true);
    vi.restoreAllMocks();
    expect(
      within(season).getByRole('button', { name: 'Pick days and go: Cohutta WMA, Bear · Archery' }),
    ).toBeInTheDocument();
    await user.click(within(season).getByRole('button', { name: 'Join Sam at Piedmont NWR, Deer · Archery' }));
    const sheet = await screen.findByRole('dialog', { name: /^Plan: / });
    expect(within(sheet).getByRole('radio', { name: 'Going' })).toBeChecked();
    expect(within(sheet).getByText('Piedmont NWR', { exact: false })).toBeInTheDocument();

    // Friends: one friend, or none; never in the URL.
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /^Plan: / })).not.toBeInTheDocument();
    });
    await user.click(
      within(screen.getByRole('radiogroup', { name: 'My hunts view' })).getByRole('radio', { name: 'Calendar' }),
    );
    expect((await screen.findAllByRole('region', { name: 'Friends’ hunts' })).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('combobox', { name: 'Friends' }));
    await user.click(await screen.findByRole('option', { name: '👥 Off', hidden: true }));
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Friends’ hunts' })).not.toBeInTheDocument();
    });
    expect(JSON.stringify(router.state.location.search)).not.toContain('u-sam');
    expect(router.state.location.search).not.toHaveProperty('friends');
  });

  it('asks a visitor to sign in', async () => {
    renderAt('/hunt/georgia?view=calendar&cal=mine');
    expect(await screen.findByText('Sign in to plan your hunts')).toBeInTheDocument();
    // The account menu has its own "Sign in"; this one comes back here.
    const links = screen.getAllByRole('link', { name: 'Sign in' }).map((a) => a.getAttribute('href'));
    expect(links).toContain(`/login?redirect=${encodeURIComponent('/hunt/georgia?view=calendar&cal=mine')}`);
  });

  it("shows the week's marked hunts without the search's filters, and switches to Going only", async () => {
    signedIn();
    const user = userEvent.setup();
    // An Animal filter in the URL doesn't hide the bear hunt here; no calendar search runs.
    const router = renderAt('/hunt/georgia?view=calendar&cal=mine&period=week&on=2026-09-15&animal=%5B%22Deer%22%5D');
    const deer = await screen.findByRole('region', { name: 'Deer' });
    expect(screen.getByRole('heading', { name: 'Sep 14 – 20, 2026' })).toBeInTheDocument();
    // Two targets: the name links to the area page; the bar changes the days.
    expect(
      within(deer).getByRole('button', {
        name: 'Change days: Deer · Archery at Allatoona WMA, Going, Monday, Sep 14 to Wednesday, Sep 16, your days Sep 12–16',
      }),
    ).toBeInTheDocument();
    for (const link of within(deer).getAllByRole('link', { name: 'Allatoona WMA' })) {
      expect(link).toHaveAttribute('href', '/hunt/georgia/area/7-allatoona-wma?season=2026');
    }
    expect(within(deer).getByText('Archery · your days Sep 19–20')).toBeInTheDocument();
    const bear = screen.getByRole('region', { name: 'Bear' });
    expect(within(bear).getByRole('link', { name: 'Cohutta WMA' })).toBeInTheDocument();
    expect(
      within(bear).getByRole('button', { name: /^Change days: Bear · Archery at Cohutta WMA, Interested/ }),
    ).toBeInTheDocument();
    expect(screen.getByText('1 marked hunt has no dates yet.')).toBeInTheDocument();
    // The filters step aside.
    expect(screen.queryByRole('button', { name: 'Filters' })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Active filters' })).not.toBeInTheDocument();
    expect(searches).toHaveLength(0);

    await user.click(screen.getByRole('radio', { name: 'Going' }));
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Bear' })).not.toBeInTheDocument();
    });
    expect(router.state.location.search).toMatchObject({ cal: 'mine', mine: 'going' });
  });

  it('stacks the weeks of a month, and leads a hunt without a land to the List and back', async () => {
    signedIn();
    const user = userEvent.setup();
    const router = renderAt('/hunt/georgia?view=calendar&cal=mine&period=month&on=2026-09-10');
    expect(await screen.findByRole('heading', { name: 'September 2026' })).toBeInTheDocument();
    await screen.findAllByRole('region', { name: 'Deer' });
    // Five weeks (Aug 31 to Oct 4): the first and the last two have nothing.
    expect(screen.getAllByText('Nothing planned')).toHaveLength(3);
    expect(screen.getAllByRole('region', { name: 'Deer' })).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(await screen.findByRole('heading', { name: 'October 2026' })).toBeInTheDocument();
    expect(router.state.location.search).toMatchObject({ on: '2026-10-01', period: 'month' });
    // The zone's range runs on over several weeks: a name in each.
    const [zone] = await screen.findAllByRole('link', { name: 'Northern Zone' });
    if (!zone) throw new Error('no Northern Zone link');
    expect(zone.getAttribute('href')).toContain('location_name=%5B%22Northern+Zone%22%5D');
    await user.click(zone);
    // (The List then drops the zone's name: this test's filter options don't know it.)
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({
        view: 'list',
        scope: 'statewide',
        season: 2026,
        when: 'dates',
        start_date: '2026-10-17',
        end_date: '2027-01-01',
        animal: ['Deer'],
        weapon: ['Firearms'],
      });
    });
    await user.click(await screen.findByRole('link', { name: 'Back to My hunts · October 2026' }));
    await waitFor(() => {
      expect(router.state.location.search).toEqual({
        view: 'calendar',
        cal: 'mine',
        period: 'month',
        on: '2026-10-01',
      });
    });
  });

  describe("a bar's small calendar", () => {
    const open = async (user: ReturnType<typeof userEvent.setup>) => {
      renderAt('/hunt/georgia?view=calendar&cal=mine&period=week&on=2026-09-15');
      const bear = await screen.findByRole('region', { name: 'Bear' });
      await user.click(within(bear).getByRole('button', { name: /^Change days: Bear · Archery at Cohutta WMA/ }));
      return screen.findByRole('dialog', { name: 'Change days: Cohutta WMA' });
    };

    it('changes Interested to Going and a day, and saves', async () => {
      signedIn();
      const puts: unknown[] = [];
      server.use(
        http.put('*/api/me/marks/:huntId', async ({ request }) => {
          puts.push(await request.json());
          return HttpResponse.json(huntMark({ hunt_id: 2, status: 'going' }));
        }),
      );
      const user = userEvent.setup();
      const dialog = await open(user);
      expect(await within(dialog).findByRole('link', { name: 'Cohutta WMA' })).toHaveAttribute(
        'href',
        '/hunt/georgia/area/9-cohutta-wma?season=2026',
      );
      expect(within(dialog).getByRole('radio', { name: 'Interested' })).toBeChecked();
      await user.click(within(dialog).getByRole('radio', { name: 'Going' }));
      // Its one day is the whole hunt here; the calendar opens on the bar's month.
      await user.click(await within(dialog).findByRole('button', { name: '14 September 2026' }));
      await user.click(within(dialog).getByRole('button', { name: 'Save' }));
      await waitFor(() => {
        expect(puts).toEqual([{ status: 'going', days: null }]);
      });
      expect(screen.queryByRole('dialog', { name: 'Change days: Cohutta WMA' })).not.toBeInTheDocument();
    });

    it('closes without saving, and hands the whole hunt to the full sheet', async () => {
      signedIn();
      const puts: unknown[] = [];
      server.use(
        http.put('*/api/me/marks/:huntId', async ({ request }) => {
          puts.push(await request.json());
          return HttpResponse.json(huntMark());
        }),
      );
      const user = userEvent.setup();
      let dialog = await open(user);
      await user.click(await within(dialog).findByRole('radio', { name: 'Going' }));
      await user.click(within(dialog).getByRole('button', { name: 'Close without saving' }));
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: 'Change days: Cohutta WMA' })).not.toBeInTheDocument();
      });
      expect(puts).toHaveLength(0);

      // Whole hunt, then "more…": the full sheet on every day of the hunt, Going.
      dialog = await open(user);
      await user.click(await within(dialog).findByRole('radio', { name: 'Going' }));
      await user.click(await within(dialog).findByRole('button', { name: 'Whole hunt' }));
      await user.click(within(dialog).getByRole('button', { name: 'Invite friends, more…' }));
      const sheet = await screen.findByRole('dialog', { name: /^Plan: Bear · Archery/ });
      expect(within(sheet).getByRole('radio', { name: 'Going' })).toBeChecked();
      expect(within(sheet).getByText(/^Picked: 1 day · /)).toBeInTheDocument();
      expect(puts).toHaveLength(0);
    });

    it('puts the bar back when the save fails', async () => {
      signedIn();
      server.use(http.put('*/api/me/marks/:huntId', () => HttpResponse.json({ error: 'nope' }, { status: 500 })));
      const user = userEvent.setup();
      const dialog = await open(user);
      await user.click(await within(dialog).findByRole('radio', { name: 'Going' }));
      await user.click(within(dialog).getByRole('button', { name: 'Save' }));
      // The optimistic Going bar goes back to Interested.
      expect(
        await screen.findByRole('button', { name: /^Change days: Bear · Archery at Cohutta WMA, Interested/ }),
      ).toBeInTheDocument();
      // And says so (cleared after: the message would outlive this test).
      expect(await screen.findByText('Could not save your mark. Try again.')).toBeInTheDocument();
      notifications.clean();
    });
  });

  it('says so when nothing is marked in the hunt year', async () => {
    server.use(meHandler({ config: INVITE_CONFIG, user: meUser({ role: 'user', staff: false }) }));
    server.use(...marksHandlers([]).handlers);
    renderAt('/hunt/georgia?view=calendar&cal=mine');
    expect(await screen.findByText('No Going or Interested hunts in this hunt year')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Find hunts to mark' })).toBeInTheDocument();
  });
});

describe('SearchPage (desktop hide filters)', () => {
  const phone = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  beforeEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: query.includes('min-width'),
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });
  afterEach(() => {
    if (phone) Object.defineProperty(window, 'matchMedia', phone);
  });

  it('hides and restores the desktop filters sidebar and remembers it', async () => {
    const user = userEvent.setup();
    renderAt('/hunt/georgia?when=any&animal=%5B%22Bear%22%5D');

    const sidebar = await screen.findByRole('navigation', { name: 'Filters' });
    expect(sidebar).toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: 'Filters' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAttribute('aria-controls', 'filters-panel');

    await user.click(toggle);
    await waitFor(() => {
      expect(screen.queryByRole('navigation', { name: 'Filters' })).not.toBeInTheDocument();
    });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('group', { name: 'Active filters' })).toHaveTextContent('Bear');
    expect(useUiStore.getState().filtersHidden).toBe(true);
    expect(localStorage.getItem('ga-hunts-ui')).toContain('"filtersHidden":true');

    await user.click(toggle);
    expect(await screen.findByRole('navigation', { name: 'Filters' })).toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(useUiStore.getState().filtersHidden).toBe(false);
  });

  it('hides the sidebar from its own heading, remembers it, and moves focus to Filters', async () => {
    const user = userEvent.setup();
    renderAt('/hunt/georgia?when=any&animal=%5B%22Bear%22%5D');

    const sidebar = await screen.findByRole('navigation', { name: 'Filters' });
    expect(within(sidebar).getByRole('heading', { level: 2, name: 'Filters' })).toBeInTheDocument();
    await user.click(within(sidebar).getByRole('button', { name: 'Hide filters' }));
    await waitFor(() => {
      expect(screen.queryByRole('navigation', { name: 'Filters' })).not.toBeInTheDocument();
    });
    const toggle = screen.getByRole('button', { name: 'Filters' });
    expect(toggle).toHaveFocus();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(useUiStore.getState().filtersHidden).toBe(true);
  });

  it('does not show the desktop Filters button on My hunts', async () => {
    server.use(meHandler({ config: INVITE_CONFIG, user: meUser({ role: 'user', staff: false }) }));
    server.use(...marksHandlers([]).handlers);
    renderAt('/hunt/georgia?view=calendar&cal=mine');
    expect(await screen.findByText('No Going or Interested hunts in this hunt year')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Filters' })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Filters' })).not.toBeInTheDocument();
  });
});

describe('SearchPage (P1 regressions)', () => {
  afterEach(() => {
    onlineManager.setOnline(true);
  });

  it('renders only one visible heading per CollapsibleFilter section while preserving accessible names', async () => {
    const user = userEvent.setup();
    renderAt('/hunt/georgia?animal=%5B%22Deer%22%5D');
    await screen.findByText('1 hunt');

    await user.click(screen.getByRole('button', { name: 'Filters' }));
    const drawer = await screen.findByRole('dialog', { name: 'Filters' });

    await user.click(within(drawer).getByRole('button', { name: 'Location type, All' }));
    expect(within(drawer).getAllByText('Location type')).toHaveLength(1);
    expect(await within(drawer).findByRole('combobox', { name: 'Location type' })).toBeInTheDocument();

    await user.click(within(drawer).getByRole('button', { name: /^Specialty hunts/ }));
    expect(within(drawer).getAllByText('Specialty hunts')).toHaveLength(1);
    expect(await within(drawer).findByRole('group', { name: 'Specialty hunts' })).toBeInTheDocument();

    await user.click(within(drawer).getByRole('button', { name: /Hunt specifics/ }));
    expect(within(drawer).getAllByText('Hunt specifics')).toHaveLength(1);
    expect(await within(drawer).findByRole('group', { name: 'Hunt specifics' })).toBeInTheDocument();
  });

  it('evicts cached location-bearing queries when user location is cleared', async () => {
    const user = userEvent.setup();
    const queryClient = createQueryClient({ retry: false });
    useUiStore.setState({ userLocation: { lat: 33.749, lon: -84.388, source: 'gps' } });
    queryClient.setQueryData(['hunts', 'anon', { season: ['2026'], lat: 33.749, lon: -84.388 }], { total: 1 });
    queryClient.setQueryData(['locations', 'anon', { season: ['2026'], lat: 33.749, lon: -84.388 }], { features: [] });
    queryClient.setQueryData(['hunts', 'anon', { season: ['2026'] }], { total: 2 });

    renderAt('/hunt/georgia?when=any', queryClient);
    await screen.findByRole('button', { name: 'Filters' });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    const drawer = await screen.findByRole('dialog', { name: 'Filters' });
    await user.click(within(drawer).getByRole('button', { name: 'Distance from me, Any distance' }));
    await user.click(await within(drawer).findByRole('button', { name: 'Clear' }));

    await waitFor(() => {
      expect(
        queryClient.getQueryData(['hunts', 'anon', { season: ['2026'], lat: 33.749, lon: -84.388 }]),
      ).toBeUndefined();
      expect(
        queryClient.getQueryData(['locations', 'anon', { season: ['2026'], lat: 33.749, lon: -84.388 }]),
      ).toBeUndefined();
    });
    expect(queryClient.getQueryData(['hunts', 'anon', { season: ['2026'] }])).toEqual({ total: 2 });
  });

  it('shows a retry alert in MyHuntsPane when /api/me fails instead of claiming signed out', async () => {
    const user = userEvent.setup();
    server.use(
      http.get(
        '*/api/me',
        () => HttpResponse.json({ error: { code: 'INTERNAL', message: 'Me failed' } }, { status: 500 }),
        {
          once: true,
        },
      ),
    );
    renderAt('/hunt/georgia?view=calendar&cal=mine');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not check sign-in status');
    expect(screen.queryByText('Sign in to plan your hunts')).not.toBeInTheDocument();

    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Sign in to plan your hunts')).toBeInTheDocument();
  });

  it('shows OfflineUnavailableState when offline without cached search results', async () => {
    onlineManager.setOnline(false);
    try {
      renderAt('/hunt/georgia?when=any&animal=%5B%22Bear%22%5D');
      expect(await screen.findByText('Not saved offline')).toBeInTheDocument();
      expect(screen.getByText("You're offline and this view wasn't saved yet.")).toBeInTheDocument();
    } finally {
      onlineManager.setOnline(true);
    }
  });
});

describe('SearchPage Availability', () => {
  // Seen on Sunday, Dec 20, 2026; the owner's example is free Dec 24 – Jan 3 (eleven days).
  const holiday = [{ from: '2026-12-24', to: '2027-01-03' }];
  const signedIn = (days: typeof holiday = [], marks: ReturnType<typeof huntMark>[] = []) => {
    const free = freeDaysHandlers(days);
    const asked: Record<string, unknown>[] = [];
    server.use(meHandler({ config: INVITE_CONFIG, user: meUser({ role: 'user', staff: false }) }));
    server.use(...marksHandlers(marks).handlers, ...free.handlers, friendsHandler([]));
    server.use(calendarRangesHandler(undefined, asked));
    return { free: free.state, asked };
  };
  const day = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}:`) });
  const showPanel = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(
      within(screen.getByRole('radiogroup', { name: 'Availability view' })).getByRole('radio', {
        name: 'My free dates',
      }),
    );
    return screen.findByRole('complementary', { name: 'My free dates' });
  };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T10:00:00'));
  });
  afterEach(() => {
    vi.useRealTimers();
    useCalendarReturn.getState().clear();
    notifications.clean();
  });

  it('drops a first day that waits for its last when someone else is signed in by then', async () => {
    const { free } = signedIn();
    const user = userEvent.setup();
    const queryClient = createQueryClient({ retry: false });
    renderAt('/hunt/georgia?view=calendar&cal=availability&on=2026-12-24', queryClient);
    await user.click(await screen.findByRole('button', { name: /^Thu 24 Dec:/ }));
    expect(screen.getByText('Free from Thu, Dec 24. Now pick your last free day.')).toBeInTheDocument();

    server.use(
      meHandler({ config: INVITE_CONFIG, user: meUser({ id: 'u2', name: 'Dale', role: 'user', staff: false }) }),
    );
    await queryClient.invalidateQueries({ queryKey: ['me'] });
    expect(await screen.findByText(/^Pick the first and last day you can hunt\./)).toBeInTheDocument();
    // The next person's tap is a first day of their own.
    await user.click(day('Sat 26 Dec'));
    expect(screen.getByText('Free from Sat, Dec 26. Now pick your last free day.')).toBeInTheDocument();
    expect(free.patches).toHaveLength(0);
  });

  it('marks free days with two taps, counts their hunts, and opens the List on their dates', async () => {
    const { free, asked } = signedIn();
    const user = userEvent.setup();
    renderAt('/hunt/georgia?view=calendar&cal=availability&on=2026-12-24&animal=%5B%22Deer%22%5D');
    expect(await screen.findByRole('heading', { name: 'December 2026' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Month' })).toBeChecked();
    // Days before today can't be picked.
    expect(day('Sat 19 Dec')).toBeDisabled();

    // The first day waits for its last; Escape drops it.
    await user.click(day('Thu 24 Dec'));
    expect(screen.getByText('Free from Thu, Dec 24. Now pick your last free day.')).toBeInTheDocument();
    expect(day('Thu 24 Dec')).toHaveAccessibleName('Thu 24 Dec: first free day, pick your last');
    await user.keyboard('{Escape}');
    expect(screen.getByText(/^Pick the first and last day you can hunt\./)).toBeInTheDocument();
    expect(free.patches).toHaveLength(0);

    // First day, then the last in the next month: one change, every day between.
    await user.click(day('Thu 24 Dec'));
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(await screen.findByRole('heading', { name: 'January 2027' })).toBeInTheDocument();
    await user.click(day('Sun 3 Jan'));
    await waitFor(() => {
      expect(free.patches).toEqual([{ add: holiday }]);
    });
    expect(day('Sun 3 Jan')).toHaveAttribute('aria-pressed', 'true');
    // The rail counts the free days per month.
    const rail = screen.getByRole('group', { name: 'Months' });
    expect(within(rail).getByRole('button', { name: /^Dec, December 2026, .*8 days free$/ })).toBeInTheDocument();
    expect(within(rail).getByRole('button', { name: /^Jan, January 2027, .*3 days free$/ })).toBeInTheDocument();

    // The set's count comes with the search's animal; the panel's button opens the List on its dates.
    await waitFor(() => {
      expect(asked.at(-1)).toMatchObject({ animal: ['Deer'], ranges: holiday });
    });
    const panel = await showPanel(user);
    expect(within(panel).getByText('11 days free · 0 days booked')).toBeInTheDocument();
    const show = await within(panel).findByRole('link', { name: 'Show 11 hunts, Dec 24 – Jan 3 · 11 days' });
    const href = new URL(show.getAttribute('href') ?? '', 'http://x');
    expect(Object.fromEntries(href.searchParams)).toEqual({
      view: 'list',
      when: 'dates',
      start_date: '2026-12-24',
      end_date: '2027-01-03',
      animal: '["Deer"]',
    });
  });

  it('takes a free day off, leaves booked days out, and clears or fills the weekends shown', async () => {
    // Going at Allatoona WMA on Dec 28 only.
    const going = huntMark({
      hunt_id: 1,
      start_date: '2026-12-26',
      end_date: '2026-12-31',
      days: [{ from: '2026-12-28', to: '2026-12-28' }],
    });
    const { free } = signedIn(holiday, [going]);
    const user = userEvent.setup();
    renderAt('/hunt/georgia?view=calendar&cal=availability&on=2026-12-24');
    expect(await screen.findByRole('heading', { name: 'December 2026' })).toBeInTheDocument();
    await waitFor(() => {
      expect(day('Tue 29 Dec')).toHaveAttribute('aria-pressed', 'true');
    });
    expect(day('Mon 28 Dec')).toHaveAccessibleName('Mon 28 Dec: booked, Allatoona WMA');
    expect(day('Mon 28 Dec')).toHaveAttribute('aria-pressed', 'false');

    // One tap takes a free day off.
    await user.click(day('Tue 29 Dec'));
    await waitFor(() => {
      expect(day('Tue 29 Dec')).toHaveAttribute('aria-pressed', 'false');
    });
    expect(free.patches).toEqual([{ remove: [{ from: '2026-12-29', to: '2026-12-29' }] }]);

    // Clear takes every free day shown off; All weekends marks the Saturdays and Sundays from today.
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => {
      expect(free.days).toEqual([]);
    });
    expect(free.patches.at(-1)).toEqual({ remove: [{ from: '2026-11-30', to: '2027-01-03' }] });
    await user.click(screen.getByRole('button', { name: 'All weekends' }));
    await waitFor(() => {
      expect(free.patches.at(-1)).toEqual({
        add: [
          { from: '2026-12-20', to: '2026-12-20' },
          { from: '2026-12-26', to: '2026-12-27' },
          { from: '2027-01-02', to: '2027-01-03' },
        ],
      });
    });
  });

  it('puts the days back when a save fails', async () => {
    const { free } = signedIn(holiday);
    const user = userEvent.setup();
    renderAt('/hunt/georgia?view=calendar&cal=availability&on=2026-12-24');
    await screen.findByRole('heading', { name: 'December 2026' });
    await waitFor(() => {
      expect(day('Tue 29 Dec')).toHaveAttribute('aria-pressed', 'true');
    });
    free.fail = true;
    await user.click(day('Tue 29 Dec'));
    expect(await screen.findByText('Could not save your free days. Try again.')).toBeInTheDocument();
    await waitFor(() => {
      expect(day('Tue 29 Dec')).toHaveAttribute('aria-pressed', 'true');
    });
    expect(free.days).toEqual(holiday);
  });

  it('warns that a whole long Going hunt takes free days, and opens its plan sheet', async () => {
    // Going on the whole of the Northern Zone's firearms season, Oct 17 – Jan 1.
    const zone = huntMark({
      hunt_id: 3,
      public_land_id: null,
      location_type: 'County Zone',
      location_name: 'Northern Zone',
      weapon_type: 'Firearms',
      start_date: '2026-10-17',
      end_date: '2027-01-01',
    });
    // Booked counts the whole hunt; the card names the free days it takes (Dec 24 – Jan 1).
    signedIn(holiday, [zone]);
    const user = userEvent.setup();
    renderAt('/hunt/georgia?view=calendar&cal=availability&on=2026-12-24');
    await screen.findByRole('heading', { name: 'December 2026' });
    const panel = await showPanel(user);
    expect(await within(panel).findByText('2 days free · 77 days booked')).toBeInTheDocument();
    expect(within(panel).getByText('Northern Zone takes 9 free days')).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Pick days at Northern Zone' }));
    expect(await screen.findByRole('dialog', { name: /^Plan: / })).toBeInTheDocument();
  });

  it('asks a visitor to sign in, and keeps free days out of the URL', async () => {
    const router = renderAt('/hunt/georgia?view=calendar&cal=availability');
    expect(await screen.findByText('Sign in to plan your hunts')).toBeInTheDocument();
    const links = screen.getAllByRole('link', { name: 'Sign in' }).map((a) => a.getAttribute('href'));
    expect(links).toContain(`/login?redirect=${encodeURIComponent('/hunt/georgia?view=calendar&cal=availability')}`);
    expect(router.state.location.search).toEqual({ view: 'calendar', cal: 'availability' });
  });
});
