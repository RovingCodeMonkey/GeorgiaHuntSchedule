import { render, screen, waitFor, within } from '@testing-library/react';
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
  friendMarksHandler,
  huntMark,
  INVITE_CONFIG,
  invitesHandlers,
  marksHandlers,
  meHandler,
  meUser,
} from '../msw/auth';
import { harvestStat } from '../msw/harvest';
import { animalGroupsOf, huntDto, huntPage } from '../msw/hunts';
import { quickFiltersHandler } from '../msw/quickFilters';

/** Quick filter count bodies the header sent, newest last. */
const quickBodies: Record<string, unknown>[] = [];

/** The signed-in test user's marks, as the marks handlers keep them (null signed out). */
let marksState: { marks: HuntMarkDto[] } | null = null;

vi.mock('../../src/components/area/AreaMap', () => ({ default: () => <div>Area map</div> }));

const OPTIONS: FilterOptions = {
  seasons: [2025, 2026],
  locationTypes: ['WMA'],
  locationNames: ['Allatoona WMA', 'Paulding Forest WMA'],
  locationGroups: [{ locationType: 'WMA', names: ['Allatoona WMA', 'Paulding Forest WMA'] }],
  animals: ['Bear', 'Deer'],
  weaponTypes: ['Archery'],
  specifications: [],
  dateRange: { min: '2026-08-15', max: '2027-06-30' },
  weaponOrder: ['Archery', 'Primitive Weapons', 'Firearms'],
  recommendAnimals: ['Deer', 'Bear', 'Turkey'],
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

/** Opens one hunt's mark menu (its own dropdown, by `aria-controls`) and picks a choice. */
async function pick(user: ReturnType<typeof userEvent.setup>, button: RegExp, choice: string): Promise<void> {
  const target = screen.getByRole('button', { name: button });
  await user.click(target);
  const menu = await waitFor(() => {
    const found = document.getElementById(target.getAttribute('aria-controls') ?? '');
    if (!found) throw new Error('menu not open');
    return found;
  });
  await user.click(within(menu).getByRole('menuitem', { name: choice, hidden: true }));
}

function renderAt(url: string) {
  render(<App router={createAppRouter(url)} queryClient={createQueryClient({ retry: false })} />);
}

describe('hunt marks', () => {
  it('shows no mark buttons and sends no "marks" when signed out', async () => {
    server.use(meHandler());
    renderAt('/?when=any');
    expect(await screen.findByText('2 hunts')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Mark / })).not.toBeInTheDocument();
    expect(searches.every((b) => !('marks' in b))).toBe(true);
  });

  it('marks a hunt from its card, replaces and clears the mark', async () => {
    const user = userEvent.setup();
    const state = signedIn();
    renderAt('/?when=any');
    // Hunt 1 is already Interested; hunt 2 isn't marked.
    expect(await screen.findByRole('button', { name: /^Interested: Allatoona WMA, Deer · Archery/ })).toBeVisible();
    await pick(user, /^Mark Paulding Forest WMA, Bear · Archery/, 'Going');
    expect(await screen.findByRole('button', { name: /^Going: Paulding Forest WMA/ })).toBeVisible();
    expect(state.marks.map((m) => [m.hunt_id, m.status])).toContainEqual([2, 'going']);

    await pick(user, /^Interested: Allatoona WMA/, 'Not marked');
    expect(await screen.findByRole('button', { name: /^Mark Allatoona WMA/ })).toBeVisible();
    expect(state.marks.map((m) => m.hunt_id)).toEqual([2]);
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
    renderAt('/?when=any&animal_group=%5B%22small-game%22%5D');
    expect(await screen.findByText('1 result · 2 hunts')).toBeInTheDocument();
    expect(screen.getByText('Small game: Squirrel, Rabbit · Small Game Weapons')).toBeVisible();

    // Squirrel is Interested, Rabbit isn't marked.
    expect(
      await screen.findByRole('button', { name: /^Marked differently: Allatoona WMA, Small game/ }),
    ).toHaveTextContent('Mixed');
    await pick(user, /^Marked differently: Allatoona WMA, Small game/, 'Going');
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
    renderAt('/?when=any');
    await screen.findByRole('button', { name: /^Mark Paulding Forest WMA/ });
    await pick(user, /^Mark Paulding Forest WMA/, 'Going');
    expect(await screen.findByText('Could not save your mark. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Mark Paulding Forest WMA/ })).toBeInTheDocument();
  });

  it('filters searches by the account’s choice, with a chip that goes back to the default', async () => {
    const user = userEvent.setup();
    const state = signedIn({ show_marks: ['going'] }, [huntMark({ hunt_id: 1, status: 'going' })]);
    renderAt('/?when=any');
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
    renderAt('/?when=any');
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

  it('ignores a hunt: it leaves the results, and Undo brings it back', async () => {
    const user = userEvent.setup();
    const state = signedIn();
    renderAt('/?when=any');
    await screen.findByText('2 hunts');
    await pick(user, /^Mark Paulding Forest WMA/, 'Ignore');
    expect(await screen.findByText('1 hunt')).toBeInTheDocument();
    expect(state.marks.map((m) => [m.hunt_id, m.status])).toContainEqual([2, 'ignored']);
    expect(screen.getByText(/Hunt ignored/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('2 hunts')).toBeInTheDocument();
    expect(state.marks.map((m) => m.hunt_id)).toEqual([1]);
    expect(await screen.findByRole('button', { name: /^Mark Paulding Forest WMA/ })).toBeVisible();
  });

  it('shows Ignored hunts again once Ignored is ticked', async () => {
    const user = userEvent.setup();
    const state = signedIn({}, [
      huntMark({ hunt_id: 1, status: 'ignored' }),
      huntMark({ hunt_id: 2, status: 'ignored' }),
    ]);
    renderAt('/?when=any');
    const empty = (await screen.findByText('No hunts match these filters')).parentElement;
    if (!empty) throw new Error('no empty state');
    await user.click(await within(empty).findByRole('button', { name: 'Show ignored' }));
    expect(await screen.findByText('2 hunts')).toBeInTheDocument();
    expect(state.show).toEqual(['none', 'interested', 'going', 'ignored']);
    expect(screen.getByRole('button', { name: /^Ignored: Allatoona WMA/ })).toBeVisible();

    // Un-ignoring moves nothing under this choice, but the default's cached search is now wrong.
    await pick(user, /^Ignored: Allatoona WMA/, 'Not marked');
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
    renderAt('/?when=any');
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
    renderAt('/harvest');
    await waitFor(() => {
      expect(screen.getAllByText('Allatoona WMA').length).toBeGreaterThan(0);
    });
    expect(screen.queryByText('Paulding Forest WMA')).not.toBeInTheDocument();
    expect(screen.getByText('Only interested & going')).toBeInTheDocument();
  });

  const LAND: PublicLandDto = {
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
    dnrInfo: null,
    mast: null,
    feralHogs: { status: 'unknown', animal: 'Feral Hog', sections_without: [] },
    outlineSource: null,
    areas: [],
    access: null,
  };

  it('filters the area page’s seasons and says so', async () => {
    signedIn({ show_marks: ['going'] });
    server.use(http.get('*/api/public-lands/:id', () => HttpResponse.json(LAND)));
    renderAt('/area/1');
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
    server.use(http.get('*/api/public-lands/:id', () => HttpResponse.json(LAND)));
    renderAt('/area/1');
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
    renderAt('/?when=any');
    await screen.findByRole('button', { name: /^Interested: Allatoona WMA/ });
    await pick(user, /^Interested: Allatoona WMA/, 'Set my days…');
    const dialog = await screen.findByRole('dialog', { name: 'Your days: Deer · Archery' });
    // The calendar opens on the hunt's first month (Sep 12 – Oct 16); each tap picks a day.
    await user.click(await within(dialog).findByRole('button', { name: '13 September 2026' }));
    await user.click(within(dialog).getByRole('button', { name: '14 September 2026' }));
    await user.click(within(dialog).getByRole('button', { name: '15 September 2026' }));
    expect(within(dialog).getByText('Picked: 3 days · Sep 13–15')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Save days' }));
    expect(await screen.findByRole('button', { name: /^Interested · Sep 13–15: Allatoona WMA/ })).toBeVisible();
    await waitFor(() => {
      expect(state.marks.find((m) => m.hunt_id === 1)).toMatchObject({
        days: [{ from: '2026-09-13', to: '2026-09-15' }],
      });
    });

    // A status change keeps the days; "Whole hunt" clears them.
    await pick(user, /^Interested · Sep 13–15: Allatoona WMA/, 'Going');
    expect(await screen.findByRole('button', { name: /^Going · Sep 13–15: Allatoona WMA/ })).toBeVisible();
    await pick(user, /^Going · Sep 13–15: Allatoona WMA/, 'Whole hunt');
    expect(await screen.findByRole('button', { name: /^Going: Allatoona WMA/ })).toBeVisible();
    await waitFor(() => {
      expect(state.marks.find((m) => m.hunt_id === 1)).toMatchObject({ status: 'going', days: null });
    });
  });

  it('marks Going days in several batches with the quick picks', async () => {
    const user = userEvent.setup();
    const state = signedIn({}, [huntMark({ hunt_id: 1, status: 'going' })]);
    renderAt('/?when=any');
    await screen.findByRole('button', { name: /^Going: Allatoona WMA/ });
    await pick(user, /^Going: Allatoona WMA/, 'Set my days…');
    const dialog = await screen.findByRole('dialog', { name: 'Your days: Deer · Archery' });
    // The hunt runs Sep 12 (a Saturday) to Oct 16: the first five days, then every weekend.
    await user.click(await within(dialog).findByRole('button', { name: 'First 5 days' }));
    await user.click(within(dialog).getByRole('button', { name: 'Weekends' }));
    expect(within(dialog).getByText('Picked: 13 days · Sep 12–16, 19–20, 26–27, Oct 3–4, 10–11')).toBeInTheDocument();
    // A tap takes a day back out.
    await user.click(within(dialog).getByRole('button', { name: '27 September 2026' }));
    expect(within(dialog).getByText('Picked: 12 days · Sep 12–16, 19–20, 26, Oct 3–4, 10–11')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Save days' }));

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
    // The menu names the days.
    await user.click(screen.getByRole('button', { name: /^Going · 12 days: Allatoona WMA/ }));
    expect(
      await screen.findByText('Your days: Sep 12–16, 19–20, 26, Oct 3–4, 10–11', undefined, { timeout: 5000 }),
    ).toBeInTheDocument();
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
          { hunt_id: 1, user_id: 'f2', status: 'going', days: null },
          { hunt_id: 1, user_id: 'f1', status: 'going', days: [{ from: '2026-10-03', to: '2026-10-06' }] },
          { hunt_id: 1, user_id: 'f3', status: 'interested', days: null },
        ],
      }),
    );
    renderAt('/?when=any');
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
    renderAt('/?when=any');
    expect(await screen.findByText('2 hunts')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /friends? (going|interested)/ })).not.toBeInTheDocument();
  });

  it('invites friends to a Going hunt, for some of the days', async () => {
    const user = userEvent.setup();
    signedIn({}, [huntMark({ hunt_id: 1, status: 'going' })]);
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
    renderAt('/?when=any');
    await screen.findByRole('button', { name: /^Going: Allatoona WMA/ });
    // Only a Going mark offers invites.
    await user.click(screen.getByRole('button', { name: /^Mark Paulding Forest WMA/ }));
    expect(screen.queryByRole('menuitem', { name: 'Invite friends…', hidden: true })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');

    await pick(user, /^Going: Allatoona WMA/, 'Invite friends…');
    const dialog = await screen.findByRole('dialog', { name: 'Invite friends: Deer · Archery' });
    const invite = within(dialog).getByRole('button', { name: 'Invite' });
    expect(invite).toBeDisabled();
    await user.click(await within(dialog).findByRole('checkbox', { name: 'Lee Woods' }));
    expect(within(dialog).getByText('Inviting for all your days.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: '13 September 2026' }));
    await user.click(within(dialog).getByRole('button', { name: '14 September 2026' }));
    await user.click(within(dialog).getByRole('button', { name: '15 September 2026' }));
    expect(within(dialog).getByText('Picked: 3 days · Sep 13–15')).toBeInTheDocument();
    await user.type(within(dialog).getByRole('textbox', { name: 'Note (optional)' }), 'See you at 5');
    await user.click(invite);

    expect(await screen.findByText('Invite sent')).toBeInTheDocument();
    expect(invites.state.sent).toEqual([
      { hunt_id: 1, user_ids: ['f1'], days: [{ from: '2026-09-13', to: '2026-09-15' }], note: 'See you at 5' },
    ]);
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
    renderAt('/?when=any');
    await screen.findByRole('button', { name: /^Going: Allatoona WMA/ });
    await pick(user, /^Going: Allatoona WMA/, 'Invite friends…');
    const dialog = await screen.findByRole('dialog', { name: 'Invite friends: Deer · Archery' });
    await within(dialog).findByRole('checkbox', { name: 'Friend 00' });
    for (let i = 0; i < 20; i++) {
      await user.click(within(dialog).getByRole('checkbox', { name: `Friend ${String(i).padStart(2, '0')}` }));
    }
    expect(within(dialog).getByRole('checkbox', { name: 'Friend 20' })).toBeDisabled();
    expect(within(dialog).getByRole('checkbox', { name: 'Friend 19' })).toBeEnabled();
    expect(within(dialog).getByText('Up to 20 friends at a time')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Invite 20 friends' })).toBeEnabled();
  }, 20_000);
});
