import type { AreaCardDto, AreaSearchResponse, FilterOptions, HuntDto, HuntSearchResponse } from '../../src/api/client';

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

/** The search's address for hunts and for areas (`showsAreas`). */
export const ANY_SEARCH = /\/api\/hunts\/(?:areas\/)?search$/;

/** A page of hunts as the address asked answers it: the hunts, or their areas for `/areas/search`. */
export function searchAnswer(request: Request, page: HuntSearchResponse): HuntSearchResponse | AreaSearchResponse {
  return new URL(request.url).pathname.endsWith('/areas/search') ? areaPage(page) : page;
}

function groupBy<K>(hunts: readonly HuntDto[], keyOf: (hunt: HuntDto) => K): [K, HuntDto[]][] {
  const groups = new Map<K, HuntDto[]>();
  for (const hunt of hunts) groups.set(keyOf(hunt), [...(groups.get(keyOf(hunt)) ?? []), hunt]);
  return [...groups];
}

/** The areas of a page of hunts, each with a line per animal. */
export function areaPage({ hunts, hidden_specialty }: HuntSearchResponse): AreaSearchResponse {
  const areas = groupBy(hunts, (h) => h.public_land_id ?? h.location_name).map(([, own]) => areaCard(own));
  return { total: areas.length, hunt_total: hunts.length, limit: 25, offset: 0, hidden_specialty, areas };
}

/** An area's card over its hunts (Allatoona WMA's deer hunt unless given); override any field. */
export function areaCard(hunts: readonly HuntDto[] = [huntDto()], overrides: Partial<AreaCardDto> = {}): AreaCardDto {
  const first = hunts[0] ?? huntDto();
  return {
    public_land_id: first.public_land_id,
    name: first.location_name,
    location_type: first.location_type,
    season_start_year: first.season_start_year,
    distance_miles: first.distance_miles,
    hunt_count: hunts.length,
    lines: groupBy(hunts, (h) => h.animal).map(([animal, own]) => {
      const opens = own.flatMap((h) => h.start_date ?? []).sort();
      const closes = own.flatMap((h) => h.end_date ?? []).sort();
      const [first_open, last_open, first_close, last_close] = [opens[0], opens.at(-1), closes[0], closes.at(-1)];
      return {
        key: animal,
        label: animal,
        icon: animal === 'Bear' ? 'bear' : 'deer',
        named: 'weapons',
        names: [...new Set(own.map((h) => h.weapon_type))],
        days:
          first_open && last_open && first_close && last_close
            ? { first_open, last_open, first_close, last_close }
            : null,
      };
    }),
    land_change: first.land_change,
    notices: first.notices,
    land_map: first.land_map,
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
