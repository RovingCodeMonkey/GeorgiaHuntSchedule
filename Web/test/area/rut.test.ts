import { describe, expect, it } from 'vitest';
import type { LandRut } from '../../src/api/client';
import { rutBands, rutMonths, showsRut } from '../../src/area/rut';
import { timelineWindow } from '../../src/area/timeline';

const CEDAR: LandRut = {
  parts: [
    { peak_start: '10-27', counties: ['Jasper', 'Putnam'], low_sample: false },
    { peak_start: '11-03', counties: ['Jones'], low_sample: false },
  ],
};

describe('rutBands', () => {
  it('places every stage of each part on the season timeline’s axis', () => {
    const window = timelineWindow(2026, []); // Aug 1, 2026 – May 31, 2027
    const [jasper, jones] = rutBands(window, CEDAR, 2026);
    expect(jasper?.bands.map((b) => [b.stage.key, b.stage.from, b.stage.to])).toEqual([
      ['pre', '2026-09-29', '2026-10-12'],
      ['chasing', '2026-10-13', '2026-10-26'],
      ['peak', '2026-10-27', '2026-11-09'],
      ['post', '2026-11-10', '2026-11-23'],
      ['second', '2026-11-24', '2026-12-07'],
    ]);
    // Aug 1 + 59 days = Sep 29; 14 days wide each, on a 304-day window.
    expect(jasper?.bands[0]?.left).toBeCloseTo(59 / 304);
    expect(jasper?.bands[0]?.width).toBeCloseTo(14 / 304);
    // Jones runs a week later, and its bands touch without gaps.
    const bands = jones?.bands ?? [];
    expect(bands[0]?.left).toBeCloseTo(66 / 304);
    for (let i = 1; i < bands.length; i++) {
      const prev = bands[i - 1];
      expect(bands[i]?.left).toBeCloseTo((prev?.left ?? 0) + (prev?.width ?? 0));
    }
  });

  it('leaves out stages outside the window and clips the ones across its edge', () => {
    const window = { start: '2026-11-01', end: '2026-11-30', days: 30 };
    const [jasper] = rutBands(window, CEDAR, 2026);
    expect(jasper?.bands.map((b) => b.stage.key)).toEqual(['peak', 'post', 'second']);
    expect(jasper?.bands[0]?.left).toBe(0);
    expect(jasper?.stages).toHaveLength(5); // the table still lists every stage
  });
});

describe('rutMonths', () => {
  it('spans whole months from the earliest pre-rut to the latest second rut', () => {
    // Jasper pre-rut from Sep 29; Jones second rut until Dec 14.
    expect(rutMonths(CEDAR, 2026)).toEqual({ start: '2026-09-01', end: '2026-12-31', days: 122 });
    const seminole: LandRut = { parts: [{ peak_start: '12-22', counties: ['Seminole'], low_sample: false }] };
    expect(rutMonths(seminole, 2026)).toMatchObject({ start: '2026-11-01', end: '2027-02-28' });
    expect(rutMonths({ parts: [] }, 2026)).toBeNull();
  });
});

describe('showsRut', () => {
  it('needs rut data and a deer hunt this year', () => {
    expect(showsRut(CEDAR, [{ animal: 'Deer' }])).toBe(true);
    expect(showsRut(CEDAR, [{ animal: 'Squirrel' }])).toBe(false);
    expect(showsRut(null, [{ animal: 'Deer' }])).toBe(false);
    expect(showsRut({ parts: [] }, [{ animal: 'Deer' }])).toBe(false);
  });
});
