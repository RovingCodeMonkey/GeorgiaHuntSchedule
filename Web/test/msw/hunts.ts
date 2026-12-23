import type { FilterOptions, HuntDto, HuntSearchResponse } from '../../src/api/client';

let nextId = 1;

/** A search response over these hunts (no clusters); override any field. */
export function huntPage(hunts: readonly HuntDto[], overrides: Partial<HuntSearchResponse> = {}): HuntSearchResponse {
  const total = overrides.total ?? hunts.length;
  return {
    total,
    hunt_total: total,
    limit: 100,
    offset: 0,
    clusters: null,
    hidden_specialty: 0,
    hunts,
    ...overrides,
  };
}

/** The animal groups as the API serves them, cut to these animals. */
export function animalGroupsOf(animals: readonly string[]): FilterOptions['animalGroups'] {
  const groups: [string, string, string[]][] = [
    ['big-game', 'Big game', ['Deer', 'Bear', 'Turkey']],
    [
      'small-game',
      'Small game',
      ['Small Game', 'Quail', 'Rabbit', 'Squirrel', 'Grouse', 'Fox', 'Bobcat', 'Raccoon', 'Opossum'],
    ],
    [
      'trapping',
      'Trapping',
      ['Furbearers', 'Mink', 'Muskrat', 'Otter', 'Beaver', 'Skunk', 'Weasel', 'Fox', 'Bobcat', 'Raccoon', 'Opossum'],
    ],
    ['migratory-birds', 'Migratory birds', ['Dove', 'Waterfowl', 'Duck', 'Teal', 'Canada Goose', 'Woodcock']],
  ];
  return groups.map(([key, label, names]) => ({ key, label, animals: names.filter((a) => animals.includes(a)) }));
}

/** A 2026 deer archery hunt at Allatoona WMA (land 1), Sep 12 – Oct 16; override any field. */
export function huntDto(overrides: Partial<HuntDto> = {}): HuntDto {
  return {
    id: nextId++,
    season_start_year: 2026,
    import_id: 1,
    public_land_id: 1,
    location_type: 'WMA',
    location_name: 'Allatoona WMA',
    counties: ['Bartow'],
    animal: 'Deer',
    weapon_type: 'Archery',
    start_date: '2026-09-12',
    end_date: '2026-10-16',
    specifications: [],
    specifications_text: '',
    bag_limit_notes: '',
    source_page: 34,
    source_text: '» Sept. 12-Oct. 16',
    distance_miles: null,
    last_season: null,
    last_hunters: null,
    last_harvest: null,
    last_success: null,
    avg_success: null,
    avg_seasons: null,
    avg_first_season: null,
    rut: null,
    notices: [],
    nearby_harvest: null,
    acorns: null,
    hog_rule: null,
    has_excerpt: false,
    corps: null,
    land_change: null,
    land_map: null,
    antlers: null,
    buck_history: null,
    ...overrides,
  };
}
