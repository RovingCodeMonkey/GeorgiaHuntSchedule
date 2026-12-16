import { describe, expect, it } from 'vitest';
import type { LandAreaDto } from '../../src/api/client';
import {
  AREA_KIND_COLORS,
  AREAS_NOTE,
  CORPS_AREAS_NOTE,
  CORPS_MARKED_NOTE,
  areaLabel,
  areaLegend,
  areasNote,
} from '../../src/area/areas';

const geometry: LandAreaDto['geometry'] = { type: 'MultiPolygon', coordinates: [] };
const area = (designation: string, kind: LandAreaDto['kind'], name: string | null = null): LandAreaDto => ({
  name,
  designation,
  kind,
  geometry,
});

describe('areaLegend', () => {
  it('lists the kinds used, most binding first, each with its designations once', () => {
    expect(
      areaLegend([
        area('Archery Deer', 'archery'),
        area('Out Area', 'no-hunting'),
        area('No Hunting Zone', 'no-hunting'),
        area('Out Area', 'no-hunting', 'Range'),
        area('Dog Training', 'other'),
      ]),
    ).toEqual([
      {
        kind: 'no-hunting',
        label: 'No hunting',
        color: AREA_KIND_COLORS['no-hunting'],
        designations: ['No Hunting Zone', 'Out Area'],
      },
      { kind: 'archery', label: 'Archery only', color: AREA_KIND_COLORS.archery, designations: ['Archery Deer'] },
      { kind: 'other', label: 'Other areas', color: AREA_KIND_COLORS.other, designations: ['Dog Training'] },
    ]);
    expect(areaLegend([])).toEqual([]);
  });

  it('puts a Corps lake’s hunting areas after archery-only ones', () => {
    expect(
      areaLegend([area('Hunting area', 'hunting', 'Mill Creek'), area('Archery only: deer, Dec 1–31', 'archery')]),
    ).toEqual([
      {
        kind: 'archery',
        label: 'Archery only',
        color: AREA_KIND_COLORS.archery,
        designations: ['Archery only: deer, Dec 1–31'],
      },
      { kind: 'hunting', label: 'Hunting area', color: AREA_KIND_COLORS.hunting, designations: ['Hunting area'] },
    ]);
  });
});

describe('areasNote', () => {
  it('names the Corps maps for a lake’s hunting areas, DNR’s map otherwise', () => {
    expect(areasNote({ basis: 'corps-areas' })).toBe(CORPS_AREAS_NOTE);
    expect(areasNote({ basis: 'corps-approx' })).toBe(CORPS_AREAS_NOTE);
    // A lake open around its shore, whose map marks only the exceptions.
    expect(areasNote({ basis: 'corps' })).toBe(CORPS_MARKED_NOTE);
    expect(areasNote({ basis: 'own' })).toBe(AREAS_NOTE);
    expect(areasNote(null)).toBe(AREAS_NOTE);
  });
});

describe('areaLabel', () => {
  it('names the area before its designation when DNR named it', () => {
    expect(areaLabel({ name: 'Lake Russell', designation: 'No Hunting Zone' })).toBe('Lake Russell · No Hunting Zone');
    expect(areaLabel({ name: null, designation: 'Archery' })).toBe('Archery');
    expect(areaLabel({ name: 'Archery', designation: 'Archery' })).toBe('Archery');
  });
});
