import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { InRouter } from '../router';

vi.mock('../../src/map/setup', () => ({}));
vi.mock('react-map-gl/maplibre', () => ({
  default: ({ children }: { readonly children?: ReactNode }) => <div data-testid="map-mock">{children}</div>,
  Layer: () => null,
  Marker: () => null,
  NavigationControl: () => null,
  Popup: () => null,
  ScaleControl: () => null,
  Source: ({ children }: { readonly children?: ReactNode }) => <>{children}</>,
}));

import HuntMap from '../../src/components/map/HuntMap';
import ZoneMap from '../../src/components/map/ZoneMap';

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
});
