import { describe, expect, it } from 'vitest';
import {
  countiesLabel,
  countLabel,
  dateLabel,
  dateRangeLabel,
  huntTitle,
  isUnspecifiedWeapon,
  milesLabel,
  seasonLabel,
  seasonLabelShort,
  weaponLabel,
} from '../../src/search/format';

describe('search format helpers', () => {
  it('suppresses "Not Specified" in hunt titles and weapon cells', () => {
    expect(isUnspecifiedWeapon('Not Specified')).toBe(true);
    expect(isUnspecifiedWeapon('Archery')).toBe(false);
    expect(weaponLabel('Not Specified')).toBe('—');
    expect(weaponLabel('Archery')).toBe('Archery');
    expect(huntTitle({ animal: 'Deer', weapon_type: 'Archery' })).toBe('Deer · Archery');
    expect(huntTitle({ animal: 'Dove', weapon_type: 'Not Specified' })).toBe('Dove');
    expect(huntTitle({ animal: 'Dove', weapon_type: 'not specified' })).toBe('Dove');
  });

  it('formats seasons, dates, counties, distances, and counts', () => {
    expect(seasonLabel(2026)).toBe('2026–2027');
    expect(seasonLabelShort(2026)).toBe('2026–27');
    expect(dateLabel('2026-09-12')).toBe('Sep 12, 2026');
    expect(dateLabel(null)).toBeNull();
    expect(dateRangeLabel('2026-09-12', '2026-10-16')).toBe('Sep 12 – Oct 16, 2026');
    expect(countiesLabel(['Jasper'])).toBe('Jasper County');
    expect(countiesLabel(['Jasper', 'Jones', 'Putnam'])).toBe('Jasper, Jones and Putnam counties');
    expect(milesLabel(0)).toBe('Under 1 mi');
    expect(milesLabel(0.99)).toBe('Under 1 mi');
    expect(milesLabel(1)).toBe('1 mi');
    expect(milesLabel(4.26)).toBe('4 mi');
    expect(milesLabel(9.7)).toBe('10 mi');
    expect(milesLabel(18.4)).toBe('18 mi');
    expect(countLabel(1, 'hunt')).toBe('1 hunt');
    expect(countLabel(1200, 'hunt')).toBe('1,200 hunts');
  });
});
