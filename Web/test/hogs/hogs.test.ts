import { describe, expect, it } from 'vitest';
import { hogRuleLine, hogSeasonLines, hogSeasonName } from '../../src/hogs/hogs';

const season = (animal: string, weapon_type: string, start_date: string | null = null, end_date = start_date) => ({
  animal,
  weapon_type,
  start_date,
  end_date,
});

describe('hog rule wording', () => {
  it('names deer and bear seasons with their weapon, others by the animal', () => {
    expect(hogSeasonName(season('Deer', 'Archery'))).toBe('deer archery');
    expect(hogSeasonName(season('Bear', 'Firearms'))).toBe('bear firearms');
    expect(hogSeasonName(season('Deer', 'Not Specified'))).toBe('deer');
    expect(hogSeasonName(season('Turkey', 'Turkey Weapons'))).toBe('turkey');
    expect(hogSeasonName(season('Squirrel', 'Small Game Weapons'))).toBe('squirrel');
  });

  it('lists the seasons a hog hunt follows', () => {
    expect(hogRuleLine(null)).toBeNull();
    expect(hogRuleLine({ seasons: [] })).toBeNull();
    expect(hogRuleLine({ seasons: [season('Deer', 'Archery')] })).toBe('During deer archery season');
    expect(hogRuleLine({ seasons: [season('Deer', 'Archery'), season('Turkey', 'Shotgun')] })).toBe(
      'During deer archery and turkey seasons',
    );
    // Two turkey seasons read once.
    expect(
      hogRuleLine({
        seasons: [
          season('Squirrel', 'Small Game Weapons'),
          season('Turkey', 'A'),
          season('Turkey', 'B'),
          season('Rabbit', 'C'),
        ],
      }),
    ).toBe('During squirrel, turkey and rabbit seasons');
  });

  it('gives each season with its dates', () => {
    expect(hogSeasonLines(null)).toEqual([]);
    expect(
      hogSeasonLines({
        seasons: [
          season('Deer', 'Archery', '2026-09-12', '2026-10-09'),
          season('Turkey', 'Shotgun'),
          season('Dove', 'Not Specified', '2026-09-05', '2026-09-20'),
        ],
      }),
    ).toEqual([
      'Deer · Archery: Sep 12 – Oct 9, 2026',
      'Turkey · Shotgun: dates not published',
      'Dove: Sep 5 – Sep 20, 2026',
    ]);
  });
});
