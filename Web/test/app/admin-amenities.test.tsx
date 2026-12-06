import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { LandAmenities, PublicLandDetail, StaffAmenities } from '../../src/admin/api';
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

const DNR = {
  camping: true,
  ada: false,
  boat_ramp: false,
  dnr_url: 'https://georgiawildlife.com/cedar-creek-wma',
  lodging_url: null,
  source_names: ['CEDAR CREEK WMA'],
};

describe('a public land’s amenities', () => {
  it('shows DNR’s, lets staff set their own, and goes back to DNR’s', async () => {
    const user = userEvent.setup();
    let land: PublicLandDetail = { ...LAND, id: 3, name: 'Cedar Creek WMA' };
    let amenities: LandAmenities = { version: 1, dnr: DNR, staff: null };
    const sent: unknown[] = [];
    server.use(
      http.get('*/api/admin/public-lands/3', () => HttpResponse.json(land)),
      http.get('*/api/admin/public-lands/3/geometries', () =>
        HttpResponse.json({ type: 'FeatureCollection', features: [] }),
      ),
      http.get('*/api/admin/public-lands/3/amenities', () => HttpResponse.json(amenities)),
      http.put('*/api/admin/public-lands/3/amenities', async ({ request }) => {
        const body = (await request.json()) as StaffAmenities & { version: number };
        sent.push(body);
        const { version: _version, ...values } = body;
        land = { ...land, version: 2 };
        amenities = {
          version: 2,
          dnr: DNR,
          staff: { ...values, updated_at: '2026-12-05T15:00:00.000Z', updated_by: 'staff@example.org' },
        };
        return HttpResponse.json(amenities);
      }),
      http.delete('*/api/admin/public-lands/3/amenities', ({ request }) => {
        sent.push(`delete v${new URL(request.url).searchParams.get('version') ?? ''}`);
        land = { ...land, version: 3 };
        amenities = { version: 3, dnr: DNR, staff: null };
        return HttpResponse.json(amenities);
      }),
    );
    render(<App router={createAppRouter('/admin/public-lands/3')} queryClient={createQueryClient({ retry: false })} />);

    const section = await screen.findByRole('region', { name: 'Amenities' });
    expect(await within(section).findByText('Camping')).toBeInTheDocument();
    expect(within(section).getByRole('link', { name: 'DNR page' })).toHaveAttribute('href', DNR.dnr_url);

    // Staff's form starts from DNR's values; a link must be a web link.
    await user.click(within(section).getByRole('button', { name: 'Set by staff…' }));
    expect(within(section).getByRole('checkbox', { name: 'Camping' })).toBeChecked();
    await user.click(within(section).getByRole('checkbox', { name: 'Boat ramp' }));
    const lodging = within(section).getByRole('textbox', { name: 'Nearby lodging' });
    await user.type(lodging, 'javascript:alert(1)');
    await user.click(within(section).getByRole('button', { name: 'Save amenities' }));
    expect(await within(section).findByText(/Enter a web link/)).toBeInTheDocument();
    await user.clear(lodging);
    await user.click(within(section).getByRole('button', { name: 'Save amenities' }));
    await waitFor(() => {
      expect(sent).toEqual([
        { version: 1, camping: true, ada: false, boat_ramp: true, dnr_url: DNR.dnr_url, lodging_url: null },
      ]);
    });
    expect(await screen.findByText('Set by staff')).toBeInTheDocument();
    expect(screen.getByText('Set by staff@example.org on Dec 5, 2026')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Use DNR’s values' }));
    const dialog = await screen.findByRole('dialog', { name: 'Use DNR’s values?' });
    await user.click(within(dialog).getByRole('button', { name: 'Use DNR’s values' }));
    await waitFor(() => {
      expect(sent[1]).toBe('delete v2');
    });
    expect(await screen.findByRole('button', { name: 'Set by staff…' })).toBeInTheDocument();
  });
});
