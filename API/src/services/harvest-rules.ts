/**
 * Rules shared by everything that matches harvest statistics to hunts: same-season links
 * (`harvest-stats.ts`) and earlier-season history (`harvest-history.ts`). Pure.
 */
import type { SpecificationTag } from '../domain/hunt.js';

/** Tags that tell apart hunts on the same dates (a youth hunt and a general one). */
export const TIE_BREAK_TAGS: readonly SpecificationTag[] = [
  'Youth',
  'Specialty',
  'Mobility-Impaired',
  'Hunt & Learn',
  'Bonus',
];

/** Booklets only put "Bonus" on deer rows. */
export const DEER_ONLY_TIE_BREAKS: ReadonlySet<SpecificationTag> = new Set(['Bonus']);

/**
 * Weapon types a statistic may describe when the place has no hunt with its own weapon type:
 * the summaries say "Firearms" where the booklet says "Shotgun Only", and some booklet hunts
 * name no weapon at all.
 */
export const WEAPON_FALLBACKS: Readonly<Record<string, readonly string[]>> = {
  Firearms: ['Shotgun Only', 'Shotgun (Buckshot Only)', 'Not Specified'],
  'Shotgun (Buckshot Only)': ['Shotgun Only', 'Firearms', 'Not Specified'],
  Archery: ['Not Specified'],
  'Primitive Weapons': ['Not Specified'],
};

/** True when a statistic with `statWeapon` may describe a hunt with `huntWeapon` (as a fallback). */
export function isFallbackWeapon(statWeapon: string, huntWeapon: string): boolean {
  return (WEAPON_FALLBACKS[statWeapon] ?? []).includes(huntWeapon);
}

/** How many tie-break tags a statistic's label and a hunt agree on (present in both or absent in both). */
export function tagAgreement(animal: string, statTags: readonly string[], huntTags: readonly string[]): number {
  return TIE_BREAK_TAGS.filter((t) => animal === 'Deer' || !DEER_ONLY_TIE_BREAKS.has(t)).filter(
    (t) => statTags.includes(t) === huntTags.includes(t),
  ).length;
}

/** Tags that say who may hunt: results of such a hunt say little about one open to everyone. */
export const PARTICIPANT_TAGS: readonly SpecificationTag[] = ['Youth', 'Mobility-Impaired', 'Hunt & Learn'];

/** True when a statistic's label and a hunt agree on every participant tag. */
export function sameParticipants(statTags: readonly string[], huntTags: readonly string[]): boolean {
  return PARTICIPANT_TAGS.every((t) => statTags.includes(t) === huntTags.includes(t));
}

const DAY_MS = 86_400_000;

/** Days since the epoch of an ISO date. */
export function dayNumber(iso: string): number {
  return Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);
}
