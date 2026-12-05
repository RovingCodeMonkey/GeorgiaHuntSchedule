import type { HuntDto } from '../../src/api/client';

let nextId = 1;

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
    ...overrides,
  };
}
