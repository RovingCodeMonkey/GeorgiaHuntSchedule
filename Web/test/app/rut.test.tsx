import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { FilterOptions, HuntDto, HuntSearchResponse, RutResponse } from '../../src/api/client';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { useUiStore } from '../../src/state/ui';
import { meHandler } from '../msw/auth';
import { quickFiltersHandler } from '../msw/quickFilters';
import { animalGroupsOf, huntPage } from '../msw/hunts';
import { IN_SEASON } from '../msw/season';

const options: FilterOptions = {
  seasons: [2026],
  locationTypes: ['WMA'],
  locationNames: ['Lake Seminole WMA'],
  animals: ['Bear', 'Deer'],
  weaponTypes: ['Firearms'],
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
  publicLands: [{ id: 1, name: 'Lake Seminole WMA' }],
  animalGroups: animalGroupsOf(['Bear', 'Deer']),
};

const seminole: HuntDto = {
  id: 1,
  season_start_year: 2026,
  import_id: 1,
  public_land_id: 1,
  location_type: 'WMA',
  location_name: 'Lake Seminole WMA',
  counties: ['Seminole', 'Decatur'],
  animal: 'Deer',
  weapon_type: 'Firearms',
  start_date: '2026-12-26',
  end_date: '2027-01-10',
  specifications: [],
  specifications_text: '',
  bag_limit_notes: '',
  source_page: 40,
  source_text: 'Dec. 26-Jan. 10',
  distance_miles: null,
  last_season: null,
  last_hunters: null,
  last_harvest: null,
  last_success: null,
  avg_success: null,
  avg_seasons: null,
  avg_first_season: null,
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
  rut: {
    parts: [
      { peak_start: '12-22', counties: ['Seminole'], low_sample: false },
      { peak_start: '12-29', counties: ['Decatur'], low_sample: true },
    ],
  },
};

const rutMap: RutResponse = {
  source: {
    key: 'test',
    name: 'Peak deer movement (rut) map',
    url: 'https://georgiawildlife.com/rut-map',
    pdf: null,
    method: 'Deer-vehicle collisions per county.',
  },
  stages: [
    { key: 'pre', label: 'Pre-rut', from: -28, to: -15 },
    { key: 'chasing', label: 'Seeking & chasing', from: -14, to: -1 },
    { key: 'peak', label: 'Peak breeding', from: 0, to: 13 },
    { key: 'post', label: 'Post-rut', from: 14, to: 27 },
    { key: 'second', label: 'Second rut', from: 28, to: 41 },
  ],
  counties: [
    { county: 'Decatur', peak_start: '12-29', low_sample: true },
    { county: 'Seminole', peak_start: '12-22', low_sample: false },
  ],
};

const searches: Record<string, unknown>[] = [];

const server = setupServer(
  meHandler(),
  quickFiltersHandler(),
  http.get('*/api/hunts/filters', () => HttpResponse.json(options)),
  http.get('*/api/rut', () => HttpResponse.json(rutMap)),
  http.post('*/api/hunts/search', async ({ request }) => {
    searches.push((await request.json()) as Record<string, unknown>);
    const response: HuntSearchResponse = huntPage([seminole], { limit: 25 });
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
  useUiStore.setState({ userLocation: null, removedOnSeasonChange: [] });
});
afterAll(() => {
  server.close();
});

/** A list in the URL, as the router writes it (JSON). */
const list = (...values: string[]): string => encodeURIComponent(JSON.stringify(values));

function renderAt(url: string) {
  const router = createAppRouter(url);
  render(<App router={router} queryClient={createQueryClient({ retry: false })} />);
  return router;
}

describe('deer rut search (phone layout)', () => {
  it('shows the Deer rut filter only while Deer is picked, and drops it with Deer', async () => {
    const user = userEvent.setup();
    const router = renderAt(`/hunt/georgia?when=any&animal=${list('Deer')}&rut=${list('peak')}`);
    await screen.findByText('1 hunt');
    expect(searches.at(-1)).toMatchObject({ animal: ['Deer'], rut_stage: ['peak'] });
    expect(screen.getByText('Rut: Peak breeding')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Filters' }));
    // The section's line says what is picked; it opens to show the stages.
    await user.click(await screen.findByRole('button', { name: 'Deer rut, Peak breeding' }));
    const rut = await screen.findByRole('group', { name: 'Deer rut' });
    expect(within(rut).getByRole('checkbox', { name: 'Peak breeding' })).toBeChecked();
    await user.click(within(rut).getByRole('checkbox', { name: 'Seeking & chasing' }));
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ rut: ['chasing', 'peak'] });
    });

    // Removing Deer (its chip, under the closed drawer) removes the section and the filter.
    await user.keyboard('{Escape}');
    await user.click(await screen.findByLabelText('Remove Deer'));
    await waitFor(() => {
      expect(router.state.location.search).not.toHaveProperty('rut');
    });
    expect(screen.queryByRole('group', { name: 'Deer rut' })).not.toBeInTheDocument();
  });

  it('opens a rut link without Deer unfiltered, and removes rut from the URL', async () => {
    const router = renderAt(`/hunt/georgia?when=any&animal=${list('Bear')}&rut=${list('peak')}`);
    await screen.findByText('1 hunt');
    expect(searches.every((s) => !('rut_stage' in s))).toBe(true);
    await waitFor(() => {
      expect(router.state.location.search).not.toHaveProperty('rut');
    });
    expect(router.state.location.search).toMatchObject({ animal: ['Bear'] });
  });

  it('gives each part of an area its stage, with "Less certain" only on the low-sample part', async () => {
    renderAt(`/hunt/georgia?when=dates&start_date=2027-01-05&end_date=2027-01-06&animal=${list('Deer')}`);
    const line = await screen.findByRole('group', { name: /^Rut on your dates/ });
    // Seminole peaks Dec 22 (post-rut from Jan 5); Decatur Dec 29 (peak until Jan 11).
    expect(within(line).getByText('(Seminole Co.)')).toBeInTheDocument();
    expect(within(line).getByText('Post-rut')).toBeInTheDocument();
    expect(within(line).getByText('(Decatur Co.)')).toBeInTheDocument();
    expect(within(line).getByText('Peak breeding')).toBeInTheDocument();
    expect(within(line).getAllByText('Less certain')).toHaveLength(1);
  });

  it('explains the rut map', async () => {
    const user = userEvent.setup();
    renderAt(`/hunt/georgia?when=any&animal=${list('Deer')}`);
    await screen.findByText('1 hunt');
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    await user.click(await screen.findByRole('button', { name: /^Deer rut/ }));
    await user.click(await screen.findByRole('button', { name: 'About the rut map' }));
    const dialog = await screen.findByRole('dialog', { name: 'About the rut map' });
    expect(await within(dialog).findByRole('link', { name: rutMap.source?.name ?? '' })).toBeInTheDocument();
    expect(within(dialog).getByText('Decatur (less certain)')).toBeInTheDocument();
    expect(within(dialog).getByText('4 weeks before the peak week')).toBeInTheDocument();
  });
});
