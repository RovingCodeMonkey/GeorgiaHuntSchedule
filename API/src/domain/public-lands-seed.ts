/**
 * The committed list of public lands, `seed/public-lands.json` (written by `npm run import-lands`):
 * the owner's locations file (`data/ga-locations-2026.csv`) plus a land for every booklet place a
 * published map outlines that the file lacks. Start-up adds the lands a database has never had
 * (`PublicLandStore.addSeedLands`) and corrects the counties of those staff never changed; it never renames or
 * deletes one, so staff edits win.
 */
import { z } from 'zod';
import { LOCATION_TYPES } from './vocabulary.js';

export const PUBLIC_LANDS_FORMAT = 'ga-hunts/public-lands/v1';

/** `seed_files.key` of `seed/public-lands.json`. */
export const PUBLIC_LANDS_SEED_KEY = 'public-lands';

/**
 * Where a land came from: the owner's locations file, a published map (Georgia DNR, the Fish and
 * Wildlife Service's refuges, the Defense Department's installations, USGS PAD-US), the Corps of
 * Engineers' project list, or staff in the admin area.
 */
export const LAND_ORIGINS = ['owner', 'dnr', 'fws', 'dod', 'pad-us', 'corps', 'staff'] as const;
export type LandOrigin = (typeof LAND_ORIGINS)[number];

export const SeedLandSchema = z.object({
  name: z.string().min(1),
  type: z.enum(LOCATION_TYPES).nullable(),
  origin: z.enum(LAND_ORIGINS),
  counties: z.array(z.string().min(1)),
  zones: z.array(z.string().min(1)),
  /** An access point (the owner's file); lands from a map are pinned inside their outline instead. */
  point: z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) }).nullable(),
});
export type SeedLand = z.infer<typeof SeedLandSchema>;

export const PublicLandsSeedSchema = z
  .object({
    format: z.literal(PUBLIC_LANDS_FORMAT),
    lands: z.array(SeedLandSchema).min(1),
  })
  .superRefine((seed, ctx) => {
    const seen = new Set<string>();
    seed.lands.forEach((land, i) => {
      const key = land.name.trim().toUpperCase();
      if (seen.has(key)) ctx.addIssue({ code: 'custom', path: ['lands', i], message: `${land.name} is listed twice` });
      seen.add(key);
    });
  });
export type PublicLandsSeed = z.infer<typeof PublicLandsSeedSchema>;
