import type { QueryClient } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FilterOptions, HarvestStatsResponse, HuntSearchResponse, PublicLandDto } from '../../src/api/client';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import type { MeUser } from '../../src/auth/session';
import { markVisible, type HuntMarkDto, type MarkView } from '../../src/marks/marks';
import {
  friendMark,
  friendMarksHandler,
  huntMark,
  INVITE_CONFIG,
  invitesHandlers,
  marksHandlers,
  meHandler,
  meUser,
} from '../msw/auth';
import { captureDownloads, icsEvents } from '../download';
import { harvestStat } from '../msw/harvest';
import { animalGroupsOf, huntDto, huntPage } from '../msw/hunts';
import { quickFiltersHandler } from '../msw/quickFilters';
import { IN_SEASON } from '../msw/season';
import { samTrip, tripHandlers, tripSummary, type Sent } from '../msw/trips';

/** Quick filter count bodies the header sent, newest last. */
const quickBodies: Record<string, unknown>[] = [];

/** The signed-in test user's marks, as the marks handlers keep them (null signed out). */
let marksState: { marks: HuntMarkDto[] } | null = null;

vi.mock('../../src/components/area/AreaMap', () => ({ default: () => <div>Area map</div> }));

const OPTIONS: FilterOptions = {
  seasons: [2025, 2026],
  locationTypes: ['WMA'],
  locationNames: ['Allatoona WMA', 'Paulding Forest WMA'],
  animals: ['Bear', 'Deer'],
  weaponTypes: ['Archery'],
  specifications: [],
  dateRange: { min: '2026-08-15', max: '2027-06-30' },
  weaponOrder: ['Archery', 'Primitive Weapons', 'Firearms'],
  recommendAnimals: ['Deer', 'Bear', 'Turkey'],
  trophyAnimals: ['Deer'],
  landChanges: [],
  statsUrl: null,
  assistantUrl: null,
  contactEmail: null,
  ...IN_SEASON,
  quickFilters: [],
  publicLands: [
    { id: 1, name: 'Allatoona WMA' },
    { id: 2, name: 'Paulding Forest WMA' },
  ],
  animalGroups: animalGroupsOf(['Bear', 'Deer']),
};

const HUNTS = [
  huntDto({ id: 1 }),
  huntDto({ id: 2, public_land_id: 2, location_name: 'Paulding Forest WMA', animal: 'Bear' }),
];

/** Allatoona WMA's area page. */
const AREA_LAND: PublicLandDto = {
  id: 1,
  name: 'Allatoona WMA',
  locationType: 'WMA',
  counties: ['Bartow'],
  zones: [],
  point: null,
  outline: [],
  rut: null,
  notices: [],
  nearbyHarvest: { bear: null, turkey: null },
  trophy: {
    antlers: null,
    place: null,
    scored_areas: 0,
    county_records: [],
    publishers: { list: 'Georgia Outdoor News', registry: 'Georgia DNR' },
  },
  dnrInfo: null,
  mast: null,
  feralHogs: { status: 'unknown', animal: 'Feral Hog', sections_without: [] },
  corps: null,
  outlineSource: null,
  areas: [],
  changes: [],
  access: null,
};

/** With animals picked, the results are a card per hunt, each with its star and Plan. */
const DEER_AND_BEAR = `/hunt/georgia?when=any&animal=${encodeURIComponent('["Deer","Bear"]')}`;

/** Search request bodies the page sent, newest last. */
const searches: Record<string, unknown>[] = [];

const server = setupServer(
  quickFiltersHandler(undefined, quickBodies),
  http.get('*/api/hunts/filters', () => HttpResponse.json(OPTIONS)),
  http.post('*/api/hunts/search', async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    searches.push(body);
    // A stand-in for the API: `marks` keeps the hunts whose mark (in the marks handlers' state) it shows.
    const shown = body.marks as MarkView[] | undefined;
    const statusOf = (id: number) => marksState?.marks.find((m) => m.hunt_id === id)?.status ?? null;
    const hunts = shown ? HUNTS.filter((h) => markVisible(shown, statusOf(h.id))) : HUNTS;
    const response: HuntSearchResponse = huntPage(hunts, { limit: 25 });
    return HttpResponse.json(response);
  }),
  http.post('*/api/hunts/locations/search', () =>
    HttpResponse.json({ type: 'FeatureCollection', features: [], unmapped: 0 }),
  ),
);

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  server.resetHandlers();
  searches.length = 0;
  marksState = null;
});
afterAll(() => {
  server.close();
});

