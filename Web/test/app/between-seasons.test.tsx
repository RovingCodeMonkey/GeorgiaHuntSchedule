/** The front page and the calendar while no season is open on public land, by the visitor's day. */
import type { SavedSearch } from '@ga-hunts/api/rpc';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FilterOptions, HuntDto } from '../../src/api/client';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { resetSavedSearchVisit } from '../../src/search/useSavedSearch';
import { accountHandlers, friendMarksHandler, INVITE_CONFIG, meHandler, meUser } from '../msw/auth';
import { calendarHandler, calendarMonthHandler, calendarMonthsHandler } from '../msw/calendar';
import { animalGroupsOf, ANY_SEARCH, huntDto, huntPage, searchAnswer } from '../msw/hunts';
import { QUICK_FILTERS, quickFiltersHandler } from '../msw/quickFilters';
import { SEASON_2026, seasonOverviewHandler } from '../msw/season';

const ENDED = 'The 2026–27 season has ended';
const BEFORE = 'The 2026–27 dates are in';
const EMPTY = 'No hunts match these filters';

const OPTIONS: FilterOptions = {
  seasons: [2025, 2026],
  locationTypes: ['WMA'],
  locationNames: ['Allatoona WMA'],
  animals: ['Bear', 'Deer'],
  weaponTypes: ['Archery'],
  specifications: [],
  dateRange: { min: '2026-08-14', max: '2027-05-31' },
  weaponOrder: ['Archery'],
  recommendAnimals: ['Deer', 'Bear'],
  trophyAnimals: ['Deer'],
  landChanges: [],
  statsUrl: null,
  assistantUrl: null,
  contactEmail: null,
  ...SEASON_2026,
  quickFilters: QUICK_FILTERS,
  publicLands: [{ id: 1, name: 'Allatoona WMA' }],
  animalGroups: animalGroupsOf(['Bear', 'Deer']),
};

const DEER: HuntDto = huntDto({ start_date: '2026-09-12', end_date: '2027-01-10' });

/** Search bodies the page sent. */
const searches: Record<string, unknown>[] = [];

/** One deer hunt from Sep 12 to Jan 10, found by the dates searched. */
const search = http.post(ANY_SEARCH, async ({ request }) => {
  const body = (await request.json()) as { start_date?: string; end_date?: string };
  searches.push(body);
  const open = (body.start_date ?? '') <= '2027-01-10' && (body.end_date ?? '9') >= '2026-09-12';
  return HttpResponse.json(searchAnswer(request, huntPage(open ? [DEER] : [], { limit: 25 })));
});

const server = setupServer(
  meHandler(),
  quickFiltersHandler(),
  http.get('*/api/hunts/filters', () => HttpResponse.json(OPTIONS)),
  search,
  seasonOverviewHandler(),
  calendarHandler([]),
  calendarMonthHandler(),
  calendarMonthsHandler([]),
);

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
beforeEach(() => {
  resetSavedSearchVisit();
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  server.resetHandlers();
  searches.length = 0;
  vi.useRealTimers();
});
afterAll(() => {
  server.close();
});

const on = (day: string): void => {
  vi.setSystemTime(new Date(`${day}T10:00:00`));
};

function renderAt(url: string) {
  const router = createAppRouter(url);
  render(<App router={router} queryClient={createQueryClient({ retry: false })} />);
  return router;
}

const heading = (name: string): Promise<HTMLElement> => screen.findByRole('heading', { name });

