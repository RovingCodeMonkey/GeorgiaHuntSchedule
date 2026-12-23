import dayjs from 'dayjs';

/** 2026 → "2026–2027". */
export function seasonLabel(seasonStartYear: number): string {
  return `${seasonStartYear}–${seasonStartYear + 1}`;
}

/** 2026 → "2026–27" (compact, for the year picker on small screens). */
export function seasonLabelShort(seasonStartYear: number): string {
  return `${seasonStartYear}–${String(seasonStartYear + 1).slice(-2)}`;
}

/** "Sep 12 – Oct 16, 2026", "Sep 5, 2026", "Dec 19, 2026 – Jan 31, 2027", or null when undated. */
export function dateRangeLabel(start: string | null, end: string | null): string | null {
  if (!start || !end) return null;
  const s = dayjs(start);
  const e = dayjs(end);
  if (start === end) return s.format('MMM D, YYYY');
  if (s.year() === e.year()) return `${s.format('MMM D')} – ${e.format('MMM D, YYYY')}`;
  return `${s.format('MMM D, YYYY')} – ${e.format('MMM D, YYYY')}`;
}

/** "Sep 12, 2026", or null when undated. */
export function dateLabel(iso: string | null): string | null {
  return iso ? dayjs(iso).format('MMM D, YYYY') : null;
}

/** "Oct 3–6", "Sep 28 – Oct 3", "Oct 3": days inside one hunt, where the year goes without saying. */
export function daysLabel(from: string, to: string): string {
  const s = dayjs(from);
  const e = dayjs(to);
  if (from === to) return s.format('MMM D');
  if (s.month() === e.month() && s.year() === e.year()) return `${s.format('MMM D')}–${e.format('D')}`;
  return `${s.format('MMM D')} – ${e.format('MMM D')}`;
}

/** "Fri Dec 4": a day near today, where the year goes without saying. */
export function weekdayLabel(iso: string): string {
  return dayjs(iso).format('ddd MMM D');
}

/** True when the booklet listed no specific weapon ("Not Specified"). */
export function isUnspecifiedWeapon(weapon: string): boolean {
  return weapon.trim().toLowerCase() === 'not specified';
}

/** Weapon label for table cells: `'—'` when `"Not Specified"`. */
export function weaponLabel(weapon: string): string {
  return isUnspecifiedWeapon(weapon) ? '—' : weapon;
}

/** "Deer · Archery", omitting the weapon when it is `"Not Specified"`. */
export function huntTitle(hunt: { readonly animal: string; readonly weapon_type: string }): string {
  return isUnspecifiedWeapon(hunt.weapon_type) ? hunt.animal : `${hunt.animal} · ${hunt.weapon_type}`;
}

/** "Jasper County" / "Jasper and Jones counties" / "Jasper, Jones and Putnam counties"; null for none. */
export function countiesLabel(counties: readonly string[]): string | null {
  const last = counties.at(-1);
  if (last === undefined) return null;
  if (counties.length === 1) return `${last} County`;
  return `${counties.slice(0, -1).join(', ')} and ${last} counties`;
}

/** "Under 1 mi", then whole miles: distances start at a rounded point (`roundPoint`), so tenths would claim too much. */
export function milesLabel(miles: number | null): string | null {
  if (miles === null) return null;
  return miles < 1 ? 'Under 1 mi' : `${Math.round(miles)} mi`;
}

export function countLabel(n: number, singular: string, plural = `${singular}s`): string {
  return `${n.toLocaleString()} ${n === 1 ? singular : plural}`;
}
