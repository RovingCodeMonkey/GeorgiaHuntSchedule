import { LOCATION_TYPES } from '@ga-hunts/api/vocabulary';
import { z } from 'zod';
import type { PublicLandBody, PublicLandDetail } from '../../../admin/api';

const coordinate = (min: number, max: number): z.ZodUnion<[z.ZodNumber, z.ZodLiteral<''>]> =>
  z.union([
    z
      .number()
      .min(min, `At least ${String(min)}`)
      .max(max, `At most ${String(max)}`),
    z.literal(''),
  ]);

export const landFormSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter the name').max(200),
    location_type: z.enum(LOCATION_TYPES).nullable(),
    zones: z.array(z.string()),
    counties: z.array(z.string()),
    lat: coordinate(-90, 90),
    lon: coordinate(-180, 180),
  })
  .superRefine((v, ctx) => {
    if ((v.lat === '') !== (v.lon === '')) {
      ctx.addIssue({ code: 'custom', path: ['lon'], message: 'Give both latitude and longitude, or neither' });
    }
  });

export type LandFormValues = z.input<typeof landFormSchema>;

export const EMPTY_LAND: LandFormValues = { name: '', location_type: 'WMA', zones: [], counties: [], lat: '', lon: '' };

export function landValues(land: PublicLandDetail): LandFormValues {
  return {
    name: land.name,
    location_type: land.locationType,
    zones: [...land.zones],
    counties: [...land.counties],
    lat: land.position?.lat ?? '',
    lon: land.position?.lon ?? '',
  };
}

export function landBody(v: z.output<typeof landFormSchema>): PublicLandBody {
  return {
    name: v.name,
    location_type: v.location_type,
    zones: v.zones,
    counties: v.counties,
    position: v.lat === '' || v.lon === '' ? null : { lat: v.lat, lon: v.lon },
  };
}

/** A geometry source name the API accepts, from an uploaded file's name. */
export function sourceFromFileName(name: string): string {
  const clean = name
    .replace(/[^\w .()-]/g, '-')
    .trim()
    .slice(0, 100);
  return clean === '' ? 'upload' : clean;
}
