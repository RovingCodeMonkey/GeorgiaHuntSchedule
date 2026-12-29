import { createExpression, type StylePropertySpecification } from '@maplibre/maplibre-gl-style-spec';
import type { LayerProps } from 'react-map-gl/maplibre';
import { describe, expect, it } from 'vitest';
import type { HuntLocationFeature, LandMapFeature } from '../../src/api/client';
import { contrastRatio, LABEL_CONTRAST } from '../../src/map/contrast';
import {
  BARE_LABEL_LAYER,
  bucketLayerId,
  EDGE_LABEL_FADE,
  EDGE_LABELS_SOURCE,
  edgeLabelFeatures,
  edgeLabelLayer,
  edgeRuns,
  EMPHASIS_BARE_LABEL_LAYER,
  EMPHASIS_LABEL_LAYER,
  emphasisOf,
  FADE_BUCKETS,
  fadeBucket,
  LABEL_FADE,
  LABEL_LAYER_IDS,
  labelColor,
  labelFeatures,
  labelLayers,
  labelName,
  labelOpacity,
  OUTLINE_EDGE_LABEL_LAYER,
  straightRuns,
  visibleLabels,
} from '../../src/map/labels';
import { LOCATION_TYPE_COLORS } from '../../src/map/layers';

const point = (id: number, name = `Land ${String(id)}`, type = 'WMA'): HuntLocationFeature => ({
  type: 'Feature',
  id,
  geometry: { type: 'Point', coordinates: [-84 + id / 10, 33] },
  properties: {
    public_land_id: id,
    name,
    location_type: type as HuntLocationFeature['properties']['location_type'],
    hunt_count: 3,
    animals: ['Deer'],
    distance_miles: null,
    rut: null,
    land_change: null,
    archery_only: false,
  },
});

const outline = (id: number, ...labels: [point: [number, number], fitZoom: number][]): LandMapFeature => ({
  type: 'Feature',
  id,
  geometry: { type: 'MultiPolygon', coordinates: [] },
  properties: {
    public_land_id: id,
    location_type: 'WMA',
    labels: labels.map(([point, fitZoom]) => ({ point, fit_zoom: fitZoom })),
  },
});

/** A layer's `text-opacity`, evaluated by MapLibre's own expression engine at `zoom`. */
const OPACITY_SPEC = {
  type: 'number',
  'property-type': 'data-constant',
  expression: { interpolated: true, parameters: ['zoom'] },
} as unknown as StylePropertySpecification;
function evaluateOpacity(layer: LayerProps, zoom: number): number {
  const paint = (layer as { paint: Record<string, unknown> }).paint;
  const compiled = createExpression(paint['text-opacity'], 'text-opacity', OPACITY_SPEC);
  if (compiled.result !== 'success') throw new Error(JSON.stringify(compiled.value));
  return compiled.value.evaluate({ zoom }) as number;
}

type ZoomedLayer = LayerProps & { readonly minzoom?: number; readonly maxzoom?: number };
const layerById = (layers: LayerProps[], id: string): ZoomedLayer => {
  const layer = layers.find((l) => l.id === id);
  if (!layer) throw new Error(`no layer ${id}`);
  return layer;
};

describe('labelName', () => {
  it('drops a trailing note in brackets and keeps the type word', () => {
    expect(labelName('Lake Seminole WMA (Outside of WMAS)')).toBe('Lake Seminole WMA');
    expect(labelName('Cohutta WMA')).toBe('Cohutta WMA');
    expect(labelName('Altamaha WMA— Buffalo Swamp, Lewis Island, and McGowan Lake Tracts')).toBe(
      'Altamaha WMA— Buffalo Swamp, Lewis Island, and McGowan Lake Tracts',
    );
    expect(labelName('(Unnamed)')).toBe('(Unnamed)');
  });
});