function signedIn(user: Partial<MeUser> = {}, marks = [huntMark({ hunt_id: 1, status: 'interested' })]) {
  const handlers = marksHandlers(marks);
  marksState = handlers.state;
  server.use(
    meHandler({ config: INVITE_CONFIG, user: meUser({ role: 'user', staff: false, ...user }) }),
    ...handlers.handlers,
  );
  return handlers.state;
}

type User = ReturnType<typeof userEvent.setup>;

/** Opens one hunt's plan sheet from its plan button. */
async function openPlan(user: User, button: RegExp): Promise<HTMLElement> {
  await user.click(screen.getByRole('button', { name: button }));
  return screen.findByRole('dialog', { name: /^Plan: / });
}

/** Opens the plan sheet, picks a mark and saves (the sheet closes once saved). */
async function plan(user: User, button: RegExp, choice: string): Promise<void> {
  const sheet = await openPlan(user, button);
  await user.click(within(sheet).getByRole('radio', { name: choice }));
  await user.click(within(sheet).getByRole('button', { name: /^Save/ }));
}

let router: ReturnType<typeof createAppRouter>;
function renderAt(url: string): QueryClient {
  const queryClient = createQueryClient({ retry: false });
  router = createAppRouter(url);
  render(<App router={router} queryClient={queryClient} />);
  return queryClient;
}

