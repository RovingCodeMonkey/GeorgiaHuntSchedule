import { z } from 'zod';

/** The pages whose last search is remembered. The table is keyed by page, so another needs no migration. */
export const SAVED_SEARCH_PAGES = ['search'] as const;
export type SavedSearchPage = (typeof SAVED_SEARCH_PAGES)[number];

/** The serialised search may be no longer than this (bytes of JSON). */
export const MAX_SAVED_SEARCH_BYTES = 4096;

const names = z.array(z.string().min(1).max(200)).max(200).optional();
const ids = z.array(z.number().int().positive()).max(200).optional();
const word = z.string().min(1).max(40).optional();
const isoDate = z.iso.date().optional();

/**
 * The search page's savable URL params, each loose but bounded: the API stores them without knowing
 * the filter vocabulary (the Web re-validates them as it would an old link). Strict: `near` (a shared
 * location), `season`, `page` and `on` are never saved, so sending one is a 400 that tests catch,
 * not a location quietly stored.
 */
export const SavedSearchSchema = z
  .object({
    scope: word,
    location_type: names,
    location_name: names,
    public_land: ids,
    county: names,
    animal: names,
    animal_group: names,
    weapon: names,
    specification: names,
    specialty: names,
    specialty_only: z.boolean().optional(),
    land_change: names,
    rut: names,
    when: word,
    start_date: isoDate,
    end_date: isoDate,
    include_undated: z.boolean().optional(),
    radius_miles: z.number().positive().max(500).optional(),
    sort: z.array(z.string().min(1).max(40)).max(5).optional(),
    page_size: z.number().int().positive().max(1000).optional(),
    view: word,
    events: word,
    cal: word,
    period: word,
    mine: word,
  })
  .strict()
  .refine((s) => new TextEncoder().encode(JSON.stringify(s)).length <= MAX_SAVED_SEARCH_BYTES, {
    error: `A saved search is at most ${String(MAX_SAVED_SEARCH_BYTES)} bytes`,
  });

export type SavedSearch = z.infer<typeof SavedSearchSchema>;

export const SavedSearchBodySchema = z.object({ search: SavedSearchSchema });
export const SavedSearchPageParamSchema = z.object({ page: z.enum(SAVED_SEARCH_PAGES) });

/** A stored value read back: anything no longer valid (an older shape) reads as none. */
export function readSavedSearch(stored: string): SavedSearch | null {
  try {
    const parsed = SavedSearchSchema.safeParse(JSON.parse(stored));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
