import { z } from 'zod';
import { HARVEST_ANIMALS } from '../harvest/schema';

/** The area page's sections (tabs). */
export const AREA_TABS = ['seasons', 'harvest', 'notes'] as const;
export type AreaTab = (typeof AREA_TABS)[number];
export const AREA_TAB_LABELS: Readonly<Record<AreaTab, string>> = {
  seasons: 'Seasons',
  harvest: 'Harvest',
  notes: 'Notes',
};

/** The Harvest tab's animals: check-in animals, plus Turkey (Game Check only). */
export const AREA_ANIMALS = [...HARVEST_ANIMALS, 'Turkey'] as const;
export type AreaAnimal = (typeof AREA_ANIMALS)[number];

/** `/area/$publicLandId` URL state; invalid values fall back to unset, so old links still load. */
export const areaSearchSchema = z.object({
  /** Hunt year; absent = the latest. */
  season: z.number().int().min(1900).max(2200).optional().catch(undefined),
  /** Absent = Seasons. */
  tab: z.enum(AREA_TABS).optional().catch(undefined),
  /** Harvest tab animal; absent = the first the area has figures for (Deer, Bear, Turkey). */
  animal: z.enum(AREA_ANIMALS).optional().catch(undefined),
});

export type AreaSearch = z.infer<typeof areaSearchSchema>;

/** The path parameter: a positive land id, else null (the page shows "not found"). */
export function parseLandId(param: string): number | null {
  const id = Number(param);
  return Number.isInteger(id) && id > 0 ? id : null;
}
