import type { BookletProfile } from '../config/profile.js';
import { seasonOverview, type SeasonOverview } from '../domain/season-overview.js';
import type { HuntFilter, Stores } from '../domain/stores.js';

/** The latest hunt year at a glance (`domain/season-overview.ts`); null before any booklet is imported. */
export async function latestSeasonOverview(
  stores: Stores,
  profile: Pick<BookletProfile, 'quickFilters' | 'animalGroups'>,
): Promise<SeasonOverview | null> {
  const dates = await stores.hunts.latestSeasonDates();
  if (!dates) return null;
  const year: HuntFilter = { scope: 'public', seasonStartYears: [dates.season] };
  const [all, regular] = await Promise.all([
    // Hogs that may be taken during another season aren't what opens it: the hog rule's hunts stay out, as in the lists.
    stores.hunts.datedHunts({ ...year, hideHogRule: true }),
    stores.hunts.datedHunts({ ...year, specialty: { except: [] } }),
  ]);
  return seasonOverview(dates, all, regular, profile.quickFilters, profile.animalGroups);
}
