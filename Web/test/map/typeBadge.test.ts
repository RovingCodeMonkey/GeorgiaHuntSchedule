import { describe, expect, it } from 'vitest';
import { cssVariablesResolver, PAGE_BACKGROUND } from '../../src/app/themes';
import { colorFor, LOCATION_TYPE_COLORS } from '../../src/map/layers';
import { typeBadgeProps, typeBadgeText } from '../../src/map/typeBadge';

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb;

function luminance([r, g, b]: Rgb): number {
  const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast ratio of two colours. */
function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Mantine's light variant for a hex colour: the colour at 10% over the card or page behind it. */
const tint = (color: string, behind: string): Rgb => {
  const c = rgb(color);
  const b = rgb(behind);
  return [0, 1, 2].map((i) => (c[i] ?? 0) * 0.1 + (b[i] ?? 0) * 0.9) as Rgb;
};

/** Cards and pages a badge sits on: white cards and the page in light mode; dark[6] and dark[7] in dark. */
const BEHIND = { light: ['#ffffff', PAGE_BACKGROUND.light], dark: ['#2b2925', '#22201d'] } as const;

describe('location type badges', () => {
  const types = [...Object.keys(LOCATION_TYPE_COLORS), null];

  it.each(types)('%s reads at 4.5:1 or more in both schemes', (type) => {
    const text = typeBadgeText(type);
    for (const scheme of ['light', 'dark'] as const) {
      for (const behind of BEHIND[scheme]) {
        expect(contrast(rgb(text[scheme]), tint(colorFor(type), behind))).toBeGreaterThanOrEqual(4.5);
      }
    }
    // The map popup's filled badge: white text on the light-mode shade.
    expect(contrast(rgb('#ffffff'), rgb(text.light))).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps the map colour for the tint and names a theme variable for the text', () => {
    expect(typeBadgeProps('WMA')).toEqual({ color: '#2f9e44', variant: 'light', c: 'var(--type-badge-wma)' });
    expect(typeBadgeProps('State Park').c).toBe('var(--type-badge-state-park)');
    expect(typeBadgeProps('Something new').c).toBe('var(--type-badge-other)');
    expect(typeBadgeProps(null, 'filled')).toEqual({ color: typeBadgeText(null).light, variant: 'filled' });
  });

  it('defines every variable in both schemes', () => {
    const vars = cssVariablesResolver({ primaryShade: { light: 7, dark: 5 } } as never);
    for (const type of ['wma', 'pfa', 'vpa', 'state-park', 'federal-land', 'other']) {
      expect(vars.light[`--type-badge-${type}`]).toMatch(/^#[0-9a-f]{6}$/);
      expect(vars.dark[`--type-badge-${type}`]).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});
