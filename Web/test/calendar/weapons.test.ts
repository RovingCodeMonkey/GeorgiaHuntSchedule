import { describe, expect, it } from 'vitest';
import { legendWeapons, OTHER_WEAPON_COLOR, WEAPON_COLORS, weaponColor } from '../../src/calendar/weapons';

const order = ['Archery', 'Primitive Weapons', 'Firearms'];

describe('weapon colours', () => {
  it('colours the booklet weapons by their place in the order, and every other weapon alike', () => {
    expect(weaponColor('Archery', order)).toBe(WEAPON_COLORS[0]);
    expect(weaponColor('Firearms', order)).toBe(WEAPON_COLORS[2]);
    expect(weaponColor('Falconry', order)).toBe(OTHER_WEAPON_COLOR);
    expect(weaponColor('Archery', [])).toBe(OTHER_WEAPON_COLOR);
  });

  it('lists only the weapons shown, in order, then the others together', () => {
    const shown = ['Firearms', 'Small Game Weapons', 'Primitive Weapons', 'Falconry'].map((w) => ({
      weapon_type: w,
    }));
    expect(legendWeapons(shown, order).map((w) => w.label)).toEqual([
      'Primitive Weapons (muzzleloader)',
      'Firearms',
      'Other weapons',
    ]);
    expect(legendWeapons([{ weapon_type: 'Archery' }], order).map((w) => w.label)).toEqual(['Archery']);
  });
});
