import { describe, expect, it } from 'vitest';
import {
  legendWeapons,
  OTHER_WEAPON_COLOR,
  WEAPON_COLORS,
  weaponColor,
  type WeaponColor,
} from '../../src/calendar/weapons';

const order = ['Archery', 'Primitive Weapons', 'Firearms'];

type Rgb = readonly [number, number, number];
type Vision = 'protan' | 'deutan' | 'tritan';

/** Machado, Oliveira & Fernandes (2009), severity 1, on linear RGB. */
const SIMULATIONS: Readonly<Record<Vision, readonly number[]>> = {
  protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};

/** The smallest OKLab distance kept between two weapons' bars, per kind of colour vision. */
const MIN_DISTANCE: Readonly<Record<Vision, number>> = { protan: 0.1, deutan: 0.1, tritan: 0.08 };

function linearRgb(hex: string): Rgb {
  const channel = (i: number): number => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return [channel(1), channel(3), channel(5)];
}

function simulate([r, g, b]: Rgb, vision: Vision): Rgb {
  const m = SIMULATIONS[vision];
  const row = (i: number): number =>
    Math.min(1, Math.max(0, (m[i] ?? 0) * r + (m[i + 1] ?? 0) * g + (m[i + 2] ?? 0) * b));
  return [row(0), row(3), row(6)];
}

function oklab([r, g, b]: Rgb): Rgb {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** How far apart two colours look to someone with that colour vision (OKLab ΔE; 0.02 is barely visible). */
function seenApart(a: string, b: string, vision: Vision): number {
  const [l1, a1, b1] = oklab(simulate(linearRgb(a), vision));
  const [l2, a2, b2] = oklab(simulate(linearRgb(b), vision));
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

/** WCAG contrast ratio. */
function contrast(a: string, b: string): number {
  const luminance = (hex: string): number => {
    const [r, g, bl] = linearRgb(hex);
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const PALETTE: readonly (readonly [string, WeaponColor])[] = [
  ...order.map((w, i) => [w, WEAPON_COLORS[i] ?? OTHER_WEAPON_COLOR] as const),
  ['Other weapons', OTHER_WEAPON_COLOR],
];
const SCHEMES = [
  { scheme: 'light', fill: (c: WeaponColor) => c.fill, text: (c: WeaponColor) => c.text },
  { scheme: 'dark', fill: (c: WeaponColor) => c.darkFill, text: (c: WeaponColor) => c.darkText },
] as const;

describe('weapon colours for colour-blind hunters', () => {
  it('measures as the plan did (brown and orange, the old Primitive and Firearms)', () => {
    expect(seenApart('#8d5524', '#e8590c', 'protan')).toBeCloseTo(0.092, 3);
    expect(seenApart('#0c8599', '#868e96', 'protan')).toBeCloseTo(0.053, 3);
  });

  for (const { scheme, fill, text } of SCHEMES) {
    it(`keeps every pair of weapons apart under protan, deutan and tritan vision (${scheme} mode)`, () => {
      const tooClose: string[] = [];
      PALETTE.forEach(([nameA, a], i) => {
        for (const [nameB, b] of PALETTE.slice(i + 1)) {
          for (const vision of ['protan', 'deutan', 'tritan'] as const) {
            const d = seenApart(fill(a), fill(b), vision);
            if (d < MIN_DISTANCE[vision]) tooClose.push(`${nameA} – ${nameB}, ${vision}: ${d.toFixed(3)}`);
          }
        }
      });
      expect(tooClose).toEqual([]);
    });

    it(`draws every bar's text at least 4.5:1 on its fill (${scheme} mode)`, () => {
      for (const [name, color] of PALETTE) {
        expect(contrast(fill(color), text(color)), name).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});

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
