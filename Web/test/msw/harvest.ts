import { http, HttpResponse } from 'msw';
import type { HarvestStatDto, HarvestStatsResponse } from '../../src/api/client';

let nextId = 1;

/** A deer statistic at Allatoona WMA (land 1) in 2025, archery, 50 hunters and 10 deer; override any field. */
export function harvestStat(overrides: Partial<HarvestStatDto> = {}): HarvestStatDto {
  return {
    id: nextId++,
    seasonStartYear: 2025,
    publicLandId: 1,
    publicLandName: 'Allatoona WMA',
    locationType: 'WMA',
    locationName: null,
    animal: 'Deer',
    weaponType: 'Archery',
    startDate: '2025-09-13',
    endDate: '2025-10-17',
    hunterNumber: 50,
    harvestedMale: 4,
    harvestedFemale: 6,
    harvestedTotal: 10,
    sourceHunt: 'Deer Archery Either Sex',
    tags: [],
    huntIds: [],
    ...overrides,
  };
}

/**
 * GET /api/harvest-stats over fixed rows: `season` picks one season (absent = the latest);
 * `seasons` lists every season present. Records the seasons asked for in `asked`.
 */
export function harvestStatsHandler(rows: readonly HarvestStatDto[], asked: (number | null)[] = []) {
  const seasons = [...new Set(rows.map((r) => r.seasonStartYear))].sort((a, b) => a - b);
  return http.get('*/api/harvest-stats', ({ request }) => {
    const param = new URL(request.url).searchParams.get('season');
    asked.push(param === null ? null : Number(param));
    const season = param === null ? (seasons.at(-1) ?? null) : Number(param);
    const body: HarvestStatsResponse = {
      season,
      seasons,
      stats: rows.filter((r) => r.seasonStartYear === season),
    };
    return HttpResponse.json(body);
  });
}