describe('hunt marks', () => {
  it('shows no mark buttons and sends no "marks" when signed out', async () => {
    server.use(meHandler());
    renderAt(DEER_AND_BEAR);
    expect(await screen.findByText('2 hunts')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Plan / })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Interested: / })).not.toBeInTheDocument();
    expect(searches.every((b) => !('marks' in b))).toBe(true);
  });

  it('shortlists a hunt with one tap of its star, and takes it off again', async () => {
    const user = userEvent.setup();
    const state = signedIn();
    renderAt(DEER_AND_BEAR);
    // Hunt 1 is already Interested; hunt 2 isn't marked.
    const allatoona = await screen.findByRole('button', { name: /^Interested: Allatoona WMA, Deer · Archery/ });
    await waitFor(() => {
      expect(allatoona).toHaveAttribute('aria-pressed', 'true');
    });
    const paulding = screen.getByRole('button', { name: /^Interested: Paulding Forest WMA/ });
    expect(paulding).toHaveAttribute('aria-pressed', 'false');

    await user.click(paulding);
    await waitFor(() => {
      expect(state.marks.map((m) => [m.hunt_id, m.status])).toContainEqual([2, 'interested']);
    });
    expect(screen.getByRole('button', { name: /^Interested: Paulding Forest WMA/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(screen.getByRole('button', { name: /^Interested: Allatoona WMA/ }));
    await waitFor(() => {
      expect(state.marks.map((m) => m.hunt_id)).toEqual([2]);
    });
  });

  it('marks a hunt from its plan sheet, replaces and clears the mark', async () => {
    const user = userEvent.setup();
    const state = signedIn();
    renderAt(DEER_AND_BEAR);
    await screen.findByRole('button', { name: /^Plan Paulding Forest WMA, Bear · Archery/ });
    // The sheet starts on Going: "Plan" is for going.
    const sheet = await openPlan(user, /^Plan Paulding Forest WMA, Bear · Archery/);
    expect(within(sheet).getByRole('radio', { name: 'Going' })).toBeChecked();
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('button', { name: /^Going: Paulding Forest WMA/ })).toBeVisible();
    expect(state.marks.map((m) => [m.hunt_id, m.status])).toContainEqual([2, 'going']);
    // Going needs no star: its mark is more than a shortlist.
    expect(screen.queryByRole('button', { name: /^Interested: Paulding Forest WMA/ })).not.toBeInTheDocument();

    await plan(user, /^Going: Paulding Forest WMA/, 'Not marked');
    expect(await screen.findByRole('button', { name: /^Plan Paulding Forest WMA/ })).toBeVisible();
    expect(state.marks.map((m) => m.hunt_id)).toEqual([1]);
  });

  it('marks every hunt of a cluster card, which reads Mixed while they differ', async () => {
    const user = userEvent.setup();
    const state = signedIn({}, [huntMark({ hunt_id: 11, status: 'interested' })]);
    const animals = ['Bear', 'Deer', 'Rabbit', 'Squirrel'];
    const small = [
      huntDto({ id: 11, animal: 'Squirrel', weapon_type: 'Small Game Weapons' }),
      huntDto({ id: 12, animal: 'Rabbit', weapon_type: 'Small Game Weapons' }),
    ];
    server.use(
      http.get('*/api/hunts/filters', () =>
        HttpResponse.json({ ...OPTIONS, animals, animalGroups: animalGroupsOf(animals) }),
      ),
      http.post('*/api/hunts/search', () =>
        HttpResponse.json(
          huntPage(small, {
            limit: 25,
            total: 1,
            hunt_total: 2,
            clusters: [{ group: 'small-game', label: 'Small game', hunt_ids: [11, 12] }],
          }),
        ),
      ),
    );
    renderAt('/hunt/georgia?when=any&animal_group=%5B%22small-game%22%5D');
    expect(await screen.findByText('1 result · 2 hunts')).toBeInTheDocument();
    expect(screen.getByText('Small game: Squirrel, Rabbit · Small Game Weapons')).toBeVisible();

    // Squirrel is Interested, Rabbit isn't marked.
    expect(
      await screen.findByRole('button', { name: /^Marked differently: Allatoona WMA, Small game/ }),
    ).toHaveTextContent('Mixed');
    await plan(user, /^Marked differently: Allatoona WMA, Small game/, 'Going');
    expect(await screen.findByRole('button', { name: /^Going: Allatoona WMA, Small game/ })).toBeVisible();
    await waitFor(() => {
      expect(
        state.marks
          .filter((m) => m.status === 'going')
          .map((m) => m.hunt_id)
          .sort(),
      ).toEqual([11, 12]);
    });
  });

  it('puts a mark back and says so when saving fails', async () => {
    const user = userEvent.setup();
    signedIn();
    server.use(http.put('*/api/me/marks/:huntId', () => HttpResponse.json({ error: {} }, { status: 500 })));
    renderAt(DEER_AND_BEAR);
    await screen.findByRole('button', { name: /^Plan Paulding Forest WMA/ });
    await plan(user, /^Plan Paulding Forest WMA/, 'Going');
    expect(await screen.findByText('Could not save your mark. Try again.')).toBeInTheDocument();
    // The sheet stays open to try again; the card shows no mark.
    expect(screen.getByRole('dialog', { name: /^Plan: / })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Plan Paulding Forest WMA/, hidden: true })).toBeInTheDocument();
  });

  it('filters searches by the account’s choice, with a chip that goes back to the default', async () => {
    const user = userEvent.setup();
    const state = signedIn({ show_marks: ['going'] }, [huntMark({ hunt_id: 1, status: 'going' })]);
    renderAt(DEER_AND_BEAR);
    expect(await screen.findByText('1 hunt')).toBeInTheDocument();
    expect(searches.at(-1)).toMatchObject({ marks: ['going'] });
    // The quick filters count what their buttons would open: marked hunts only.
    await waitFor(() => {
      expect(quickBodies.at(-1)).toMatchObject({ marks: ['going'] });
    });
    // The account menu's avatar says the choice isn't the default.
    expect(screen.getByRole('button', { name: 'Account menu (my marks: only going)' })).toBeInTheDocument();
    const chips = screen.getByRole('group', { name: 'Active filters' });
    expect(within(chips).getByText('Only going')).toBeInTheDocument();

    await user.click(within(chips).getByRole('button', { name: 'Show all hunts' }));
    expect(await screen.findByText('2 hunts')).toBeInTheDocument();
    expect(state.show).toEqual(['none', 'interested', 'going']);
    // Signed in, the default is sent too: it keeps Ignored hunts out.
    expect(searches.at(-1)).toMatchObject({ marks: ['none', 'interested', 'going'] });
    expect(screen.getByRole('button', { name: 'Account menu' })).toBeInTheDocument();
  });

  it('saves the "My marks" choice from the account menu, never unticking the last box', async () => {
    const user = userEvent.setup();
    const state = signedIn();
    renderAt(DEER_AND_BEAR);
    await screen.findByText('2 hunts');
    await user.click(screen.getByRole('button', { name: 'Account menu' }));
    const show = await screen.findByRole('group', { name: 'My marks', hidden: true });
    await user.click(within(show).getByRole('checkbox', { name: 'Not marked', hidden: true }));
    expect(await screen.findByText('1 hunt')).toBeInTheDocument();
    expect(state.show).toEqual(['interested', 'going']);
    expect(searches.at(-1)).toMatchObject({ marks: ['interested', 'going'] });
    await user.click(within(show).getByRole('checkbox', { name: 'Going', hidden: true }));
    await waitFor(() => {
      expect(state.show).toEqual(['interested']);
    });
    expect(within(show).getByRole('checkbox', { name: 'Interested', hidden: true })).toBeDisabled();
  });

  it('adds every Going hunt to a calendar file from the account menu: one event per range of days', async () => {
    const saved = captureDownloads();
    const user = userEvent.setup();
    signedIn({}, [
      huntMark({ hunt_id: 1, status: 'going', days: null }),
      huntMark({
        hunt_id: 2,
        status: 'going',
        location_name: 'Paulding Forest WMA',
        animal: 'Bear',
        days: [
          { from: '2026-09-19', to: '2026-09-20' },
          { from: '2026-10-03', to: '2026-10-03' },
        ],
      }),
      huntMark({ hunt_id: 3, status: 'interested', location_name: 'Dawson Forest WMA' }),
    ]);
    renderAt(DEER_AND_BEAR);
    await screen.findByText('2 hunts');
    await user.click(screen.getByRole('button', { name: 'Account menu' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Add my Going hunts to my calendar', hidden: true }));

    await waitFor(() => {
      expect(saved.map((f) => f.name)).toEqual(['my-going-hunts.ics']);
    });
    // Only the booklet pages need the hunts: one search for the Going ones.
    expect(searches).toContainEqual({ season: ['2026'], marks: ['going'], limit: 1000, offset: 0 });
    const events = icsEvents(await (saved[0]?.text() ?? Promise.resolve('')));
    expect(events.map((e) => [e.SUMMARY, e['DTSTART;VALUE=DATE'], e['DTEND;VALUE=DATE'], e.UID])).toEqual([
      ['Going: Deer · Archery at Allatoona WMA', '20260912', '20261017', 'going-1-0@calendar.ga-hunts'],
      ['Going: Bear · Archery at Paulding Forest WMA', '20260919', '20260921', 'going-2-0@calendar.ga-hunts'],
      ['Going: Bear · Archery at Paulding Forest WMA', '20261003', '20261004', 'going-2-1@calendar.ga-hunts'],
    ]);
    expect(events[0]?.DESCRIPTION).toContain('PDF page 34');
    expect(events[1]?.DESCRIPTION).toContain('Your days: Sep 19 – Sep 20\\, 2026.');
    vi.restoreAllMocks();
  });

  it('leaves ignored hunts out of the area page’s calendar file until they are shown', async () => {
    const saved = captureDownloads();
    const user = userEvent.setup();
    signedIn({}, [huntMark({ hunt_id: 1, status: 'ignored' })]);
    server.use(http.get('*/api/public-lands/:id', () => HttpResponse.json(AREA_LAND)));
    renderAt('/hunt/georgia/area/1');
    expect(await screen.findByText('1 ignored hunt hidden')).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Add to my calendar' }));
    let events = icsEvents(await (saved[0]?.text() ?? Promise.resolve('')));
    expect(events.map((e) => e.UID)).toEqual(['hunt-2-opens@calendar.ga-hunts']);

    await user.click(screen.getByRole('button', { name: 'Show ignored' }));
    await waitFor(() => {
      expect(screen.queryByText('1 ignored hunt hidden')).not.toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: 'Add to my calendar' }));
    events = icsEvents(await (saved[1]?.text() ?? Promise.resolve('')));
    expect(events.map((e) => e.UID)).toEqual(['hunt-1-opens@calendar.ga-hunts', 'hunt-2-opens@calendar.ga-hunts']);
    vi.restoreAllMocks();
  });

  it('ignores a hunt: it leaves the results, and Undo brings it back', async () => {
    const user = userEvent.setup();
    const state = signedIn();
    renderAt(DEER_AND_BEAR);
    await screen.findByText('2 hunts');
    await plan(user, /^Plan Paulding Forest WMA/, 'Ignore');
    expect(await screen.findByText('1 hunt')).toBeInTheDocument();
    expect(state.marks.map((m) => [m.hunt_id, m.status])).toContainEqual([2, 'ignored']);
    expect(screen.getByText(/Hunt ignored/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('2 hunts')).toBeInTheDocument();
    expect(state.marks.map((m) => m.hunt_id)).toEqual([1]);
    expect(await screen.findByRole('button', { name: /^Plan Paulding Forest WMA/ })).toBeVisible();
  });

  it('shows Ignored hunts again once Ignored is ticked', async () => {
    const user = userEvent.setup();
    const state = signedIn({}, [
      huntMark({ hunt_id: 1, status: 'ignored' }),
      huntMark({ hunt_id: 2, status: 'ignored' }),
    ]);
    renderAt(DEER_AND_BEAR);
    const empty = (await screen.findByText('No hunts match these filters')).parentElement;
    if (!empty) throw new Error('no empty state');
    await user.click(await within(empty).findByRole('button', { name: 'Show ignored' }));
    expect(await screen.findByText('2 hunts')).toBeInTheDocument();
    expect(state.show).toEqual(['none', 'interested', 'going', 'ignored']);
    expect(screen.getByRole('button', { name: /^Ignored: Allatoona WMA/ })).toBeVisible();

    // Un-ignoring moves nothing under this choice, but the default's cached search is now wrong.
    await plan(user, /^Ignored: Allatoona WMA/, 'Not marked');
    await waitFor(() => {
      expect(state.marks.map((m) => m.hunt_id)).toEqual([2]);
    });
    const chips = screen.getByRole('group', { name: 'Active filters' });
    await user.click(within(chips).getByRole('button', { name: 'Show all hunts' }));
    expect(await screen.findByText('1 hunt')).toBeInTheDocument();
    expect(searches.at(-1)).toMatchObject({ marks: ['none', 'interested', 'going'] });
  });

  it('offers "Show all hunts" when nothing marked matches', async () => {
    const user = userEvent.setup();
    signedIn({ show_marks: ['interested'] });
    server.use(
      http.post('*/api/hunts/search', async ({ request }) => {
        const body = (await request.json()) as { marks?: string[] };
        const hunts = body.marks?.includes('none') === false ? [] : HUNTS;
        return HttpResponse.json(huntPage(hunts, { limit: 25 }) satisfies HuntSearchResponse);
      }),
    );
    renderAt(DEER_AND_BEAR);
    expect(await screen.findByText('Only your interested hunts are shown.')).toBeInTheDocument();
    const empty = screen.getByText('No hunts match these filters').parentElement;
    if (!empty) throw new Error('no empty state');
    await user.click(within(empty).getByRole('button', { name: 'Show all hunts' }));
    expect(await screen.findByText('2 hunts')).toBeInTheDocument();
  });

  it('keeps the harvest results of marked places and animals', async () => {
    signedIn({ show_marks: ['interested', 'going'] }, [huntMark({ hunt_id: 1, public_land_id: 1, animal: 'Deer' })]);
    const response: HarvestStatsResponse = {
      season: 2025,
      seasons: [2025],
      stats: [
        harvestStat({ publicLandId: 1, publicLandName: 'Allatoona WMA' }),
        harvestStat({ publicLandId: 2, publicLandName: 'Paulding Forest WMA' }),
      ],
    };
    server.use(http.get('*/api/harvest-stats', () => HttpResponse.json(response)));
    renderAt('/hunt/georgia/harvest');
    await waitFor(() => {
      expect(screen.getAllByText('Allatoona WMA').length).toBeGreaterThan(0);
    });
    expect(screen.queryByText('Paulding Forest WMA')).not.toBeInTheDocument();
    expect(screen.getByText('Only interested & going')).toBeInTheDocument();
  });

  it('filters the area page’s seasons and says so', async () => {
    signedIn({ show_marks: ['going'] });
    server.use(http.get('*/api/public-lands/:id', () => HttpResponse.json(AREA_LAND)));
    renderAt('/hunt/georgia/area/1');
    expect(await screen.findByText('Only your going hunts are shown.')).toBeInTheDocument();
    // Ignored hunts are fetched too, so the page can count what it hides.
    await waitFor(() => {
      expect(searches.at(-1)).toMatchObject({ public_land: ['1'], marks: ['going', 'ignored'] });
    });
    expect(screen.getByRole('button', { name: 'Show all hunts' })).toBeInTheDocument();
  });

  it('says how many ignored hunts the area page hides, and shows them on request', async () => {
    const user = userEvent.setup();
    const state = signedIn({}, [huntMark({ hunt_id: 1, status: 'ignored' })]);
    server.use(http.get('*/api/public-lands/:id', () => HttpResponse.json(AREA_LAND)));
    renderAt('/hunt/georgia/area/1');
    expect(await screen.findByText('1 ignored hunt hidden')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show ignored' }));
    await waitFor(() => {
      expect(state.show).toEqual(['none', 'interested', 'going', 'ignored']);
    });
    expect(screen.queryByText('1 ignored hunt hidden')).not.toBeInTheDocument();
  });

  it('sets the days a mark covers, and goes back to the whole hunt', async () => {
    const user = userEvent.setup();
    const state = signedIn();
    renderAt(DEER_AND_BEAR);
    // Interested for the whole hunt: the star says so, and the plan button still reads "Plan".
    await screen.findByRole('button', { name: /^Plan Allatoona WMA/ });
    const dialog = await openPlan(user, /^Plan Allatoona WMA/);
    expect(within(dialog).getByRole('radio', { name: 'Interested' })).toBeChecked();
    expect(within(dialog).getByText('No days picked: the whole hunt.')).toBeInTheDocument();
    // The calendar opens on the hunt's first month (Sep 12 – Oct 16); each tap picks a day.
    await user.click(await within(dialog).findByRole('button', { name: '13 September 2026' }));
    await user.click(within(dialog).getByRole('button', { name: '14 September 2026' }));
    await user.click(within(dialog).getByRole('button', { name: '15 September 2026' }));
    expect(within(dialog).getByText('Picked: 3 days · Sep 13–15')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('button', { name: /^Interested · Sep 13–15: Allatoona WMA/ })).toBeVisible();
    await waitFor(() => {
      expect(state.marks.find((m) => m.hunt_id === 1)).toMatchObject({
        days: [{ from: '2026-09-13', to: '2026-09-15' }],
      });
    });

    // A status change keeps the days; "Whole hunt" picks every day, saved as the whole hunt.
    await plan(user, /^Interested · Sep 13–15: Allatoona WMA/, 'Going');
    expect(await screen.findByRole('button', { name: /^Going · Sep 13–15: Allatoona WMA/ })).toBeVisible();
    const again = await openPlan(user, /^Going · Sep 13–15: Allatoona WMA/);
    await user.click(within(again).getByRole('button', { name: 'Whole hunt' }));
    expect(within(again).getByText('Picked: 35 days · Sep 12 – Oct 16')).toBeInTheDocument();
    await user.click(within(again).getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('button', { name: /^Going: Allatoona WMA/ })).toBeVisible();
    await waitFor(() => {
      expect(state.marks.find((m) => m.hunt_id === 1)).toMatchObject({ status: 'going', days: null });
    });
  });

  it('marks Going days in several batches with the quick picks', async () => {
    const user = userEvent.setup();
    const state = signedIn({}, [huntMark({ hunt_id: 1, status: 'going' })]);
    renderAt(DEER_AND_BEAR);
    await screen.findByRole('button', { name: /^Going: Allatoona WMA/ });
    const dialog = await openPlan(user, /^Going: Allatoona WMA/);
    // The hunt runs Sep 12 (a Saturday) to Oct 16: the opening weekend, the first five days, every weekend.
    await user.click(await within(dialog).findByRole('button', { name: 'Opening weekend' }));
    expect(within(dialog).getByText('Picked: 2 days · Sep 12–13')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'First 5 days' }));
    await user.click(within(dialog).getByRole('button', { name: 'All weekends' }));
    expect(within(dialog).getByText('Picked: 13 days · Sep 12–16, 19–20, 26–27, Oct 3–4, 10–11')).toBeInTheDocument();
    // A tap takes a day back out.
    await user.click(within(dialog).getByRole('button', { name: '27 September 2026' }));
    expect(within(dialog).getByText('Picked: 12 days · Sep 12–16, 19–20, 26, Oct 3–4, 10–11')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('button', { name: /^Going · 12 days: Allatoona WMA/ })).toBeVisible();
    await waitFor(() => {
      expect(state.marks.find((m) => m.hunt_id === 1)?.days).toEqual([
        { from: '2026-09-12', to: '2026-09-16' },
        { from: '2026-09-19', to: '2026-09-20' },
        { from: '2026-09-26', to: '2026-09-26' },
        { from: '2026-10-03', to: '2026-10-04' },
        { from: '2026-10-10', to: '2026-10-11' },
      ]);
    });
    // The sheet opens on the saved days.
    const reopened = await openPlan(user, /^Going · 12 days: Allatoona WMA/);
    expect(within(reopened).getByText('Picked: 12 days · Sep 12–16, 19–20, 26, Oct 3–4, 10–11')).toBeInTheDocument();
  });

  it('names a Going hunt the planned days overlap before saving', async () => {
    const user = userEvent.setup();
    signedIn({}, [huntMark({ hunt_id: 1, status: 'going', days: [{ from: '2026-09-19', to: '2026-09-20' }] })]);
    renderAt(DEER_AND_BEAR);
    await screen.findByRole('button', { name: /^Plan Paulding Forest WMA/ });
    const sheet = await openPlan(user, /^Plan Paulding Forest WMA/);
    // Going for the whole hunt shares Sep 19–20 with Allatoona.
    expect(
      await within(sheet).findByText('Overlaps Sep 19–20 with Allatoona WMA · Deer · Archery'),
    ).toBeInTheDocument();
    // The booked days are marked on the calendar.
    expect(within(sheet).getByRole('button', { name: '19 September 2026' })).toHaveAttribute(
      'title',
      'Going: Allatoona WMA · Deer · Archery',
    );
    await user.click(within(sheet).getByRole('button', { name: 'Opening weekend' }));
    expect(within(sheet).queryByText(/^Overlaps/)).not.toBeInTheDocument();
    // Interested books nothing, so it overlaps nothing.
    await user.click(within(sheet).getByRole('button', { name: 'Clear' }));
    await user.click(within(sheet).getByRole('radio', { name: 'Interested' }));
    expect(within(sheet).queryByText(/^Overlaps/)).not.toBeInTheDocument();
  });

  it('shows friends going and interested on a hunt, with their days', async () => {
    const user = userEvent.setup();
    signedIn();
    server.use(
      friendMarksHandler({
        friends: [
          { id: 'f1', name: 'Ann Archer', image: null },
          { id: 'f2', name: 'Bob Bow', image: null },
          { id: 'f3', name: 'Cy Crossbow', image: null },
        ],
        marks: [
          friendMark({ user_id: 'f2' }),
          friendMark({ user_id: 'f1', days: [{ from: '2026-10-03', to: '2026-10-06' }] }),
          friendMark({ user_id: 'f3', status: 'interested' }),
        ],
      }),
    );
    renderAt(DEER_AND_BEAR);
    const bubbles = await screen.findByRole('button', {
      name: '2 friends going: Ann Archer, Bob Bow. 1 friend interested: Cy Crossbow.',
    });
    // Hunt 2 has no friends on it.
    expect(screen.getAllByRole('button', { name: /friends? (going|interested)/ })).toHaveLength(1);
    await user.click(bubbles);
    expect(await screen.findByText('Ann Archer · Oct 3–6')).toBeInTheDocument();
    expect(screen.getByText('Bob Bow')).toBeInTheDocument();
    expect(screen.getByText('Cy Crossbow')).toBeInTheDocument();
  });

  it('shows no friends signed out', async () => {
    server.use(meHandler());
    renderAt(DEER_AND_BEAR);
    expect(await screen.findByText('2 hunts')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /friends? (going|interested)/ })).not.toBeInTheDocument();
  });

  it('marks a hunt Going and invites friends for the same days in one step', async () => {
    const user = userEvent.setup();
    const state = signedIn({}, []);
    const invites = invitesHandlers();
    const since = '2026-12-01T10:00:00.000Z';
    server.use(
      ...invites.handlers,
      http.get('*/api/me/friends', () =>
        HttpResponse.json({
          friends: [
            { user: { id: 'f1', name: 'Lee Woods', image: null }, since },
            { user: { id: 'f2', name: 'Jo Pine', image: null }, since },
          ],
          incoming: [],
          outgoing: [],
        }),
      ),
    );
    renderAt(DEER_AND_BEAR);
    await screen.findByRole('button', { name: /^Plan Allatoona WMA/ });
    const dialog = await openPlan(user, /^Plan Allatoona WMA/);
    await user.click(await within(dialog).findByRole('checkbox', { name: 'Lee Woods' }));
    await user.click(within(dialog).getByRole('button', { name: '13 September 2026' }));
    await user.click(within(dialog).getByRole('button', { name: '14 September 2026' }));
    await user.click(within(dialog).getByRole('button', { name: '15 September 2026' }));
    await user.type(within(dialog).getByRole('textbox', { name: 'Note (optional)' }), 'See you at 5');
    // Only Going invites: Interested hides the friends.
    await user.click(within(dialog).getByRole('radio', { name: 'Interested' }));
    expect(within(dialog).queryByRole('checkbox', { name: 'Lee Woods' })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('radio', { name: 'Going' }));
    // Back on Going, the friends picked are still picked.
    expect(await within(dialog).findByRole('checkbox', { name: 'Lee Woods' })).toBeChecked();
    await user.click(within(dialog).getByRole('button', { name: 'Save and invite' }));

    expect(await screen.findByText('Invite sent')).toBeInTheDocument();
    // The mark saved first, then the invite, for the sender's days (null: theirs).
    expect(state.marks.find((m) => m.hunt_id === 1)).toMatchObject({
      status: 'going',
      days: [{ from: '2026-09-13', to: '2026-09-15' }],
    });
    expect(invites.state.sent).toEqual([{ hunt_id: 1, user_ids: ['f1'], note: 'See you at 5' }]);
    expect(screen.queryByRole('dialog', { name: /^Plan: / })).not.toBeInTheDocument();
  });

  it('stops at 20 friends per invite, and says so', async () => {
    const user = userEvent.setup();
    signedIn({}, [huntMark({ hunt_id: 1, status: 'going' })]);
    const since = '2026-12-01T10:00:00.000Z';
    const friends = Array.from({ length: 21 }, (_, i) => ({
      user: { id: `f${String(i)}`, name: `Friend ${String(i).padStart(2, '0')}`, image: null },
      since,
    }));
    server.use(
      ...invitesHandlers().handlers,
      http.get('*/api/me/friends', () => HttpResponse.json({ friends, incoming: [], outgoing: [] })),
    );
    renderAt(DEER_AND_BEAR);
    await screen.findByRole('button', { name: /^Going: Allatoona WMA/ });
    const dialog = await openPlan(user, /^Going: Allatoona WMA/);
    await within(dialog).findByRole('checkbox', { name: 'Friend 00' });
    for (let i = 0; i < 20; i++) {
      await user.click(within(dialog).getByRole('checkbox', { name: `Friend ${String(i).padStart(2, '0')}` }));
    }
    expect(within(dialog).getByRole('checkbox', { name: 'Friend 20' })).toBeDisabled();
    expect(within(dialog).getByRole('checkbox', { name: 'Friend 19' })).toBeEnabled();
    expect(within(dialog).getByText('Up to 20 friends at a time')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Save and invite' })).toBeEnabled();
  }, 20_000);
});

