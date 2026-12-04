import type { AdminHuntDetailDto, HuntValuesDto } from '@ga-hunts/api/rpc';
import { datesLabel } from './format';

/** One row of the "this hunt / the import" comparison. */
export interface FieldComparison {
  readonly label: string;
  readonly current: string;
  readonly incoming: string;
  readonly changed: boolean;
}

const NONE = '—';

/**
 * The hunt's values beside the booklet version waiting on it, changed fields first (each group
 * keeps the form's order). `landName` turns a public land id into its name.
 */
export function compareWithPending(
  hunt: AdminHuntDetailDto,
  incoming: HuntValuesDto,
  landName: (id: number | null) => string,
): FieldComparison[] {
  const text = (value: string): string => (value.trim() === '' ? NONE : value);
  const rows: [string, string, string][] = [
    ['Location type', hunt.location_type, incoming.location_type],
    ['Location name', hunt.location_name, incoming.location_name],
    ['Public land', landName(hunt.public_land_id), landName(incoming.public_land_id)],
    ['Counties', text(hunt.counties.join(', ')), text(incoming.counties.join(', '))],
    ['Animal', hunt.animal, incoming.animal],
    ['Weapon', hunt.weapon_type, incoming.weapon_type],
    ['Dates', datesLabel(hunt.start_date, hunt.end_date), datesLabel(incoming.start_date, incoming.end_date)],
    ['Specifications', text(hunt.specifications_text), text(incoming.specifications.join('; '))],
    ['Bag limit notes', text(hunt.bag_limit_notes), text(incoming.bag_limit_notes)],
    ['Booklet page', String(hunt.source_page), String(incoming.source_page)],
    ['Booklet text', text(hunt.source_text), text(incoming.source_text)],
  ];
  const all = rows.map(([label, current, next]) => ({ label, current, incoming: next, changed: current !== next }));
  return [...all.filter((r) => r.changed), ...all.filter((r) => !r.changed)];
}
