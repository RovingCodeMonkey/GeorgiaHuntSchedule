import type { HuntInput, Stores } from '../../src/domain/stores.js';

/** Long names with commas exist in the booklets; queries must not split on them. */
export const COMMA_NAME = 'Altamaha WMA— Buffalo Swamp, Lewis Island, and McGowan Lake Tracts';

const base: HuntInput = {
  location_type: 'WMA',
  location_name: 'Near WMA',
  counties: [],
  animal: 'Deer',
  weapon_type: 'Archery',
  start_date: null,
  end_date: null,
  specifications: [],
  bag_limit_notes: '',
  source_page: 1,
  source_text: '',
  publicLandKey: 'NEAR WMA',
};

/** Hunt rows keyed by a short label so tests can assert on names instead of ids. */
const SEASON_2026: Record<string, Partial<HuntInput>> = {
  nearDeerArchery: {
    start_date: '2026-09-12',
    end_date: '2026-10-16',
    specifications: ['Quota', 'Youth', 'Quota: 30'],
    counties: ['Bibb'],
  },
  nearDeerFirearms: {
    weapon_type: 'Firearms',
    start_date: '2026-10-17',
    end_date: '2026-10-31',
    specifications: ['Quota'],
  },
  nearSubTurkey: {
    location_name: 'Near WMA (Sub Area)',
    animal: 'Turkey',
    weapon_type: 'Not Specified',
    start_date: '2027-04-01',
    end_date: '2027-05-15',
  },
  farBearArchery: {
    location_name: 'Far WMA',
    publicLandKey: 'FAR WMA',
    animal: 'Bear',
    start_date: '2026-09-01',
    end_date: '2026-09-30',
    specifications: ['Youth'],
  },
  farDeerFirearms: {
    location_name: 'Far WMA',
    publicLandKey: 'FAR WMA',
    weapon_type: 'Firearms',
    start_date: '2026-11-01',
    end_date: '2026-11-30',
    specifications: ['Quota', 'Youth', 'Bonus'],
  },
  otherDoveUndated: {
    location_name: 'Other WMA',
    publicLandKey: 'OTHER WMA',
    animal: 'Dove',
    weapon_type: 'Not Specified',
    specifications: ['Dates Not Published'],
  },
  statewideSquirrel: {
    location_type: 'Statewide',
    location_name: 'Statewide',
    publicLandKey: null,
    animal: 'Squirrel',
    weapon_type: 'Small Game Weapons',
    start_date: '2026-08-15',
    end_date: '2027-02-28',
  },
  commaNameDeer: {
    location_name: COMMA_NAME,
    publicLandKey: null,
    start_date: '2026-09-12',
    end_date: '2026-10-16',
  },
};

const SEASON_2025: Record<string, Partial<HuntInput>> = {
  nearDeerArchery2025: { start_date: '2025-09-13', end_date: '2025-10-17' },
};

/**
 * Seeds three public lands — Near (33.0, -84.0), Far (33.5, -84.0, about 34.5 miles north of
 * Near) and Other (no position) — and the hunts above. Returns label → hunt id.
 */
export async function seedHunts(stores: Stores): Promise<Map<string, number>> {
  await stores.publicLands.upsertLands([
    { name: 'Near WMA', locationType: 'WMA', zones: [], counties: [], position: { lat: 33.0, lon: -84.0 } },
    { name: 'Far WMA', locationType: 'WMA', zones: [], counties: [], position: { lat: 33.5, lon: -84.0 } },
    { name: 'Other WMA', locationType: 'WMA', zones: [], counties: [], position: null },
  ]);
  const ids = new Map<string, number>();
  for (const [season, rows] of [
    [2026, SEASON_2026],
    [2025, SEASON_2025],
  ] as const) {
    const labels = Object.keys(rows);
    await stores.hunts.importSeason({
      seasonStartYear: season,
      sourceFile: `${String(season)}.pdf`,
      fileSha256: String(season),
      llmCalls: 0,
      warnings: [],
      records: labels.map((label) => ({ ...base, ...rows[label], source_text: label })),
    });
  }
  // source_text carries the label: map labels to the ids they were given.
  const { hunts } = await stores.hunts.searchHunts({}, { limit: 1000 });
  for (const h of hunts) ids.set(h.source_text, h.id);
  return ids;
}
