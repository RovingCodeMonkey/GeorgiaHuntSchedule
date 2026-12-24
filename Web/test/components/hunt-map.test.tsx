import { act, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HuntLocationFeature, LandMapFeature } from '../../src/api/client';
import type * as QueriesModule from '../../src/api/queries';
import { OUTLINE_FILL_LAYER, POINT_LAYER } from '../../src/map/layers';
import { InRouter } from '../router';

interface PointerEvent {
  readonly target: unknown;
  readonly originalEvent: { readonly timeStamp: number };
  readonly features?: readonly unknown[];
}
interface MapProps {
  readonly children?: ReactNode;
  readonly onMouseMove: (event: PointerEvent) => void;
  readonly onMouseOut: (event: PointerEvent) => void;
  readonly onTouchStart: (event: PointerEvent) => void;
  readonly onTouchEnd: (event: PointerEvent) => void;
  readonly onClick: (event: PointerEvent & { readonly lngLat: { lng: number; lat: number } }) => void;
  readonly onMoveEnd: () => void;
  readonly onIdle: (event: PointerEvent) => void;
}

let latest: MapProps | null = null;

/** A stand-in for MapLibre: which outlines have the thick edge, and what the page asks of it. */
const fake = vi.hoisted(() => ({
  hasOutlines: true,
  edged: new Set<number>(),
  listeners: new Set<() => void>(),
  canvas: { style: { cursor: '' } },
  renders: 0,
  queryRenderedFeatures: vi.fn<() => unknown[]>(() => []),
}));
const map = vi.hoisted(() => ({
  getSource: () => (fake.hasOutlines ? {} : undefined),
  getFeatureState: ({ id }: { id: number }) => (fake.edged.has(id) ? { edged: true } : {}),
  setFeatureState: ({ id }: { id: number }) => fake.edged.add(id),
  removeFeatureState: ({ id }: { id: number }) => fake.edged.delete(id),
  on: (_type: string, listener: () => void) => fake.listeners.add(listener),
  off: (_type: string, listener: () => void) => fake.listeners.delete(listener),
  getCanvas: () => fake.canvas,
  getZoom: () => 11,
  getLayer: () => ({}),
  queryRenderedFeatures: fake.queryRenderedFeatures,
}));

const outline = (id: number): LandMapFeature => ({
  type: 'Feature',
  id,
  geometry: { type: 'MultiPolygon', coordinates: [] },
  properties: { public_land_id: id, location_type: 'WMA', labels: [{ point: [-84, 33], fit_zoom: 12 }] },
});

vi.mock('../../src/map/setup', () => ({}));
vi.mock('../../src/api/queries', async (importOriginal) => ({
  ...(await importOriginal<typeof QueriesModule>()),
  useLandOutlines: () => ({ data: OUTLINES, error: null, refetch: vi.fn() }),
}));
vi.mock('react-map-gl/maplibre', () => ({
  default: (props: MapProps) => {
    fake.renders += 1;
    latest = props;
    return <div data-testid="map">{props.children}</div>;
  },
  Layer: () => null,
  Marker: () => null,
  NavigationControl: () => null,
  Popup: () => null,
  ScaleControl: () => null,
  Source: ({ children }: { readonly children?: ReactNode }) => <>{children}</>,
  useMap: () => ({ current: { getMap: () => map } }),
}));

import HuntMap from '../../src/components/map/HuntMap';

const OUTLINES = { type: 'FeatureCollection', features: [outline(1), outline(2)], sources: [] };
const land = (id: number): HuntLocationFeature => ({
  type: 'Feature',
  id,
  geometry: { type: 'Point', coordinates: [-84, 33] },
  properties: {
    public_land_id: id,
    name: `Land ${String(id)}`,
    location_type: 'WMA',
    hunt_count: 3,
    animals: ['Deer'],
    distance_miles: null,
    rut: null,
    land_change: null,
    archery_only: false,
  },
});
const LOCATIONS = { type: 'FeatureCollection', features: [land(1), land(2)], unmapped: 0 } as const;

const props = (): MapProps => {
  if (!latest) throw new Error('no map drawn');
  return latest;
};
/** The name in the map's corner, or null. */
const readout = (): string | null => document.querySelector('[data-hovered-land]')?.textContent ?? null;
/** A map event, `at` ms into the visit. */
const from = (at = 5_000) => ({ target: map, point: { x: 10, y: 10 }, originalEvent: { timeStamp: at } });
const over = (id: number | null, layer = OUTLINE_FILL_LAYER, at?: number): void => {
  const features = id === null ? [] : [{ layer: { id: layer }, properties: { public_land_id: id } }];
  act(() => {
    props().onMouseMove({ ...from(at), features });
  });
};

