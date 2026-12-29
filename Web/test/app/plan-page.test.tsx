import { encodePlanLink } from '@ga-hunts/api/plan-link';
import type { BulkMarksResponse, HuntDto, PlanResolveResponse } from '@ga-hunts/api/rpc';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { freeDaysHandlers, huntMark, INVITE_CONFIG, marksHandlers, meHandler, meUser } from '../msw/auth';

const OPEN_CONFIG = { ...INVITE_CONFIG, signupMode: 'open' as const };

function hunt(overrides: Partial<HuntDto> = {}): HuntDto {
  return {
    id: 101,
    season_start_year: 2026,
    import_id: 1,
    public_land_id: 7,
    location_type: 'WMA',
    location_name: 'Cedar Creek WMA',
    counties: ['Jasper', 'Jones', 'Putnam'],
    animal: 'Deer',
    weapon_type: 'Firearms',
    start_date: '2026-11-14',
    end_date: '2026-11-15',
    specifications: ['Bonus'],
    specifications_text: 'Bonus',
    bag_limit_notes: '',
    source_page: 42,
    source_text: 'Cedar Creek',
    distance_miles: null,
    last_season: 2025,
    last_hunters: 100,
    last_harvest: 32,
    last_success: 0.32,
    avg_success: 0.32,
    avg_seasons: 3,
    avg_first_season: 2023,
    rut: { parts: [{ peak_start: '11-12', counties: ['Jasper'], low_sample: false }] },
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
    ...overrides,
  };
}

const altHunt = hunt({
  id: 102,
  public_land_id: 8,
  location_name: 'Big Lazer Creek WMA',
  counties: ['Talbot', 'Upson'],
  avg_success: 0.17,
});

const quotaHunt = hunt({
  id: 201,
  public_land_id: 9,
  location_name: 'Clybel WMA',
  counties: ['Jasper', 'Newton'],
  start_date: '2026-11-05',
  end_date: '2026-11-07',
  specifications: ['Quota', 'Bonus'],
  specifications_text: 'Quota: 100; Bonus',
  avg_success: 0.49,
});

const validCode = encodePlanLink({
  state: 'ga',
  season: 2026,
  items: [
    { huntId: 101, startDate: '2026-11-14', days: [{ from: '2026-11-14', to: '2026-11-15' }], mark: 'going' },
    { huntId: 201, startDate: '2026-11-05', days: null, mark: 'interested' },
  ],
});

const baseResolved: PlanResolveResponse = {
  items: [
    {
      hunt_id: 101,
      status: 'current',
      hunt: hunt(),
      alternatives: [altHunt],
    },
    {
      hunt_id: 201,
      status: 'current',
      hunt: quotaHunt,
      alternatives: [],
    },
  ],
  quota_url: 'https://georgiawildlife.com/hunting/quota',
  quota_applications: [
    {
      animal: 'Deer',
      tag: null,
      opens: '2026-06-01',
      closes: '2026-09-01',
      status: 'open',
      text: 'Apply by September 1',
    },
  ],
  rut_source: { name: 'Georgia DNR rut map', url: 'https://georgiawildlife.com/rut-map' },
};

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

function renderAt(url: string) {
  const router = createAppRouter(url);
  const queryClient = createQueryClient();
  render(<App router={router} queryClient={queryClient} />);
  return { router, queryClient };
}

