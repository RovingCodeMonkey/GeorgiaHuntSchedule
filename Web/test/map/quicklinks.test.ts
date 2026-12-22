import { describe, expect, it } from 'vitest';
import { fitZoom, googleMapsUrl, onxUrl, POINT_ZOOM } from '../../src/map/quicklinks';

describe('map quicklinks', () => {
  it('opens onX in the owner’s link format, at zoom 15 for a land with only a point', () => {
    expect(onxUrl({ lat: 32.40993, lon: -83.77619, bounds: null })).toBe(
      'https://webmap.onxmaps.com/hunt/map/query/32.409930,-83.776190,15.00/overview',
    );
    expect(fitZoom(null)).toBe(POINT_ZOOM);
  });

  it('centres onX on the middle of the outline’s box, not on the access point', () => {
    const url = onxUrl({ lat: 33.01, lon: -84.09, bounds: [-84.1, 33, -84, 33.1] });
    expect(url).toMatch(/\/query\/33\.050000,-84\.050000,\d+\.\d{2}\/overview$/);
  });

  it('fits a small dove field at the closest zoom, 16', () => {
    expect(fitZoom([-83.502, 32.499, -83.499, 32.501])).toBe(16);
  });

  it('fits a large WMA at about zoom 11', () => {
    const zoom = fitZoom([-84.12, 33, -84, 33.1]);
    expect(zoom).toBeGreaterThan(10.5);
    expect(zoom).toBeLessThan(12);
  });

  it('lets the taller side decide for a tall, narrow land', () => {
    // The same narrow width; only the height differs, so the latitude span sets the zoom.
    expect(fitZoom([-84.02, 33, -84, 33.1])).toBeLessThan(fitZoom([-84.02, 33, -84, 33.02]) - 1);
  });

  it('never opens wider than zoom 10, even for a whole national forest', () => {
    expect(fitZoom([-85, 34, -83.5, 35])).toBe(10);
  });

  it('gives Google Maps driving directions to the target point only', () => {
    expect(googleMapsUrl({ lat: 33.05, lon: -84.05, bounds: [-84.1, 33, -84, 33.1] })).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=33.05000,-84.05000',
    );
  });
});
