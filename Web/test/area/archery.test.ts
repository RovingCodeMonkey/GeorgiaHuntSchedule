import { describe, expect, it } from 'vitest';
import { archeryScope } from '../../src/area/archery';

const tagged = (weapon_type: string) => ({ weapon_type, specifications: ['Archery Only Area'] });

describe('archeryScope', () => {
  it('is null without tagged hunts', () => {
    expect(archeryScope([{ weapon_type: 'Firearms', specifications: [] }])).toBeNull();
  });

  it('is all when every tagged hunt is Archery (an area its notes make archery only)', () => {
    expect(archeryScope([tagged('Archery'), tagged('Archery'), { weapon_type: 'Shotgun', specifications: [] }])).toBe(
      'all',
    );
  });

  it('is some when a tagged hunt keeps another weapon (deer-only areas)', () => {
    expect(archeryScope([tagged('Archery'), tagged('Not Specified')])).toBe('some');
  });
});