describe('a plan sheet left open, with someone else signed in here since', () => {
  const NEXT = { config: INVITE_CONFIG, user: meUser({ id: 'dale', name: 'Dale Hughes', role: 'user', staff: false }) };
  const LEE = { user: { id: 'f1', name: 'Lee Woods', image: null }, since: '2026-12-01T10:00:00.000Z' };
  let queryClient: QueryClient;
  const nextIsIn = (): void => {
    server.use(meHandler(NEXT));
    queryClient.setQueryData(['me'], NEXT);
  };

  /** The first user's sheet for Allatoona: Going, with Lee to invite and a trip to put it on. */
  async function filledIn(user: User, trip = /^Allatoona weekend/) {
    const state = signedIn({}, []);
    const invites = invitesHandlers();
    const trips: Sent[] = [];
    server.use(
      ...tripHandlers(() => samTrip(), trips, {
        list: {
          now: [],
          invites: [],
          past: [],
          following: [],
          coming: [tripSummary({ name: 'Allatoona weekend', from: '2026-09-19', to: '2026-09-20' })],
        },
      }),
      ...invites.handlers,
      http.get('*/api/me/friends', () => HttpResponse.json({ friends: [LEE], incoming: [], outgoing: [] })),
    );
    queryClient = renderAt(DEER_AND_BEAR);
    await screen.findByRole('button', { name: /^Plan Allatoona WMA/ });
    const sheet = await openPlan(user, /^Plan Allatoona WMA/);
    await user.click(await within(sheet).findByRole('checkbox', { name: 'Lee Woods' }));
    await user.click(await within(sheet).findByRole('combobox', { name: 'Trip (optional)' }));
    await user.click(await screen.findByRole('option', { name: trip, hidden: true }));
    return {
      state,
      invites: invites.state,
      trips,
      save: within(sheet).getByRole('button', { name: 'Save and invite' }),
    };
  }
  const closed = async (): Promise<void> => {
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /^Plan: / })).not.toBeInTheDocument();
    });
  };
  /** Whatever would still go out has gone by then. */
  const settled = () => act(() => new Promise((done) => setTimeout(done, 100)));

  it('closes, with what was picked in it', async () => {
    const user = userEvent.setup();
    const { state, invites, trips } = await filledIn(user);
    act(nextIsIn);
    await closed();
    // It opens again for them, empty.
    const sheet = await openPlan(user, /^Plan Allatoona WMA/);
    expect(await within(sheet).findByRole('checkbox', { name: 'Lee Woods' })).not.toBeChecked();
    expect([state.marks, invites.sent, trips]).toEqual([[], [], []]);
  });

  it('invites nobody in their name once the mark was saved', async () => {
    const user = userEvent.setup();
    const { invites, trips, save } = await filledIn(user);
    server.use(
      http.put('*/api/me/marks/:huntId', () => {
        nextIsIn();
        return HttpResponse.json(huntMark({ hunt_id: 1, status: 'going' }));
      }),
    );
    await user.click(save);
    await closed();
    await settled();
    expect(invites.sent).toEqual([]);
    expect(trips).toEqual([]);
  });

  it('doesn’t take them to the new trip the hunt was for', async () => {
    const user = userEvent.setup();
    const { invites, save } = await filledIn(user, /^New trip/);
    server.use(
      http.post('*/api/me/invites', () => {
        nextIsIn();
        return HttpResponse.json(invites.lists);
      }),
    );
    await user.click(save);
    await closed();
    await settled();
    // By the address: the page itself would take longer to come.
    expect(router.history.location.pathname).toBe('/hunt/georgia');
  });

  it('puts the hunt on no trip in their name once the invites went', async () => {
    const user = userEvent.setup();
    const { invites, trips, save } = await filledIn(user);
    let asked = 0;
    server.use(
      http.post('*/api/me/invites', () => {
        asked++;
        nextIsIn();
        return HttpResponse.json(invites.lists);
      }),
    );
    await user.click(save);
    await closed();
    await settled();
    expect(asked).toBe(1);
    expect(trips).toEqual([]);
  });
});