describe('the fade', () => {
  it('fades in as the clusters break up, holds, then fades out by the piece’s fit zoom', () => {
    expect(labelOpacity(8.5, 13)).toBe(0);
    expect(labelOpacity(9, 13)).toBe(0);
    expect(labelOpacity(9.25, 13)).toBeCloseTo(0.5);
    expect(labelOpacity(9.5, 13)).toBe(1);
    expect(labelOpacity(12, 13)).toBe(1);
    expect(labelOpacity(12.5, 13)).toBeCloseTo(0.5);
    expect(labelOpacity(13, 13)).toBe(0);
    expect(labelOpacity(14, 13)).toBe(0);
  });

  it('buckets fit zooms by half a step, never before the biggest land’s floor', () => {
    expect(fadeBucket(12.3)).toBe(12.5);
    expect(fadeBucket(12.2)).toBe(12);
    expect(fadeBucket(8.9)).toBe(LABEL_FADE.minFit);
    expect(fadeBucket(17)).toBe(LABEL_FADE.maxFit);
    expect(FADE_BUCKETS[0]).toBe(LABEL_FADE.maxFit);
    expect(FADE_BUCKETS.at(-1)).toBe(LABEL_FADE.minFit);
  });

  it('gives every bucket layer its own maxzoom and a zoom curve that matches labelOpacity', () => {
    const layers = labelLayers({ emphasised: null, scheme: 'light', basemap: 'streets' });
    for (const bucket of FADE_BUCKETS) {
      const layer = layerById(layers, bucketLayerId(bucket));
      expect(layer.maxzoom).toBe(bucket);
      expect(layer.minzoom).toBe(LABEL_FADE.inStart);
      for (let z = LABEL_FADE.inStart; z <= bucket; z += 0.125) {
        expect(evaluateOpacity(layer, z)).toBeCloseTo(labelOpacity(z, bucket), 2);
      }
    }
    // The biggest pieces still show solid at zoom 10.5, half faded at 11.
    expect(evaluateOpacity(layerById(layers, bucketLayerId(LABEL_FADE.minFit)), 10.5)).toBe(1);
    expect(evaluateOpacity(layerById(layers, bucketLayerId(LABEL_FADE.minFit)), 11)).toBeCloseTo(0.5, 2);
  });

  it('orders the layers so the biggest lands, then the emphasised one, are placed first', () => {
    const ids = labelLayers({ emphasised: null, scheme: 'light', basemap: 'streets' }).map((l) => l.id);
    expect(ids).toEqual(LABEL_LAYER_IDS);
    expect(ids.indexOf(bucketLayerId(16))).toBeLessThan(ids.indexOf(bucketLayerId(LABEL_FADE.minFit)));
    expect(ids.slice(-2)).toEqual([EMPHASIS_LABEL_LAYER, EMPHASIS_BARE_LABEL_LAYER]);
  });

  it('keeps the emphasised land’s name one step longer, in a layer of its own', () => {
    const layers = labelLayers({
      emphasised: { id: 7, fadeZoom: 12, bare: false },
      scheme: 'light',
      basemap: 'streets',
    });
    const emphasis = layerById(layers, EMPHASIS_LABEL_LAYER);
    expect(emphasis.maxzoom).toBe(13);
    expect(evaluateOpacity(emphasis, 12)).toBe(1);
    expect(JSON.stringify((emphasis as { filter: unknown }).filter)).toContain('["==",["get","public_land_id"],7]');
    const bucket = layerById(layers, bucketLayerId(12));
    expect(JSON.stringify((bucket as { filter: unknown }).filter)).toContain('["!=",["get","public_land_id"],7]');
  });
});

describe('labelFeatures', () => {
  it('names outlined lands at their label point and the others beside their dot', () => {
    const labels = labelFeatures(
      [outline(1, [[-83.5, 34.5], 12.3]), outline(9, [[-80, 30], 11])],
      [point(1, 'Cohutta WMA (North)'), point(2)],
    );
    expect(labels.features).toHaveLength(2);
    expect(labels.features[0]).toMatchObject({
      geometry: { coordinates: [-83.5, 34.5] },
      properties: { public_land_id: 1, name: 'Cohutta WMA', fade_zoom: 12.5, sort: 12.3, bare: false },
    });
    expect(labels.features[1]).toMatchObject({
      geometry: { coordinates: [-83.8, 33] },
      properties: { public_land_id: 2, fade_zoom: LABEL_FADE.bareFit, bare: true },
    });
    expect(emphasisOf(labels, 2)).toEqual({ id: 2, fadeZoom: LABEL_FADE.bareFit, bare: true });
    expect(emphasisOf(labels, 9)).toBeNull();
    expect(emphasisOf(labels, null)).toBeNull();
  });

  it('names every piece of a land, each fading at its own zoom, under its own feature id', () => {
    const labels = labelFeatures(
      [outline(4, [[-83, 34], 11.6], [[-82.5, 34.2], 13.1], [[-82.8, 33.7], 14.4])],
      [point(4, 'Lake Seminole WMA')],
    );
    expect(labels.features.map((f) => [f.id, f.geometry.coordinates, f.properties.fade_zoom])).toEqual([
      [400, [-83, 34], 11.5],
      [401, [-82.5, 34.2], 13],
      [402, [-82.8, 33.7], 14.5],
    ]);
    expect(new Set(labels.features.map((f) => f.properties.public_land_id))).toEqual(new Set([4]));
    // Hovered, every piece shows until the last one's fade (plus the emphasis step).
    expect(emphasisOf(labels, 4)).toEqual({ id: 4, fadeZoom: 14.5, bare: false });
  });

  it('puts a land with an outline but no label points beside its dot', () => {
    const labels = labelFeatures([outline(5)], [point(5)]);
    expect(labels.features).toMatchObject([{ id: 500, properties: { bare: true } }]);
  });

  it('puts the dots’ names to the right of the dot', () => {
    const layers = labelLayers({ emphasised: null, scheme: 'light', basemap: 'streets' });
    const bare = layerById(layers, BARE_LABEL_LAYER) as { layout: Record<string, unknown> };
    expect(bare.layout['text-anchor']).toBe('left');
    expect(layerById(layers, BARE_LABEL_LAYER).maxzoom).toBe(LABEL_FADE.bareFit);
  });
});

