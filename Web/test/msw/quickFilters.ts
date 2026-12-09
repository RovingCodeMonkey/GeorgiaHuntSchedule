import { http, HttpResponse } from 'msw';
import type { QuickFilterEntryDto, QuickFiltersResponse } from '../../src/api/client';

/** Georgia's header quick filters, as `FilterOptions.quickFilters` gives them. */
export const QUICK_FILTERS: QuickFilterEntryDto[] = [
  { key: 'deer', label: 'Deer', animal: 'Deer', group: null, icon: 'deer' },
  { key: 'bear', label: 'Bear', animal: 'Bear', group: null, icon: 'bear' },
  { key: 'feral-hog', label: 'Feral hog', animal: 'Feral Hog', group: null, icon: 'hog' },
  { key: 'turkey', label: 'Turkey', animal: 'Turkey', group: null, icon: 'turkey' },
  { key: 'migratory-birds', label: 'Migratory birds', animal: null, group: 'migratory-birds', icon: 'duck' },
  { key: 'small-game', label: 'Small game', animal: null, group: 'small-game', icon: 'squirrel' },
];

/**
 * POST /api/hunts/quick-filters/search: every entry with its count (absent = 0), or a 500 with `null`.
 * Bodies received are pushed to `bodies` when given.
 */
export function quickFiltersHandler(
  counts: Readonly<Record<string, number>> | null = { deer: 12, bear: 3, 'migratory-birds': 5, 'small-game': 8 },
  bodies?: unknown[],
) {
  return http.post('*/api/hunts/quick-filters/search', async ({ request }) => {
    bodies?.push(await request.json());
    if (counts === null) {
      return HttpResponse.json({ error: { code: 'INTERNAL', message: 'Boom', requestId: 'r1' } }, { status: 500 });
    }
    const body: QuickFiltersResponse = {
      quick_filters: QUICK_FILTERS.map((e) => ({ ...e, hunt_count: counts[e.key] ?? 0 })),
    };
    return HttpResponse.json(body);
  });
}