describe('the search map under a mouse', () => {
  beforeEach(async () => {
    fake.hasOutlines = true;
    fake.edged.clear();
    fake.listeners.clear();
    fake.canvas.style.cursor = '';
    render(
      <InRouter>
        <HuntMap
          locations={LOCATIONS}
          loading={false}
          searchPoint={null}
          radiusMiles={undefined}
          onShowHunts={vi.fn()}
          season={undefined}
          huntYear={2026}
          dates={{}}
        />
      </InRouter>,
    );
    await screen.findByTestId('map');
  });

  it('thickens the edge of the outline under the pointer without rendering the map again', () => {
    const before = fake.renders;
    over(1);
    expect([...fake.edged]).toEqual([1]);
    expect(fake.canvas.style.cursor).toBe('pointer');
    over(2);
    expect([...fake.edged]).toEqual([2]);
    act(() => {
      props().onMouseOut(from());
    });
    expect([...fake.edged]).toEqual([]);
    expect(fake.canvas.style.cursor).toBe('');
    expect(fake.renders).toBe(before);
  });

  it('names the outline under the mouse in the corner, for the eye only', () => {
    expect(readout()).toBeNull();
    over(1);
    expect(readout()).toBe('Land 1WMA');
    expect(document.querySelector('[data-hovered-land]')).toHaveAttribute('aria-hidden', 'true');
    over(2);
    expect(readout()).toBe('Land 2WMA');
    over(3);
    expect(readout()).toBeNull();
    over(1);
    over(null);
    expect(readout()).toBeNull();
  });

  it('names what lies under a still mouse once the map has moved', () => {
    over(1);
    fake.queryRenderedFeatures.mockReturnValueOnce([
      { layer: { id: OUTLINE_FILL_LAYER }, properties: { public_land_id: 2 } },
    ]);
    act(() => {
      props().onMoveEnd();
      props().onIdle(from());
    });
    expect(readout()).toBe('Land 2WMA');
    expect([...fake.edged]).toEqual([2]);
    fake.queryRenderedFeatures.mockClear();
  });

  it('leaves the corner empty while a popup is open', () => {
    over(1);
    act(() => {
      props().onClick({
        ...from(),
        features: [{ layer: { id: OUTLINE_FILL_LAYER }, properties: { public_land_id: 1 } }],
        lngLat: { lng: -84, lat: 33 },
      });
    });
    expect(readout()).toBeNull();
    expect([...fake.edged]).toEqual([1]);
  });

  it('leaves no name behind after a tap, whose mouse events come after it, until a mouse moves', () => {
    over(1);
    expect(readout()).toBe('Land 1WMA');
    act(() => {
      props().onTouchStart(from(10_000));
      props().onTouchEnd(from(10_100));
    });
    expect(readout()).toBeNull();
    over(2, OUTLINE_FILL_LAYER, 10_300);
    expect(readout()).toBeNull();
    expect([...fake.edged]).toEqual([2]);
    // Nor does the map, dragged on from there, look for an area under the finger that left.
    act(() => {
      props().onMoveEnd();
      props().onIdle(from());
    });
    expect(fake.queryRenderedFeatures).not.toHaveBeenCalled();
    over(2, OUTLINE_FILL_LAYER, 15_000);
    expect(readout()).toBe('Land 2WMA');
  });

  it('shows a dot is clickable, without marking an outline', () => {
    over(1, POINT_LAYER);
    expect(fake.canvas.style.cursor).toBe('pointer');
    expect([...fake.edged]).toEqual([]);
  });

  it('marks the outline again when another base map has built the shapes anew', () => {
    fake.hasOutlines = false;
    over(1);
    expect([...fake.edged]).toEqual([]);
    fake.hasOutlines = true;
    for (const listener of fake.listeners) listener();
    expect([...fake.edged]).toEqual([1]);
  });

  it('asks the map nothing about what it drew, which only the browser tests need', () => {
    act(() => {
      props().onIdle(from());
    });
    expect(fake.queryRenderedFeatures).not.toHaveBeenCalled();
    expect(document.querySelector('[data-rendered-points]')).toBeNull();
  });
});
