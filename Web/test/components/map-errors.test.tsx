import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PublicLandDto } from '../../src/api/client';
import type * as QueriesModule from '../../src/api/queries';
import { GEO_MESSAGES } from '../../src/hooks/useGeolocation';
import { useUiStore } from '../../src/state/ui';
import { InRouter } from '../router';

let capturedInitialViewState: unknown = null;
const capturedMarkers: { longitude: number; latitude: number }[] = [];

vi.mock('../../src/map/setup', () => ({}));
vi.mock('../../src/api/queries', async (importOriginal) => {
  const actual = await importOriginal<typeof QueriesModule>();
  return {
    ...actual,
    useLandOutlines: () => ({ data: undefined, error: null, refetch: vi.fn() }),
  };
});
vi.mock('react-map-gl/maplibre', () => ({
  default: ({ children, initialViewState }: { readonly children?: ReactNode; readonly initialViewState?: unknown }) => {
    capturedInitialViewState = initialViewState;
    return <div data-testid="map-mock">{children}</div>;
  },
  Layer: () => null,
  Marker: ({
    longitude,
    latitude,
    children,
  }: {
    readonly longitude: number;
    readonly latitude: number;
    readonly children?: ReactNode;
  }) => {
    capturedMarkers.push({ longitude, latitude });
    return <div data-testid="marker-mock">{children}</div>;
  },
  NavigationControl: () => null,
  Popup: () => null,
  ScaleControl: () => null,
  useMap: () => ({}),
  Source: ({ children }: { readonly children?: ReactNode }) => <>{children}</>,
}));

import AreaMap from '../../src/components/area/AreaMap';
import { BasemapSwitch } from '../../src/components/map/BasemapSwitch';
import HuntMap from '../../src/components/map/HuntMap';
import ZoneMap from '../../src/components/map/ZoneMap';

afterEach(() => {
  capturedInitialViewState = null;
  capturedMarkers.length = 0;
  useUiStore.setState({ basemap: 'streets' });
});

describe('map error alerts', () => {
  it('surfaces HuntMap fetch errors with a Try again button', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(
      <InRouter>
        <HuntMap
          locations={undefined}
          loading={false}
          error={new Error('Map API offline')}
          onRetry={onRetry}
          searchPoint={null}
          radiusMiles={undefined}
          onShowHunts={vi.fn()}
          season={undefined}
          huntYear={2026}
          dates={{}}
        />
      </InRouter>,
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not load map data');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('surfaces ZoneMap fetch errors with a Try again button', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(
      <InRouter>
        <ZoneMap
          zoneMap={undefined}
          loading={false}
          error={new Error('Zone API offline')}
          onRetry={onRetry}
          counts={new Map()}
          countsBody={null}
          locationNames={undefined}
          counties={undefined}
          season={2026}
          onShowHunts={vi.fn()}
        />
      </InRouter>,
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not load map layer');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('shows dismissible GPS feedback in HuntMap and disables Locate me when unsupported', async () => {
    const user = userEvent.setup();
    const onLocate = vi.fn();
    const baseProps = {
      locations: undefined,
      loading: false,
      searchPoint: null,
      radiusMiles: undefined,
      onShowHunts: vi.fn(),
      season: undefined,
      huntYear: 2026,
      dates: {},
      onLocate,
    } as const;

    const { rerender } = render(
      <InRouter>
        <HuntMap {...baseProps} geoStatus="idle" />
      </InRouter>,
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    rerender(
      <InRouter>
        <HuntMap {...baseProps} geoStatus="denied" />
      </InRouter>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(GEO_MESSAGES.denied ?? '');
    await user.click(screen.getByRole('button', { name: 'Dismiss location message' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // Clicking Locate me clears the dismissal even before geoStatus changes.
    await user.click(screen.getByRole('button', { name: 'Locate me' }));
    expect(onLocate).toHaveBeenCalledOnce();
    expect(screen.getByRole('alert')).toHaveTextContent(GEO_MESSAGES.denied ?? '');

    rerender(
      <InRouter>
        <HuntMap {...baseProps} geoStatus="unsupported" />
      </InRouter>,
    );
    expect(screen.getByRole('button', { name: 'Locate me' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent(GEO_MESSAGES.unsupported ?? '');
  });

  it('reflects transient fallback in BasemapSwitch and invokes onSelect when clicked', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    useUiStore.setState({ basemap: 'streets' });
    render(
      <InRouter>
        <BasemapSwitch value="topo" onSelect={onSelect} />
      </InRouter>,
    );

    expect(await screen.findByRole('radio', { name: 'Topo' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Streets' })).not.toBeChecked();

    await user.click(screen.getByRole('radio', { name: 'Streets' }));
    expect(onSelect).toHaveBeenCalledWith('streets');
    expect(useUiStore.getState().basemap).toBe('streets');
  });

  it('centers AreaMap and places a marker on land.access when point and outline are absent', async () => {
    const accessOnlyLand: PublicLandDto = {
      id: 99,
      name: 'Access Only Tract',
      locationType: 'WMA',
      counties: ['Jasper'],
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
      access: { lat: 33.42, lon: -83.65 },
    };
    render(
      <InRouter>
        <AreaMap land={accessOnlyLand} />
      </InRouter>,
    );

    expect(await screen.findByLabelText('Access Only Tract access point')).toBeInTheDocument();
    expect(capturedInitialViewState).toEqual({ longitude: -83.65, latitude: 33.42, zoom: 11 });
    expect(capturedMarkers).toEqual([{ longitude: -83.65, latitude: 33.42 }]);
  });
});
