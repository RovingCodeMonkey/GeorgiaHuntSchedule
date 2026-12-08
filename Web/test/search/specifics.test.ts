import { describe, expect, it } from 'vitest';
import type { AnimalGroup } from '../../src/api/client';
import { toApiBody } from '../../src/search/request';
import { searchSchema } from '../../src/search/schema';
import {
  canonicalTags,
  migrateSpecifications,
  SPECIALTY_CHIPS,
  specialtyChipLabel,
  specificChipLabel,
  visibleSpecialty,
  visibleSpecifics,
  withoutStaleSpecifics,
} from '../../src/search/specifics';

const GROUPS: AnimalGroup[] = [
  { key: 'big-game', label: 'Big game', animals: ['Deer', 'Bear', 'Turkey'] },
  { key: 'small-game', label: 'Small game', animals: ['Squirrel'] },
];

describe('specialty and hunt specifics in the URL', () => {
  it('keeps known tags in their own spelling, dropping others one by one', () => {
    expect(canonicalTags(['quota', 'Nope', 'QUOTA', 'Youth'], ['Quota', 'Youth'])).toEqual(['Quota', 'Youth']);
    const parsed = searchSchema.parse({ specialty: ['youth', 'Bonus'], specification: ['buck only', 'Made up'] });
    expect(parsed.specialty).toEqual(['Youth']);
    expect(parsed.specification).toEqual(['Buck Only']);
    expect(searchSchema.parse({ specialty: ['Nope'] }).specialty).toBeUndefined();
  });

  it('moves an old link’s specialty tags to specialty, and drops retired ones', () => {
    const parsed = searchSchema.parse({ specification: ['Quota', 'Sign-in Required', 'Bonus'], specialty: ['Youth'] });
    expect(parsed.specification).toEqual(['Bonus']);
    expect(parsed.specialty).toEqual(['Youth', 'Quota']);
    expect(searchSchema.parse({ specification: ['Veteran'] })).toEqual({ specialty: ['Veteran'] });
    const plain = { specification: ['Bonus'] };
    expect(migrateSpecifications(plain)).toBe(plain);
  });

  it('drops deer-only specifics once Deer is gone, unless the groups aren’t known', () => {
    expect(withoutStaleSpecifics({ animal: ['Bear'], specification: ['Bonus', 'Dog Hunting'] }, GROUPS)).toEqual({
      animal: ['Bear'],
      specification: ['Dog Hunting'],
    });
    expect(withoutStaleSpecifics({ specification: ['Buck Only'] }, GROUPS)).toEqual({ specification: undefined });
    const big = { animal_group: ['big-game'], specification: ['Buck Only'] };
    expect(withoutStaleSpecifics(big, GROUPS)).toBe(big);
    const unknown = { animal_group: ['small-game'], specification: ['Buck Only'] };
    expect(withoutStaleSpecifics(unknown, undefined)).toBe(unknown);
  });

  it('shows the chips the year has; deer-only ones with Deer only', () => {
    expect(visibleSpecialty(['Youth', 'Quota']).map((c) => c.tag)).toEqual(['Quota', 'Youth']);
    expect(visibleSpecifics(['Bonus', 'Dog Hunting', 'Quota'], false).map((c) => c.tag)).toEqual(['Dog Hunting']);
    expect(visibleSpecifics(['Bonus', 'Dog Hunting'], true).map((c) => c.label)).toEqual(['Bonus', 'Dog hunting']);
    expect(SPECIALTY_CHIPS).toHaveLength(6);
  });

  it('labels the active-filter chips', () => {
    expect(specialtyChipLabel('Mobility-Impaired')).toBe('Also: Mobility impaired');
    expect(specificChipLabel('Archery Only Area')).toBe('Archery only');
  });

  it('always asks the API to hide specialty hunts, sending the picked ones and groups', () => {
    const ctx = { season: 2026, location: null, today: '2026-11-10', isLatestSeason: false };
    const body = toApiBody({ specialty: ['Quota'], animal_group: ['small-game'], specification: ['Bonus'] }, ctx);
    expect(body.hide_specialty).toBe(true);
    expect(body.specialty).toEqual(['Quota']);
    expect(body.animal_group).toEqual(['small-game']);
    expect(body.specification).toEqual(['Bonus']);
  });
});
