import { LOCATION_TYPES } from '@ga-hunts/api/vocabulary';
import { z } from 'zod';
import type { AdminHuntDto, HuntCreateBody } from '../../../admin/api';

/** The hunt form, mirroring the server's rules so most mistakes are caught before saving. */
export const huntFormSchema = z
  .object({
    season_start_year: z.string().nullable(),
    location_type: z.enum(LOCATION_TYPES, { error: 'Choose a location type' }),
    location_name: z.string().trim().min(1, 'Enter the location name').max(300),
    public_land_id: z.string().nullable(),
    counties: z.array(z.string()),
    animal: z.string().trim().min(1, 'Enter the animal').max(100),
    weapon_type: z.string().trim().min(1, 'Enter the weapon').max(100),
    start_date: z.string().nullable(),
    end_date: z.string().nullable(),
    specifications: z.array(z.string()),
    bag_limit_notes: z.string().max(4000),
    source_page: z.number({ error: 'Enter the booklet page' }).int().min(1, 'Pages start at 1'),
    source_text: z.string().max(10_000),
  })
  .superRefine((v, ctx) => {
    if ((v.start_date === null) !== (v.end_date === null)) {
      ctx.addIssue({ code: 'custom', path: ['end_date'], message: 'Give both dates, or neither' });
    }
    if (v.start_date !== null && v.end_date !== null && v.end_date < v.start_date) {
      ctx.addIssue({ code: 'custom', path: ['end_date'], message: 'The end date must be on or after the start' });
    }
    if (
      v.start_date === null &&
      !v.specifications.includes('Dates Not Published') &&
      !v.specifications.includes('State Season')
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['specifications'],
        message: 'Without dates, add "Dates Not Published" or "State Season"',
      });
    }
  });

export type HuntFormValues = z.input<typeof huntFormSchema>;

export function emptyHuntValues(season: number | undefined): HuntFormValues {
  return {
    season_start_year: season === undefined ? null : String(season),
    location_type: 'WMA',
    location_name: '',
    public_land_id: null,
    counties: [],
    animal: '',
    weapon_type: '',
    start_date: null,
    end_date: null,
    specifications: [],
    bag_limit_notes: '',
    source_page: 1,
    source_text: '',
  };
}

export function huntValues(h: AdminHuntDto): HuntFormValues {
  return {
    season_start_year: String(h.season_start_year),
    location_type: h.location_type,
    location_name: h.location_name,
    public_land_id: h.public_land_id === null ? null : String(h.public_land_id),
    counties: [...h.counties],
    animal: h.animal,
    weapon_type: h.weapon_type,
    start_date: h.start_date,
    end_date: h.end_date,
    specifications: h.specifications_text === '' ? [] : h.specifications_text.split('; '),
    bag_limit_notes: h.bag_limit_notes,
    source_page: h.source_page,
    source_text: h.source_text,
  };
}

/** Validated form values → the API body (without season or version). */
export function huntBody(v: z.output<typeof huntFormSchema>): Omit<HuntCreateBody, 'season_start_year'> {
  return {
    location_type: v.location_type,
    location_name: v.location_name,
    public_land_id: v.public_land_id === null ? null : Number(v.public_land_id),
    counties: v.counties,
    animal: v.animal,
    weapon_type: v.weapon_type,
    start_date: v.start_date,
    end_date: v.end_date,
    specifications: v.specifications,
    bag_limit_notes: v.bag_limit_notes,
    source_page: v.source_page,
    source_text: v.source_text,
  };
}
