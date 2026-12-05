import { describe, expect, it } from 'vitest';
import type { LandRut } from '../../src/api/client';
import {
  partLabel,
  rutCellRows,
  rutChipLabel,
  rutFilterAvailable,
  rutLines,
  rutWindow,
  searchRutWindow,
  stagesLabel,
  withoutStaleRut,
} from '../../src/rut/rut';
import { toApiBody } from '../../src/search/request';
import { searchSchema } from '../../src/search/schema';

/** Cedar Creek WMA: Jasper and Putnam peak Oct 27, Jones Nov 3 (the plan's worked example). */
const CEDAR: LandRut = {
  parts: [
    { peak_start: '10-27', counties: ['Jasper', 'Putnam'], low_sample: false },
    { peak_start: '11-03', counties: ['Jones'], low_sample: false },
  ],
};

const hunt = { start_date: '2026-11-10', end_date: '2026-11-12' };

describe('rut filter availability', () => {
  it('exists only with Deer on the public-land side', () => {
    expect(rutFilterAvailable({ animal: ['Deer'] })).toBe(true);
    expect(rutFilterAvailable({ animal: ['Bear', 'deer'] })).toBe(true);
    expect(rutFilterAvailable({})).toBe(false);
    expect(rutFilterAvailable({ animal: ['Bear'] })).toBe(false);
    expect(rutFilterAvailable({ scope: 'statewide', animal: ['Deer'] })).toBe(false);
  });

  it('drops a rut filter that no longer applies, and keeps one that does', () => {
    expect(withoutStaleRut({ animal: ['Bear'], rut: ['peak'], page: 2 })).toEqual({ animal: ['Bear'], page: 2 });
    expect(withoutStaleRut({ scope: 'statewide', animal: ['Deer'], rut: ['peak'] })).not.toHaveProperty('rut');
    const kept = { animal: ['Deer'], rut: ['peak' as const] };
    expect(withoutStaleRut(kept)).toBe(kept);
  });

  it('reads stage keys from links, and drops unknown ones', () => {
    expect(searchSchema.parse({ rut: ['peak', 'chasing'] }).rut).toEqual(['peak', 'chasing']);
    expect(searchSchema.parse({ rut: ['rutting'] }).rut).toBeUndefined();
  });

  it('sends rut_stage only with Deer on the public-land side', () => {
    const ctx = { season: 2026, location: null, today: '2026-11-10', isLatestSeason: false };
    expect(toApiBody({ animal: ['Deer'], rut: ['peak', 'peak', 'post'] }, ctx).rut_stage).toEqual(['peak', 'post']);
    expect(toApiBody({ animal: ['Bear'], rut: ['peak'] }, ctx)).not.toHaveProperty('rut_stage');
    expect(toApiBody({ rut: ['peak'] }, ctx)).not.toHaveProperty('rut_stage');
    expect(toApiBody({ scope: 'statewide', animal: ['Deer'], rut: ['peak'] }, ctx)).not.toHaveProperty('rut_stage');
  });

  it('labels the chip in stage order', () => {
    expect(rutChipLabel(['peak', 'chasing'])).toBe('Rut: Seeking & chasing, Peak breeding');
  });
});

describe('rut window', () => {
  it('prefers the Going days, then the search’s dates inside the hunt, then the hunt', () => {
    expect(rutWindow(hunt, { from: '2026-11-11', to: '2026-11-11' }, { start: '2026-11-10' })).toEqual({
      from: '2026-11-11',
      to: '2026-11-11',
      source: 'mark',
    });
    expect(rutWindow(hunt, null, { start: '2026-11-11', end: '2026-11-30' })).toEqual({
      from: '2026-11-11',
      to: '2026-11-12',
      source: 'search',
    });
    expect(rutWindow(hunt, null, { start: '2026-11-01' })).toEqual({
      from: '2026-11-10',
      to: '2026-11-12',
      source: 'hunt',
    });
    expect(rutWindow(hunt, null, {})).toMatchObject({ source: 'hunt' });
    // Dates that miss the hunt (the area page has none) describe the whole hunt.
    expect(rutWindow(hunt, null, { end: '2026-10-01' })).toMatchObject({ from: '2026-11-10', source: 'hunt' });
    expect(rutWindow({ start_date: null, end_date: null }, null, {})).toBeNull();
  });

  it('uses the map’s search dates only when both ends are set', () => {
    expect(searchRutWindow({ start: '2026-11-10', end: '2026-11-10' })).toMatchObject({ source: 'search' });
    expect(searchRutWindow({ start: '2026-11-10' })).toBeNull();
    expect(searchRutWindow({})).toBeNull();
  });
});

describe('rut lines', () => {
  it('gives every part its own stages, never an average', () => {
    const lines = rutLines(CEDAR, 2026, { from: '2026-11-10', to: '2026-11-12' });
    // Jasper/Putnam: peak Oct 27–Nov 9, post-rut from Nov 10. Jones: peak Nov 3–16.
    expect(lines.map((l) => [partLabel(l.part), stagesLabel(l.stages)])).toEqual([
      ['Jasper, Putnam Co.', 'Post-rut'],
      ['Jones Co.', 'Peak breeding'],
    ]);
    expect(stagesLabel(rutLines(CEDAR, 2026, { from: '2026-10-20', to: '2026-11-02' })[0]?.stages ?? [])).toBe(
      'Seeking & chasing → Peak breeding',
    );
  });

  it('runs December peaks into January of the hunt year', () => {
    const seminole: LandRut = { parts: [{ peak_start: '12-22', counties: ['Seminole'], low_sample: false }] };
    expect(rutLines(seminole, 2026, { from: '2027-01-05', to: '2027-01-05' })[0]?.stages).toEqual(['post']);
    expect(rutLines(seminole, 2026, null)[0]).toMatchObject({ stages: [], peak: '2026-12-22' });
  });

  it('merges parts that read the same for a table cell, keeping certainty apart', () => {
    const land: LandRut = {
      parts: [
        { peak_start: '10-27', counties: ['Jasper'], low_sample: false },
        { peak_start: '11-03', counties: ['Jones'], low_sample: false },
        { peak_start: '11-03', counties: ['Clay'], low_sample: true },
      ],
    };
    // Nov 5: peak breeding in all three.
    const withDays = rutCellRows(rutLines(land, 2026, { from: '2026-11-05', to: '2026-11-05' }), true);
    expect(withDays.map((r) => [r.stages, r.counties, r.lowSample])).toEqual([
      [['peak'], ['Jasper', 'Jones'], false],
      [['peak'], ['Clay'], true],
    ]);
    // Without days, parts merge only by peak week.
    expect(rutCellRows(rutLines(land, 2026, null), false).map((r) => r.counties)).toEqual([
      ['Jasper'],
      ['Jones'],
      ['Clay'],
    ]);
  });

  it('says when the days have no rut activity', () => {
    expect(stagesLabel(rutLines(CEDAR, 2026, { from: '2026-08-15', to: '2026-08-31' })[0]?.stages ?? [])).toBe(
      'No rut activity',
    );
  });
});
