/** The admin land page's Amenities panel: form values and wording (pure). */
import { z } from 'zod';
import type { DnrInfo, StaffAmenities, StoredStaffAmenities } from '@ga-hunts/api/rpc';

const link = z
  .string()
  .trim()
  .refine((v) => v === '' || /^https?:\/\/\S+$/i.test(v), 'Enter a web link (https://…), or leave it blank');

export const amenitiesFormSchema = z.object({
  camping: z.boolean(),
  ada: z.boolean(),
  boat_ramp: z.boolean(),
  dnr_url: link,
  lodging_url: link,
});
export type AmenitiesFormValues = z.input<typeof amenitiesFormSchema>;

/** The form starts from staff's values, else DNR's, else nothing. */
export function amenitiesValues(staff: StaffAmenities | null, dnr: DnrInfo | null): AmenitiesFormValues {
  const from = staff ?? dnr;
  return {
    camping: from?.camping ?? false,
    ada: from?.ada ?? false,
    boat_ramp: from?.boat_ramp ?? false,
    dnr_url: from?.dnr_url ?? '',
    lodging_url: from?.lodging_url ?? '',
  };
}

/** What the API takes: blank links are none. */
export function amenitiesBody(values: AmenitiesFormValues): StaffAmenities {
  const url = (v: string): string | null => (v.trim() === '' ? null : v.trim());
  return {
    camping: values.camping,
    ada: values.ada,
    boat_ramp: values.boat_ramp,
    dnr_url: url(values.dnr_url),
    lodging_url: url(values.lodging_url),
  };
}

/** "Camping, ADA access" or "None" for a set of flags. */
export function amenitiesLabel(info: Pick<DnrInfo, 'camping' | 'ada' | 'boat_ramp'>): string {
  const on = [info.camping && 'Camping', info.ada && 'ADA access', info.boat_ramp && 'Boat ramp'].filter(
    (v): v is string => typeof v === 'string',
  );
  return on.length === 0 ? 'None' : on.join(', ');
}

/** "Set by staff@example.org on Dec 5, 2026" (the date in Georgia's time zone). */
export function setByLabel(staff: Pick<StoredStaffAmenities, 'updated_at' | 'updated_by'>): string {
  const day = new Date(staff.updated_at).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'America/New_York',
  });
  return staff.updated_by ? `Set by ${staff.updated_by} on ${day}` : `Set by staff on ${day}`;
}