describe('straightRuns', () => {
  it('splits a square into four whole sides', () => {
    const square: [number, number][] = [
      [-84, 33],
      [-83.99, 33],
      [-83.99, 33.01],
      [-84, 33.01],
      [-84, 33],
    ];
    const runs = straightRuns(square);
    expect(runs).toHaveLength(4);
    expect(runs.every((run) => run.length === 2)).toBe(true);
  });

  it('keeps a side whole when the ring starts in the middle of it', () => {
    const ring: [number, number][] = [
      [-83.995, 33],
      [-83.99, 33],
      [-83.99, 33.01],
      [-84, 33.01],
      [-84, 33],
      [-83.995, 33],
    ];
    const runs = straightRuns(ring);
    expect(runs).toHaveLength(4);
    // The south side merges [-84, 33] -> [-83.995, 33] -> [-83.99, 33] into one run.
    expect(runs.some((run) => run.length === 3 && run[0]?.[0] === -84 && run[2]?.[0] === -83.99)).toBe(true);
  });

  it('splits a curving shoreline so no run bends past the angle limit, and handles smooth rings', () => {
    const arc: [number, number][] = [];
    const steps = 24;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      arc.push([-84 + Math.cos(a) * 0.02, 33 + Math.sin(a) * 0.02]);
    }
    const runs = straightRuns(arc);
    expect(runs.length).toBeGreaterThanOrEqual(8);
    expect(runs.every((run) => run.length >= 2)).toBe(true);
  });

  it('drops tiny jagged segments below minLengthMeters', () => {
    const tiny: [number, number][] = [
      [-84, 33],
      [-83.9999, 33],
      [-83.9999, 33.0001],
      [-84, 33.0001],
      [-84, 33],
    ];
    expect(straightRuns(tiny)).toEqual([]);
    expect(straightRuns([[-84, 33], [-83.99, 33]])).toEqual([]);
  });
});

