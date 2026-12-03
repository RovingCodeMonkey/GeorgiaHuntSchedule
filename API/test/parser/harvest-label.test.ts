import { describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { parseHarvestLabel } from '../../src/parser/harvest-label.js';

const parse = (text: string, season = 2025) => parseHarvestLabel(text, season, georgiaProfile.harvest);

describe('parseHarvestLabel', () => {
  it.each([
    [
      'Deer/Bear Firearms Bonus Buck Only Dec 03-Dec 06',
      ['Deer', 'Bear'],
      'Firearms',
      '2025-12-03',
      '2025-12-06',
      ['Bonus'],
    ],
    ['Deer Archery Either Sex', ['Deer'], 'Archery', null, null, []],
    // A season that runs into the new year.
    ['Deer Firearms Either Sex Oct 19 -  Jan 12', ['Deer'], 'Firearms', '2025-10-19', '2026-01-12', []],
    ['Deer Firearms Either Sex Jan 01-Jan 03', ['Deer'], 'Firearms', '2026-01-01', '2026-01-03', []],
    [
      'Deer Firearms Either Sex Youth 09/23 - 09/25 Sign-in',
      ['Deer'],
      'Firearms',
      '2025-09-23',
      '2025-09-25',
      ['Youth'],
    ],
    [
      'Deer Mobility Impaired Firearms Either Sex Oct 30-Nov 02',
      ['Deer'],
      'Firearms',
      '2025-10-30',
      '2025-11-02',
      ['Mobility-Impaired'],
    ],
    [
      'Deer/Bear Hunt-and-Learn Firearms Bonus Either Sex Nov 01-Nov 02 12',
      ['Deer', 'Bear'],
      'Firearms',
      '2025-11-01',
      '2025-11-02',
      ['Hunt & Learn', 'Bonus'],
    ],
    [
      'Bear Primitive Weapons 09/29 - 10/01 Bonus Deer',
      ['Bear'],
      'Primitive Weapons',
      '2025-09-29',
      '2025-10-01',
      ['Bonus'],
    ],
    // "Primitive" alone, and the dog-deer hunts (buckshot only).
    ['Deer/Bear Primitive ESL2D Dec 31-Jan 03', ['Deer', 'Bear'], 'Primitive Weapons', '2025-12-31', '2026-01-03', []],
    ['Deer Firearms Dog Deer Nov 14-Nov 15 3', ['Deer'], 'Shotgun (Buckshot Only)', '2025-11-14', '2025-11-15', []],
    // Older labels: no species, the weapon first, numeric dates with years.
    [
      'Buckshot Only Dog Deer Either Sex 1/06-1/07',
      ['Deer'],
      'Shotgun (Buckshot Only)',
      '2026-01-06',
      '2026-01-07',
      [],
    ],
    ['Archery Either Sex 10/2/2020-10/4/2020', ['Deer'], 'Archery', '2020-10-02', '2020-10-04', []],
    [
      'Deer/Bear Specialty  Archery Either Sex Sep 13-Oct 31',
      ['Deer', 'Bear'],
      'Archery',
      '2025-09-13',
      '2025-10-31',
      ['Specialty'],
    ],
  ])('%s', (text, animals, weaponType, startDate, endDate, tags) => {
    expect(parse(text)).toEqual({ kind: 'ok', label: { animals, weaponType, startDate, endDate, tags } });
  });

  it('skips other species', () => {
    expect(parse('Feral Hogs Firearms Oct 01-Oct 03')).toEqual({ kind: 'other-species' });
  });

  it('refuses labels without a weapon or with impossible dates', () => {
    expect(parse('10/2/2020-10/4/2020')).toEqual({ kind: 'unparsed' });
    expect(parse('Deer Firearms Feb 30-Mar 02')).toEqual({ kind: 'unparsed' });
    expect(parse('Deer Firearms Dec 06-Dec 03')).toEqual({ kind: 'unparsed' });
  });
});
