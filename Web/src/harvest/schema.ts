import { z } from 'zod';
import { oneOrMany } from '../search/oneOrMany';
import { PAGE_SIZES } from '../search/schema';

/**
 * The harvest results page's state lives in the URL, like the search's: every field is optional
 * and an invalid value falls back to "not set", so edited or outdated links still load.
 */
const list = oneOrMany(z.string().min(1)).optional().catch(undefined);
const year = z.number().int().min(1900).max(2200).optional().catch(undefined);

export const HARVEST_ANIMALS = ['Deer', 'Bear'] as const;
export type HarvestAnimal = (typeof HARVEST_ANIMALS)[number];

/** Sort keys; a leading "-" sorts descending. */
export const HARVEST_SORTS = ['success', 'hunters', 'total', 'area', 'dates'] as const;
export type HarvestSortKey = (typeof HARVEST_SORTS)[number];
export const HARVEST_SORT_LABELS: Readonly<Record<HarvestSortKey, string>> = {
  success: 'Best success rate',
  hunters: 'Most hunters',
  total: 'Most harvested',
  area: 'Area A–Z',
  dates: 'Dates',
};
/** Numbers sort highest first on the first click; names and dates A–Z / earliest first. */
export const HARVEST_DESCENDING_FIRST: ReadonlySet<HarvestSortKey> = new Set(['success', 'hunters', 'total']);
export const DEFAULT_HARVEST_SORT = '-success';

export const harvestSchema = z.object({
  /** Harvest season (first year); absent = the latest with results. */
  season: year,
  /** Absent = Deer. */
  animal: z.enum(HARVEST_ANIMALS).optional().catch(undefined),
  weapon: list,
  /** Public land ids. */
  public_land: oneOrMany(z.number().int().positive()).optional().catch(undefined),
  /** Places without a public land (some parks and tracts), by name. */
  location_name: list,
  /** Label tags (Youth, Bonus…); a row must have all of them. */
  hunt_type: list,
  sort: z
    .string()
    .regex(new RegExp(`^-?(${HARVEST_SORTS.join('|')})$`))
    .optional()
    .catch(undefined),
  /** Another season to compare totals with. */
  compare: year,
  page: z.number().int().min(1).optional().catch(undefined),
  page_size: z
    .number()
    .refine((n) => (PAGE_SIZES as readonly number[]).includes(n))
    .optional()
    .catch(undefined),
});

export type HarvestState = z.infer<typeof harvestSchema>;

export interface HarvestSort {
  readonly key: HarvestSortKey;
  readonly descending: boolean;
}

export function parseHarvestSort(token: string | undefined): HarvestSort {
  const value = token ?? DEFAULT_HARVEST_SORT;
  const name = value.startsWith('-') ? value.slice(1) : value;
  const key = HARVEST_SORTS.find((k) => k === name);
  // An unknown token (the URL schema already drops them) falls back to the default sort.
  return key === undefined ? parseHarvestSort(DEFAULT_HARVEST_SORT) : { key, descending: value.startsWith('-') };
}

export function formatHarvestSort(sort: HarvestSort): string | undefined {
  const token = `${sort.descending ? '-' : ''}${sort.key}`;
  return token === DEFAULT_HARVEST_SORT ? undefined : token;
}

export function animalOf(state: Pick<HarvestState, 'animal'>): HarvestAnimal {
  return state.animal ?? 'Deer';
}