describe('the front page', () => {
  it.each(['2027-06-05', '2027-07-15'])('says the season has ended, with last season’s dates (%s)', async (day) => {
    on(day);
    renderAt('/hunt/georgia');
    await heading(ENDED);
    expect(
      screen.getByText(
        'Public-land hunting closed May 31. Georgia DNR usually releases the new booklet in August, and the 2027–28 dates will be here soon after.',
      ),
    ).toBeInTheDocument();
    expect(await screen.findByText('Last season · 2026–27')).toBeInTheDocument();
    const deer = screen.getByRole('link', { name: /^Deer/ });
    expect(deer).toHaveTextContent('Sep 12, 2026 – Jan 31, 2027');
    expect(deer).toHaveTextContent('151 areas');
    expect(screen.getByRole('link', { name: /regulations page/ })).toHaveAttribute('href', 'https://regulations.test/');
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
  });

  it('says what opens first before the season', async () => {
    on('2026-08-10');
    renderAt('/hunt/georgia');
    await heading(BEFORE);
    expect(
      await screen.findByText(
        'Nothing is open on public land yet. The first hunt opens Fri, Aug 14, in 4 days: alligator, at Altamaha WMA.',
      ),
    ).toBeInTheDocument();
    const rows = screen.getAllByRole('link', { name: /Opens/ });
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringMatching(/^Small game.*Opens Sat, Aug 15.*Squirrel, raccoon, opossum · 137 areas.*in 5 days/),
      expect.stringMatching(/^Deer.*Opens Sat, Sep 12.*Archery · 142 areas.*in 33 days/),
      expect.stringMatching(/^Turkey.*Opens Apr 3, 2027.*93 areas$/),
    ]);
    expect(screen.queryByRole('link', { name: /regulations page/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'official regulations' })).toHaveAttribute(
      'href',
      'https://regulations.test/',
    );
    expect(screen.getByRole('link', { name: 'Seasons by animal' })).toHaveAttribute('href', '/hunt/georgia/seasons');
  });

  it('never shows the empty message while the filter options load', async () => {
    on('2027-07-15');
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get('*/api/hunts/filters', async () => {
        await held;
        return HttpResponse.json(OPTIONS);
      }),
    );
    const seen: string[] = [];
    const observer = new MutationObserver(() => {
      seen.push(document.body.textContent);
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    renderAt('/hunt/georgia');
    await waitFor(() => {
      expect(searches).toHaveLength(1); // it starts at once, with Open now
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 200);
    });
    expect(screen.getByText(/Searching…/)).toBeInTheDocument();
    release();
    await heading(ENDED);
    observer.disconnect();
    expect(seen.filter((text) => text.includes(EMPTY) || /\b0 hunts/.test(text))).toEqual([]);
  });

  it('gives way to the hunts on the first opening day, and shows again after the last closing', async () => {
    on('2026-08-13');
    renderAt('/hunt/georgia');
    await heading(BEFORE);
    on('2026-08-14');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    // In season: today's page, also when it finds nothing.
    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
    on('2027-05-31');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => {
      expect(searches.at(-1)).toMatchObject({ start_date: '2027-05-31' });
    });
    expect(screen.queryByRole('heading', { name: ENDED })).not.toBeInTheDocument();
    on('2027-06-01');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await heading(ENDED);
  });

  it('shows the first openings once a newer year is loaded', async () => {
    on('2027-07-15');
    server.use(
      http.get('*/api/hunts/filters', () =>
        HttpResponse.json({
          ...OPTIONS,
          seasons: [2025, 2026, 2027],
          latestDates: { season: 2027, opens: '2027-08-13', closes: '2028-05-31' },
        }),
      ),
    );
    renderAt('/hunt/georgia');
    await heading('The 2027–28 dates are in');
  });

  it('opens an animal’s last season from its row, marked as last season’s', async () => {
    on('2027-07-15');
    const router = renderAt('/hunt/georgia');
    await userEvent.setup({ advanceTimers: () => undefined }).click(await screen.findByRole('link', { name: /^Deer/ }));
    expect(await screen.findByText('1 hunt')).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ animal: ['Deer'], when: 'any' });
    expect(searches.at(-1)).not.toHaveProperty('start_date');
    expect(screen.getByRole('note')).toHaveTextContent(
      'These are last season’s hunts. The 2027–28 dates come with Georgia DNR’s new booklet, usually in August.',
    );
    expect(screen.getByText('Last season')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Deer', pressed: true })).toBeInTheDocument();
  });

  it('leads to all of last season’s hunts', async () => {
    on('2027-07-15');
    renderAt('/hunt/georgia');
    await userEvent
      .setup({ advanceTimers: () => undefined })
      .click(await screen.findByRole('link', { name: 'All of last season’s hunts' }));
    expect(await screen.findByText('1 area · 1 hunt')).toBeInTheDocument();
    // Every date is searched, so the line gives the dates; the badge says whose they are.
    expect(screen.getByText(/Sep 12 – Jan 10/)).toBeInTheDocument();
    expect(screen.getByText('Last season')).toBeInTheDocument();
  });
});

describe('what stays as it was', () => {
  it('a visitor’s own filter that finds nothing gets the empty message', async () => {
    on('2027-07-15');
    renderAt('/hunt/georgia?when=now');
    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: ENDED })).not.toBeInTheDocument();
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('an older year and Statewide', async () => {
    on('2027-07-15');
    const router = renderAt('/hunt/georgia?season=2025');
    expect(await screen.findByText('1 area · 1 hunt')).toBeInTheDocument();
    expect(screen.queryByText('Last season')).not.toBeInTheDocument();
    await act(() =>
      router.navigate({ to: '/hunt/$state', params: { state: 'georgia' }, search: { scope: 'statewide' } }),
    );
    await waitFor(() => {
      expect(searches.at(-1)).toMatchObject({ scope: 'statewide', start_date: '2027-07-15' });
    });
    expect(screen.queryByRole('heading', { name: ENDED })).not.toBeInTheDocument();
  });
});

describe('a remembered search', () => {
  const signedIn = (saved_search: SavedSearch): void => {
    const user = meUser({ role: 'user', staff: false, saved_search });
    server.use(
      meHandler({ config: INVITE_CONFIG, user }),
      ...accountHandlers(user),
      friendMarksHandler(),
      http.get('*/api/me/marks', () => HttpResponse.json({ marks: [] })),
    );
  };

  it('of "Open now" opens the front page in July', async () => {
    on('2027-07-15');
    signedIn({ when: 'now' });
    const router = renderAt('/hunt/georgia');
    await heading(ENDED);
    expect(router.state.location.search).toEqual({});
  });

  it('with Deer opens last season’s deer', async () => {
    on('2027-07-15');
    signedIn({ when: 'now', animal: ['Deer'] });
    const router = renderAt('/hunt/georgia');
    expect(await screen.findByText('1 hunt')).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ animal: ['Deer'] });
  });
});

describe('the calendar', () => {
  it.each([
    ['a week', ''],
    ['a month', '&period=month'],
  ])('shows the year as bars on %s with nothing in it', async (_name, period) => {
    on('2027-07-15');
    renderAt(`/hunt/georgia?view=calendar${period}`);
    await heading(ENDED);
    const deer = await screen.findByRole('link', {
      name: /^Deer ?151 areas ?Sep 12 – Jan 31 ?, last season$/,
    });
    expect(within(deer).getByText(/^Sep 12 – Jan 31/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Seasons, Aug 2026 to May 2027' })).toBeInTheDocument();
    expect(screen.queryByText(/^Nothing open/)).not.toBeInTheDocument();
  });

  it('keeps its message when a filter is set', async () => {
    on('2027-07-15');
    renderAt(`/hunt/georgia?view=calendar&animal=${encodeURIComponent('["Deer"]')}`);
    expect(await screen.findByText('Nothing open this week')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: ENDED })).not.toBeInTheDocument();
  });
});
