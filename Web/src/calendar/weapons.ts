import type { CSSProperties } from 'react';

/**
 * Weapon colours on the season calendar (DESIGN.md rule 2: they carry meaning, so they never follow the
 * accent). The API's `FilterOptions.weaponOrder` names the booklet's main weapons (Archery, Primitive
 * Weapons, Firearms in Georgia); each position has its own colour and every other weapon shares one.
 * Colour is never the only signal: every bar names its weapon.
 */

/** A bar's fill and the text drawn on it, per colour scheme (text contrast at least 4.5:1). */
export interface WeaponColor {
  readonly fill: string;
  readonly text: string;
  readonly darkFill: string;
  readonly darkText: string;
}

/** By position in the weapon order: teal (Archery), saddle brown (Primitive Weapons), hunter orange (Firearms). */
export const WEAPON_COLORS: readonly WeaponColor[] = [
  { fill: '#0c8599', text: '#000000', darkFill: '#15aabf', darkText: '#000000' },
  { fill: '#8d5524', text: '#ffffff', darkFill: '#b07a46', darkText: '#000000' },
  { fill: '#e8590c', text: '#000000', darkFill: '#ff7a3d', darkText: '#000000' },
];

/** Every weapon outside the order (Small Game Weapons, Falconry, Not Specified…): warm grey. */
export const OTHER_WEAPON_COLOR: WeaponColor = {
  fill: '#868e96',
  text: '#000000',
  darkFill: '#a1a7ae',
  darkText: '#000000',
};

/** What the legend adds after a booklet weapon name, where the name alone doesn't say it. */
const WEAPON_NOTES: Readonly<Record<string, string>> = { 'Primitive Weapons': 'muzzleloader' };

/** A weapon's fill and text colours as CSS variables (`--bar-fill`, `--bar-text`), following the scheme. */
export function weaponStyle(color: WeaponColor): CSSProperties {
  return {
    '--bar-fill': `light-dark(${color.fill}, ${color.darkFill})`,
    '--bar-text': `light-dark(${color.text}, ${color.darkText})`,
  } as CSSProperties;
}

export function weaponColor(weapon: string, order: readonly string[]): WeaponColor {
  const i = order.indexOf(weapon);
  return (i === -1 ? undefined : WEAPON_COLORS[i]) ?? OTHER_WEAPON_COLOR;
}

/** One legend entry: a weapon of the order, or every other weapon together (`weapon` null). */
export interface LegendWeapon {
  readonly weapon: string | null;
  readonly label: string;
  readonly color: WeaponColor;
}

/** The weapons on screen, in the order's order, then "Other weapons" when any other is shown. */
export function legendWeapons(
  spans: readonly { readonly weapon_type: string }[],
  order: readonly string[],
): LegendWeapon[] {
  const shown = new Set(spans.map((s) => s.weapon_type));
  const entries: LegendWeapon[] = order
    .filter((w) => shown.has(w))
    .map((w) => {
      const note = WEAPON_NOTES[w];
      return { weapon: w, label: note ? `${w} (${note})` : w, color: weaponColor(w, order) };
    });
  if ([...shown].some((w) => !order.includes(w))) {
    entries.push({ weapon: null, label: 'Other weapons', color: OTHER_WEAPON_COLOR });
  }
  return entries;
}