describe('PlanPage (/plan?p=...)', () => {
  it('shows an unreadable-link state for a corrupt or missing code', async () => {
    server.use(meHandler({ config: OPEN_CONFIG, user: null }));
    renderAt('/plan?p=not-a-plan');
    expect(await screen.findByText('Could not open this plan')).toBeInTheDocument();
  });

  it('shows Sign in to save when signed out, supports swap and leave out/put back', async () => {
    const user = userEvent.setup();
    server.use(
      meHandler({ config: OPEN_CONFIG, user: null }),
      http.post('/api/plans/resolve', () => HttpResponse.json(baseResolved)),
    );
    renderAt(`/plan?p=${encodeURIComponent(validCode)}`);

    expect(await screen.findByRole('heading', { name: 'Review your hunt plan' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Sign in to save 2 hunts' })[0]).toBeInTheDocument();
    // Signed out: never shows free-days warning.
    expect(screen.queryByText('Not one of your free days')).not.toBeInTheDocument();

    // Swap for alternative.
    await user.click(screen.getByRole('button', { name: /Swap: Big Lazer Creek/ }));
    expect(screen.getByText('Big Lazer Creek WMA')).toBeInTheDocument();

    // Leave out and put back.
    await user.click(screen.getByRole('button', { name: 'Leave out Big Lazer Creek WMA' }));
    expect(screen.getByRole('button', { name: 'Put back' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Put back' }));
    expect(screen.getByText('Big Lazer Creek WMA')).toBeInTheDocument();
  });

  it('shows changed-hunt callout, free-days mismatch note, existing mark safety, and Undo after save', async () => {
    const user = userEvent.setup();
    const sentBodies: unknown[] = [];
    const signedUser = meUser({ id: 'u1', role: 'user', staff: false, email: 'pat@example.org', name: 'Pat' });

    const withChanged: PlanResolveResponse = {
      ...baseResolved,
      items: [
        ...baseResolved.items,
        {
          hunt_id: 999,
          status: 'changed',
          hunt: null,
          alternatives: [],
        },
      ],
    };

    server.use(
      meHandler({ config: OPEN_CONFIG, user: signedUser }),
      ...marksHandlers([
        huntMark({
          hunt_id: 101,
          status: 'going',
          days: [{ from: '2026-11-14', to: '2026-11-14' }],
          start_date: '2026-11-14',
          end_date: '2026-11-15',
          location_name: 'Cedar Creek WMA',
        }),
      ]).handlers,
      // Only Nov 14 is marked free -> Nov 15 triggers the advisory note!
      ...freeDaysHandlers([{ from: '2026-11-14', to: '2026-11-14' }]).handlers,
      http.post('/api/plans/resolve', () => HttpResponse.json(withChanged)),
      http.put('/api/me/marks', async ({ request }) => {
        const body = await request.json();
        sentBodies.push(body);
        const resp: BulkMarksResponse = {
          marks: [
            huntMark({
              hunt_id: 101,
              status: 'going',
              days: [{ from: '2026-11-14', to: '2026-11-15' }],
              location_name: 'Cedar Creek WMA',
            }),
            huntMark({
              hunt_id: 201,
              status: 'interested',
              days: null,
              location_name: 'Clybel WMA',
            }),
          ],
          previous: [
            { hunt_id: 101, status: 'going', days: [{ from: '2026-11-14', to: '2026-11-14' }] },
            { hunt_id: 201, status: null, days: null },
          ],
          skipped: [],
        };
        return HttpResponse.json(resp);
      }),
    );

    renderAt(`/plan?p=${encodeURIComponent(validCode)}`);

    expect(await screen.findByText(/This hunt has changed since the plan was made/)).toBeInTheDocument();
    expect(screen.getByText('Not one of your free days')).toBeInTheDocument();
    expect(screen.getByText('+1 more day')).toBeInTheDocument();

    // Save sends add_days for hunt 101 (no Replace needed) and skip for quota hunt 201.
    const saveButton = screen.getAllByRole('button', { name: 'Save 2 hunts' })[0];
    if (!saveButton) throw new Error('expected save button');
    await user.click(saveButton);
    expect(await screen.findByText('Your plan is on your calendar')).toBeInTheDocument();
    const makeTripLink = screen.getByRole('link', { name: 'Make a trip' });
    expect(makeTripLink.getAttribute('href')).toContain('/trips/new');
    expect(makeTripLink.getAttribute('href')).toContain('101');
    expect(sentBodies[0]).toEqual({
      marks: [
        { hunt_id: 101, status: 'going', days: [{ from: '2026-11-14', to: '2026-11-15' }], mode: 'add_days' },
        { hunt_id: 201, status: 'interested', days: null, mode: 'skip' },
      ],
    });

    // Undo restores previous state via atomic PUT /api/me/marks.
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => {
      expect(sentBodies.length).toBe(2);
    });
    expect(sentBodies[1]).toEqual({
      marks: [
        { hunt_id: 101, status: 'going', days: [{ from: '2026-11-14', to: '2026-11-14' }], mode: 'replace' },
        { hunt_id: 201, status: null, days: null, mode: 'replace' },
      ],
    });
  });

  it('offers nobody else the Undo: it would write the first user’s earlier marks to them', async () => {
    const person = (id: string) => meUser({ id, role: 'user', staff: false });
    server.use(
      meHandler({ config: OPEN_CONFIG, user: person('u1') }),
      ...marksHandlers().handlers,
      ...freeDaysHandlers().handlers,
      http.post('/api/plans/resolve', () => HttpResponse.json(baseResolved)),
      http.put('/api/me/marks', () =>
        HttpResponse.json({
          marks: [huntMark({ hunt_id: 101 })],
          previous: [{ hunt_id: 101, status: 'ignored', days: null }],
          skipped: [],
        } satisfies BulkMarksResponse),
      ),
    );
    const queryClient = createQueryClient({ retry: false });
    render(<App router={createAppRouter(`/plan?p=${encodeURIComponent(validCode)}`)} queryClient={queryClient} />);
    const [save] = await screen.findAllByRole('button', { name: 'Save 2 hunts' });
    if (!save) throw new Error('expected save button');
    await userEvent.click(save);
    expect(await screen.findByRole('button', { name: 'Undo' })).toBeInTheDocument();

    const next = { config: OPEN_CONFIG, user: person('u2') };
    server.use(meHandler(next));
    act(() => {
      queryClient.setQueryData(['me'], next);
    });
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    });
    expect((await screen.findAllByRole('button', { name: 'Save 2 hunts' })).length).toBeGreaterThan(0);
  });

  it('starts afresh for whoever signs in next: nothing the first user left out or changed', async () => {
    const person = (id: string) => ({ config: OPEN_CONFIG, user: meUser({ id, role: 'user', staff: false }) });
    server.use(
      meHandler(person('u1')),
      ...marksHandlers().handlers,
      ...freeDaysHandlers().handlers,
      http.post('/api/plans/resolve', () => HttpResponse.json(baseResolved)),
    );
    const { queryClient } = renderAt(`/plan?p=${encodeURIComponent(validCode)}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Leave out Cedar Creek WMA' }));
    expect((await screen.findAllByRole('button', { name: /^Save 1 hunt/ })).length).toBeGreaterThan(0);

    server.use(meHandler(person('u2')));
    act(() => {
      queryClient.setQueryData(['me'], person('u2'));
    });
    expect((await screen.findAllByRole('button', { name: 'Save 2 hunts' })).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Put back' })).not.toBeInTheDocument();
  });

  it('excludes closed quota hunts from counts and saves', async () => {
    const user = userEvent.setup();
    const sentBodies: unknown[] = [];
    const signedUser = meUser({ id: 'u1', role: 'user', staff: false, email: 'pat@example.org', name: 'Pat' });
    const closedResolved: PlanResolveResponse = {
      ...baseResolved,
      quota_applications: [
        {
          animal: 'Deer',
          tag: null,
          opens: '2026-06-01',
          closes: '2026-09-01',
          status: 'closed',
          text: 'Applications closed September 1',
        },
      ],
    };

    server.use(
      meHandler({ config: OPEN_CONFIG, user: null }),
      http.post('/api/plans/resolve', () => HttpResponse.json(closedResolved)),
    );
    const { queryClient } = renderAt(`/plan?p=${encodeURIComponent(validCode)}`);
    expect(await screen.findByText('Applications closed September 1')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Sign in to save 1 hunt' })[0]).toBeInTheDocument();
    expect(screen.queryByText('Clybel WMA')).not.toBeInTheDocument();
    queryClient.clear();

    server.use(
      meHandler({ config: OPEN_CONFIG, user: signedUser }),
      ...marksHandlers([]).handlers,
      ...freeDaysHandlers([]).handlers,
      http.post('/api/plans/resolve', () => HttpResponse.json(closedResolved)),
      http.put('/api/me/marks', async ({ request }) => {
        sentBodies.push(await request.json());
        return HttpResponse.json({
          marks: [
            huntMark({
              hunt_id: 101,
              status: 'going',
              days: [{ from: '2026-11-14', to: '2026-11-15' }],
              location_name: 'Cedar Creek WMA',
            }),
          ],
          previous: [{ hunt_id: 101, status: null, days: null }],
          skipped: [],
        } satisfies BulkMarksResponse);
      }),
    );
    renderAt(`/plan?p=${encodeURIComponent(validCode)}`);
    const saveBtns = await screen.findAllByRole('button', { name: 'Save 1 hunt' });
    const saveBtn = saveBtns[0];
    if (!saveBtn) throw new Error('expected save button');
    await user.click(saveBtn);
    expect(await screen.findByText('Your plan is on your calendar')).toBeInTheDocument();
    expect(sentBodies[0]).toEqual({
      marks: [{ hunt_id: 101, status: 'going', days: [{ from: '2026-11-14', to: '2026-11-15' }], mode: 'replace' }],
    });
  });

  it('ignores free days marked in a different hunt year', async () => {
    const signedUser = meUser({ id: 'u1', role: 'user', staff: false, email: 'pat@example.org', name: 'Pat' });
    server.use(
      meHandler({ config: OPEN_CONFIG, user: signedUser }),
      ...marksHandlers([]).handlers,
      // Only marked in 2027–28 hunt year -> should NOT warn on a 2026 plan.
      ...freeDaysHandlers([{ from: '2027-11-14', to: '2027-11-14' }]).handlers,
      http.post('/api/plans/resolve', () => HttpResponse.json(baseResolved)),
    );
    renderAt(`/plan?p=${encodeURIComponent(validCode)}`);
    expect(await screen.findByRole('heading', { name: 'Review your hunt plan' })).toBeInTheDocument();
    expect(screen.queryByText('Not one of your free days')).not.toBeInTheDocument();
  });
});
