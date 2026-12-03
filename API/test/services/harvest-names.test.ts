import { describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { createAreaResolver, type HuntPlace, type LandPlace } from '../../src/services/harvest-names.js';

/** Our spellings (2024–2025 booklets and the locations file); ids are arbitrary. */
const LANDS: LandPlace[] = [
  { id: 1, name: 'BULLARD CREEK WMA' },
  { id: 2, name: 'BULLARD CREEK WMA— BELL TELEPHONE, MONTGOMERY, AND OCMULGEE TRACTS' },
  { id: 3, name: 'DI-LANE PLANTATION WMA' },
  { id: 4, name: 'OCMULGEE WMA' },
  { id: 5, name: 'OCMULGEE WMA— GUM SWAMP CREEK' },
  { id: 6, name: 'OHOOPEE DUNES NORTH WMA' },
  { id: 7, name: 'OHOOPEE DUNES SOUTH WMA' },
  { id: 8, name: 'REDLANDS WMA' },
  { id: 9, name: 'REDLANDS WMA— WATSONS SPRINGS AREA' },
  { id: 10, name: 'RIVER CREEK, THE ROLF & ALEXANDRA KAUKA WMA' },
  { id: 11, name: 'WEST POINT WMA' },
  { id: 12, name: 'WEST POINT WMA— DIXIE CREEK AREA' },
  { id: 13, name: 'TALLAPOOSA RIVER VPA' },
  { id: 14, name: 'CHATTAHOOCHEE FALL LINE WMA—ALMO' },
  { id: 15, name: 'CHATTAHOOCHEE FALL LINE WMA—HILLIARD' },
  { id: 16, name: 'BERRY COLLEGE WMA' },
];

/** Hunt locations without a public land. */
const HUNTS: HuntPlace[] = [
  { locationName: 'Berry College WMA', publicLandId: 16 },
  { locationName: 'Otting Tract WMA', publicLandId: null },
  { locationName: 'Standing Boy Creek Recreation Area', publicLandId: null },
  { locationName: 'Chattahoochee Fall Line WMA—Almo, Ft. Perry, Hilliard', publicLandId: null },
];

const resolve = createAreaResolver({ huntPlaces: HUNTS, lands: LANDS, aliases: georgiaProfile.harvest.areaAliases });

describe('createAreaResolver', () => {
  it.each([
    ['Berry College WMA', 16, null, 'exact'],
    ['Di-Lane WMA', 3, null, 'loose'],
    ['Ohoopee Dunes WMA - North Tract', 6, null, 'loose'],
    ['West Point WMA - Dixie Creek', 12, null, 'loose'],
    ['Tallapoosa River WMA', 13, null, 'loose'],
    ['Otting WMA', null, 'Otting Tract WMA', 'loose'],
    ['Redlands WMA - Watsons Spring Area', 9, null, 'tokens'],
    ['River Creek, The Rolf and Alexandra Kauka WMA', 10, null, 'tokens'],
    ['Bullard Creek WMA - Ocmulgee Tract', 2, null, 'tokens'],
    [
      'Chattahoochee Fall Line (Almo, Ft. Perry, Hilliard)',
      null,
      'Chattahoochee Fall Line WMA—Almo, Ft. Perry, Hilliard',
      'loose',
    ],
    ['Ocmulgee WMA - West Lake Road Tract', 4, null, 'prefix'],
    ['Standing Boy State Park', null, 'Standing Boy Creek Recreation Area', 'alias'],
  ])('%s', (name, publicLandId, locationName, method) => {
    expect(resolve(name)).toMatchObject({ publicLandId, locationName, method });
  });

  it('finds nothing for areas we do not list', () => {
    expect(resolve('Johns Mountain WMA')).toBeNull();
  });

  it('does not guess between two equally good places', () => {
    // "Ohoopee Dunes" is in both the North and the South names.
    expect(resolve('Ohoopee Dunes WMA')).toBeNull();
  });
});
