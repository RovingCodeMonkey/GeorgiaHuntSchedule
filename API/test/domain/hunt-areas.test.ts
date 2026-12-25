import { describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { areaLineRules, areaLines, areaSamples, foldAreas, type AreaLine } from '../../src/domain/hunt-areas.js';
import type { HuntAreaFields } from '../../src/domain/stores.js';

let nextId = 1;
const hunt = (animal: string, over: Partial<HuntAreaFields> = {}): HuntAreaFields => ({
  id: nextId++,
  publicLandId: 1,
  locationName: 'Alapaha River WMA',
  animal,
  weaponType: 'Not Specified',
  startDate: '2026-11-14',
  endDate: '2027-02-28',
  ...over,
});

const rules = areaLineRules(georgiaProfile.quickFilters, georgiaProfile.animalGroups);
const lines = (...hunts: HuntAreaFields[]): AreaLine[] => areaLines(hunts, rules, georgiaProfile.weaponOrder);

describe('foldAreas', () => {
  it('makes one area of a land whatever the booklet calls it, in the place of its first hunt', () => {
    const far = hunt('Deer', { publicLandId: 2, locationName: 'Zahnd WMA' });
    const a = hunt('Deer', { publicLandId: 7, locationName: 'Altamaha WMA' });
    const b = hunt('Duck', { publicLandId: 7, locationName: 'Altamaha WMA - Butler Island' });
    const areas = foldAreas([a, far, b]);
    expect(areas.map((x) => x.publicLandId)).toEqual([7, 2]);
    expect(areas[0]?.hunts).toEqual([a, b]);
  });

  it('makes a listing without a land an area by its name', () => {
    const areas = foldAreas([
      hunt('Deer', { publicLandId: null, locationName: 'Corps Lakes' }),
      hunt('Bear', { publicLandId: null, locationName: 'Other Lakes' }),
      hunt('Dove', { publicLandId: null, locationName: 'CORPS LAKES' }),
    ]);
    expect(areas.map((x) => x.hunts.length)).toEqual([2, 1]);
  });
});

describe('areaLines', () => {
  it('follows the header buttons, then the other groups, then animals in none', () => {
    const found = lines(
      hunt('Coyote'),
      hunt('Alligator'),
      hunt('Beaver'),
      hunt('Squirrel'),
      hunt('Dove'),
      hunt('Turkey'),
      hunt('Feral Hog'),
      hunt('Deer'),
    );
    expect(found.map((l) => l.label)).toEqual([
      'Deer',
      'Feral hog',
      'Turkey',
      'Migratory birds',
      'Small game',
      'Trapping',
      'Alligator',
      'Coyote',
    ]);
  });

  it('puts an animal of two groups in the first only', () => {
    // Raccoon is both small game and a furbearer.
    expect(lines(hunt('Raccoon')).map((l) => [l.label, l.names])).toEqual([['Small game', ['Raccoon']]]);
  });

  it('names weapons in the booklet’s order for one animal, and animals as listed for a group, whatever the sort', () => {
    const deer = [hunt('Deer', { weaponType: 'Firearms' }), hunt('Deer', { weaponType: 'Archery' }), hunt('Deer')];
    expect(lines(...deer)[0]).toMatchObject({ named: 'weapons', names: ['Archery', 'Firearms'] });
    const [squirrel, rabbit, again] = [hunt('Squirrel'), hunt('Rabbit'), hunt('Squirrel')];
    expect(lines(again, rabbit, squirrel)[0]).toMatchObject({ named: 'animals', names: ['Squirrel', 'Rabbit'] });
  });

  it('gives the earliest and latest opening and closing, leaving out hunts without dates', () => {
    const [line] = lines(
      hunt('Quail', { startDate: '2026-12-22', endDate: null }),
      hunt('Rabbit'),
      hunt('Fox', { startDate: null, endDate: null }),
    );
    expect(line?.days).toEqual({
      firstOpen: '2026-11-14',
      lastOpen: '2026-12-22',
      firstClose: '2026-12-22',
      lastClose: '2027-02-28',
    });
    expect(lines(hunt('Bear', { startDate: null, endDate: null }))[0]?.days).toBeNull();
  });
});

it('areaSamples takes the first hunt of the booklet, and a deer hunt for the CWD notice', () => {
  const [duck, deer, later] = [hunt('Duck'), hunt('Deer'), hunt('Deer')];
  expect(areaSamples([later, deer, duck])).toEqual({ card: duck.id, notice: deer.id });
  expect(areaSamples([duck])).toEqual({ card: duck.id, notice: null });
});