describe('names along the edges', () => {
  const layer = edgeLabelLayer('light', 'streets') as ZoomedLayer & {
    readonly source: string;
    readonly filter?: unknown;
    readonly layout: Record<string, unknown>;
    readonly paint: Record<string, unknown>;
  };

  it('centres labels along straight-run line features without needing a filter', () => {
    expect(layer.source).toBe(EDGE_LABELS_SOURCE);
    expect(layer.layout['symbol-placement']).toBe('line-center');
    expect(layer.layout['text-field']).toEqual(['get', 'name']);
    expect(layer.filter).toBeUndefined();
  });

  it('fade in as the biggest pieces lose the name inside them, and stay', () => {
    expect(layer.minzoom).toBe(LABEL_FADE.minFit);
    expect(layer.maxzoom).toBeUndefined();
    expect(evaluateOpacity(layer, 11.5)).toBe(0);
    expect(evaluateOpacity(layer, 12)).toBeCloseTo(EDGE_LABEL_FADE.opacity / 2);
    expect(evaluateOpacity(layer, 12.5)).toBeCloseTo(EDGE_LABEL_FADE.opacity);
    expect(evaluateOpacity(layer, 17)).toBeCloseTo(EDGE_LABEL_FADE.opacity);
  });

  it('are not counted with the names inside, and share their colours', () => {
    expect(LABEL_LAYER_IDS).not.toContain(OUTLINE_EDGE_LABEL_LAYER);
    for (const scheme of ['light', 'dark'] as const) {
      for (const basemap of ['streets', 'topo', 'satellite'] as const) {
        const inside = labelLayers({ emphasised: null, scheme, basemap })[0] as unknown as typeof layer;
        const edge = edgeLabelLayer(scheme, basemap) as unknown as typeof layer;
        expect(edge.paint['text-color']).toEqual(inside.paint['text-color']);
        expect(edge.paint['text-halo-color']).toEqual(inside.paint['text-halo-color']);
      }
    }
  });

  it('builds line features only for lands in the results, including multi-polygon outlines', () => {
    const square = [
      [
        [-84, 33],
        [-83.99, 33],
        [-83.99, 33.01],
        [-84, 33.01],
        [-84, 33],
      ],
    ];
    const landOne: LandMapFeature = {
      type: 'Feature',
      id: 1,
      geometry: { type: 'MultiPolygon', coordinates: [square] },
      properties: { public_land_id: 1, location_type: 'WMA', labels: [] },
    };
    const landTwo: LandMapFeature = {
      type: 'Feature',
      id: 2,
      geometry: { type: 'MultiPolygon', coordinates: [square] },
      properties: { public_land_id: 2, location_type: 'Federal Land', labels: [] },
    };
    const omitted: LandMapFeature = {
      type: 'Feature',
      id: 9,
      geometry: { type: 'MultiPolygon', coordinates: [square] },
      properties: { public_land_id: 9, location_type: 'WMA', labels: [] },
    };
    const fc = edgeLabelFeatures(
      edgeRuns([landOne, landTwo, omitted]),
      new Map([
        [1, point(1, 'Lake Seminole WMA (Outside of WMAS)', 'WMA')],
        [2, point(2, 'Savannah NWR', 'Federal Land')],
      ]),
    );
    expect(fc.features).toHaveLength(8);
    expect(fc.features.slice(0, 4).every((f) => f.properties.name === 'Lake Seminole WMA')).toBe(true);
    expect(fc.features.slice(4).every((f) => f.properties.location_type === 'Federal Land')).toBe(true);
    expect(fc.features.some((f) => f.properties.public_land_id === 9)).toBe(false);
  });

  it('puts a name on the land’s own side of its edge, whichever way the outline goes round', () => {
    const square = (west: number, south: number, size: number): [number, number][] => [
      [west, south],
      [west + size, south],
      [west + size, south + size],
      [west, south + size],
      [west, south],
    ];
    const outer = square(-84, 33, 0.1);
    const hole = square(-83.96, 33.04, 0.02);
    /** The latitude of each level side, and whether the land is below it. */
    const sides = (rings: [number, number][][]): Record<string, boolean> => {
      const land: LandMapFeature = {
        type: 'Feature',
        id: 1,
        geometry: { type: 'MultiPolygon', coordinates: [rings] },
        properties: { public_land_id: 1, location_type: 'WMA', labels: [] },
      };
      return Object.fromEntries(
        (edgeRuns([land]).get(1) ?? [])
          .filter(({ coordinates: [a, b] }) => a?.[1] === b?.[1])
          .map(({ coordinates, insideBelow }) => [(coordinates[0]?.[1] ?? 0).toFixed(2), insideBelow]),
      );
    };
    const expected = { '33.00': false, '33.10': true, '33.04': true, '33.06': false };
    expect(sides([outer, hole.toReversed()])).toEqual(expected);
    expect(sides([outer.toReversed(), hole])).toEqual(expected);
  });
});

describe('visibleLabels', () => {
  it('lists the drawn names that still show at this zoom, the emphasised one a step longer', () => {
    const rendered = [
      { properties: { public_land_id: 3, fade_zoom: 12 } },
      { properties: { public_land_id: 1, fade_zoom: 14 } },
      { properties: { public_land_id: 1, fade_zoom: 14 } },
    ];
    expect(visibleLabels(rendered, 11, null)).toEqual([1, 3]);
    expect(visibleLabels(rendered, 12.5, null)).toEqual([1]);
    expect(visibleLabels(rendered, 12.5, { id: 3, fadeZoom: 12, bare: false })).toEqual([1, 3]);
  });
});

describe('labelColor', () => {
  it('reaches 4.5:1 against its halo for every type, scheme and base map', () => {
    for (const type of [...Object.keys(LOCATION_TYPE_COLORS), null]) {
      for (const scheme of ['light', 'dark'] as const) {
        for (const basemap of ['streets', 'topo', 'satellite'] as const) {
          const { text, halo } = labelColor(type, scheme, basemap);
          expect(contrastRatio(text, halo), `${String(type)} ${scheme} ${basemap}`).toBeGreaterThanOrEqual(
            LABEL_CONTRAST,
          );
        }
      }
    }
  });

  it('uses dark text on light maps and white text on dark mode and imagery', () => {
    expect(labelColor('WMA', 'light', 'streets').halo).toBe('#ffffff');
    expect(labelColor('WMA', 'dark', 'streets').text).toBe('#ffffff');
    expect(labelColor('WMA', 'light', 'satellite').text).toBe('#ffffff');
  });
});
