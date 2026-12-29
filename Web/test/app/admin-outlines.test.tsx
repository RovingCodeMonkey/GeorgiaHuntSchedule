import { notifications } from '@mantine/notifications';
import type { QueryClient } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PublicLandDetail } from '../../src/admin/api';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { adminReadHandlers, LAND } from '../msw/admin';
import { INVITE_CONFIG, meHandler, meUser } from '../msw/auth';

// jsdom has no WebGL.
vi.mock('../../src/pages/admin/lands/LandShapesMap', () => ({ default: () => <div>Shapes map</div> }));

const server = setupServer(meHandler({ config: INVITE_CONFIG, user: meUser() }), ...adminReadHandlers());

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  server.resetHandlers();
});
afterAll(() => {
  server.close();
});

function renderAt(url: string): QueryClient {
  const queryClient = createQueryClient({ retry: false });
  render(<App router={createAppRouter(url)} queryClient={queryClient} />);
  return queryClient;
}

const guessed: NonNullable<PublicLandDetail['outline']> = {
  landId: 3,
  source: 'ga-dnr-wma',
  sourceName: 'TOWNSEND WMA',
  basis: 'parent',
  parent: 'Townsend WMA',
  hiddenByStaff: false,
  shown: true,
};
const withSeed: PublicLandDetail = {
  ...LAND,
  name: 'Townsend WMA— Buck Island Tract',
  geometries: [...LAND.geometries, { source: 'seed', kind: 'MultiPolygon', count: 1 }],
  outline: guessed,
};
const pinOnly: PublicLandDetail = { ...LAND, id: 4, name: 'Pin Only WMA' };
const shapes = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      id: 9,
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [
            [
              [-81.9, 31.5],
              [-81.8, 31.5],
              [-81.8, 31.6],
              [-81.9, 31.5],
            ],
          ],
        ],
      },
      properties: { source: 'seed' },
    },
  ],
};

describe('a public land’s own page', () => {
  it('puts a late answer to one of the staff on nobody else’s page', async () => {
    act(() => {
      notifications.clean();
    });
    const next = { config: INVITE_CONFIG, user: meUser({ id: 'next', name: 'Next Staff' }) };
    let answered = false;
    server.use(
      http.get('*/api/admin/public-lands/3', () => HttpResponse.json(LAND)),
      http.get('*/api/admin/public-lands/3/geometries', () => HttpResponse.json(shapes)),
      http.put('*/api/admin/public-lands/3', () => {
        server.use(meHandler(next));
        queryClient.setQueryData(['me'], next);
        answered = true;
        return HttpResponse.json({ ...LAND, version: 2, name: 'For the first one' });
      }),
    );
    const queryClient = renderAt('/admin/public-lands/3');
    await userEvent.click(await screen.findByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(answered).toBe(true);
    });
    await act(() => new Promise((done) => setTimeout(done, 100)));
    expect(screen.queryByText('Public land saved')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'For the first one' })).not.toBeInTheDocument();
  });
});

describe('a public land’s published outline', () => {
  it('marks a guess, hides it after confirming, and restores it', async () => {
    const user = userEvent.setup();
    let current = withSeed;
    const calls: string[] = [];
    server.use(
      http.get('*/api/admin/public-lands/3', () => HttpResponse.json(current)),
      http.get('*/api/admin/public-lands/3/geometries', () => HttpResponse.json(shapes)),
      http.delete('*/api/admin/public-lands/3/geometries', ({ request }) => {
        const url = new URL(request.url);
        calls.push(`delete ${url.searchParams.get('source') ?? ''} v${url.searchParams.get('version') ?? ''}`);
        current = {
          ...withSeed,
          version: 2,
          geometries: LAND.geometries,
          outline: { ...guessed, hiddenByStaff: true, shown: false },
        };
        return HttpResponse.json(current);
      }),
      http.post('*/api/admin/public-lands/3/outline/restore', async ({ request }) => {
        calls.push(`restore v${String(((await request.json()) as { version: number }).version)}`);
        current = { ...withSeed, version: 3 };
        return HttpResponse.json(current);
      }),
    );
    renderAt('/admin/public-lands/3');

    const label = await screen.findByText('Published outline (Georgia DNR hunting map)');
    expect(screen.getByText('Guessed: please check')).toBeInTheDocument();
    expect(screen.getByText(/It shows all of Townsend WMA/)).toBeInTheDocument();

    const row = label.closest('tr');
    if (!row) throw new Error('no outline row');
    await user.click(within(row).getByRole('button', { name: 'Remove' }));
    const dialog = await screen.findByRole('dialog', { name: 'Hide the published outline?' });
    await user.click(within(dialog).getByRole('button', { name: 'Hide outline' }));
    expect(await screen.findByText(/Staff removed the Georgia DNR hunting map outline/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Restore published outline' }));
    await waitFor(() => {
      expect(calls).toEqual(['delete seed v1', 'restore v2']);
    });
    expect(await screen.findByText('Published outline (Georgia DNR hunting map)')).toBeInTheDocument();
  });

  it('says when uploaded shapes replace it', async () => {
    server.use(
      http.get('*/api/admin/public-lands/3', () =>
        HttpResponse.json({
          ...withSeed,
          geometries: [...LAND.geometries, { source: 'survey.geojson', kind: 'Polygon', count: 1 }],
          outline: { ...guessed, shown: false },
        }),
      ),
      http.get('*/api/admin/public-lands/3/geometries', () => HttpResponse.json(shapes)),
    );
    renderAt('/admin/public-lands/3');
    expect(
      await screen.findByText(/The shapes uploaded here replace the Georgia DNR hunting map outline/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Restore published outline' })).not.toBeInTheDocument();
  });
});

describe('the lands list', () => {
  it('shows each land’s outline and filters by it from the link', async () => {
    server.use(http.get('*/api/admin/public-lands', () => HttpResponse.json({ lands: [withSeed, pinOnly] })));
    renderAt('/admin/public-lands');
    const table = await screen.findByRole('table');
    expect(await within(table).findByText('Townsend WMA— Buck Island Tract')).toBeInTheDocument();
    expect(within(table).getByText('Guessed')).toBeInTheDocument();
    expect(within(table).getByText('None')).toBeInTheDocument();
  });

  it('opens on the outline filter in the link', async () => {
    server.use(http.get('*/api/admin/public-lands', () => HttpResponse.json({ lands: [withSeed, pinOnly] })));
    renderAt('/admin/public-lands?outline=none');
    expect(await screen.findByText('Pin Only WMA')).toBeInTheDocument();
    expect(screen.queryByText('Townsend WMA— Buck Island Tract')).not.toBeInTheDocument();
    expect(screen.getByText('1 of 2 lands')).toBeInTheDocument();
  });
});
