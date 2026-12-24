import { encodePlanLink } from '@ga-hunts/api/plan-link';
import type { BulkMarksResponse, HuntDto, PlanResolveResponse } from '@ga-hunts/api/rpc';
import { render, screen, waitFor } from '@testing-library/react';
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
      mark: 'going',
      days: [{ from: '2026-11-14', to: '2026-11-15' }],
      changed: false,
      message: null,
      hunt: hunt(),
      alternatives: [altHunt],
    },
    {
      hunt_id: 201,
      mark: 'interested',
      days: null,
      changed: false,
      message: null,
      hunt: quotaHunt,
      alternatives: [],
    },
  ],
  quota_deadlines: [
    {
      animal: 'Deer',
      open: '2026-06-01',
      close: '2026-09-01',
      source_url: 'https://georgiawildlife.com/hunting/quota',
      closed: false,
      closed_message: null,
    },
  ],
  rut_source: { key: 'ga-dnr-dvc-2015', name: 'Georgia DNR rut map', url: 'https://georgiawildlife.com/rut-map' },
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
          mark: 'going',
          days: null,
          changed: true,
          message: 'This hunt has changed since the plan was made',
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

  it('shows closed quota message when deadline has passed', async () => {
    server.use(
      meHandler({ config: OPEN_CONFIG, user: null }),
      http.post('/api/plans/resolve', () =>
        HttpResponse.json({
          ...baseResolved,
          quota_deadlines: [
            {
              animal: 'Deer',
              open: '2026-06-01',
              close: '2026-09-01',
              source_url: 'https://georgiawildlife.com/hunting/quota',
              closed: true,
              closed_message: 'Applications closed September 1',
            },
          ],
        }),
      ),
    );
    renderAt(`/plan?p=${encodeURIComponent(validCode)}`);
    expect(await screen.findByText('Applications closed September 1')).toBeInTheDocument();
  });
});
