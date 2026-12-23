import { DEFAULT_THEME, mergeMantineTheme } from '@mantine/core';
import { describe, expect, it } from 'vitest';
import {
  ACCENT_IDS,
  ACCENTS,
  accentSwatch,
  buildTheme,
  cssVariablesResolver,
  filledContrastColors,
  lightSchemeTextColors,
  PAGE_BACKGROUND,
} from '../../src/app/themes';

/** WCAG relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

const theme = mergeMantineTheme(DEFAULT_THEME, buildTheme('forest'));
const gray = theme.colors.gray;
const dark = theme.colors.dark;
const green = theme.colors.green;

describe('Warm paper palette', () => {
  it('form errors use red text, which is kept readable (Mantine’s own error red is below AA)', () => {
    const vars = cssVariablesResolver(theme);
    expect(vars.light['--mantine-color-error']).toBe('var(--mantine-color-red-text)');
    expect(vars.dark['--mantine-color-error']).toBe('var(--mantine-color-red-text)');
    const red = lightSchemeTextColors(7)['--mantine-color-red-text'] ?? theme.colors.red[7];
    expect(contrast(red, PAGE_BACKGROUND.light)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps light-variant text (light badges, alerts) readable on its tint in light mode', () => {
    const overrides = lightSchemeTextColors(7);
    for (const [name, shades] of Object.entries(theme.colors)) {
      const text = overrides[`--mantine-color-${name}-light-color`] ?? shades[9];
      expect(contrast(text, shades[1]), name).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps coloured text and outline controls readable on the light page, whatever the accent', () => {
    for (const { light } of Object.values(ACCENTS)) {
      const overrides = lightSchemeTextColors(light);
      for (const [name, shades] of Object.entries(theme.colors)) {
        for (const key of ['text', 'outline']) {
          const color = overrides[`--mantine-color-${name}-${key}`] ?? shades[light];
          expect(
            contrast(color, PAGE_BACKGROUND.light),
            `${name} ${key} (shade ${String(light)})`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
    // Colours that already read are left alone: Forest's own green keeps its shade.
    expect(lightSchemeTextColors(7)['--mantine-color-green-text']).toBeUndefined();
  });

  it('gives filled controls in every colour the more readable of black and white, per scheme', () => {
    for (const shade of [7, 9, 5]) {
      const colors = filledContrastColors(shade);
      for (const [name, shades] of Object.entries(theme.colors)) {
        const text = colors[`--app-contrast-${name}`] ?? '';
        const other = text === '#ffffff' ? theme.black : '#ffffff';
        const fill = shades[shade] ?? '';
        expect(contrast(text, fill), name).toBeGreaterThanOrEqual(contrast(other, fill));
      }
    }
  });

  it('keeps text and muted text readable (WCAG AA) on the light page, panels and cards', () => {
    for (const surface of [PAGE_BACKGROUND.light, '#ffffff', gray[1]]) {
      expect(contrast(theme.black, surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(gray[6], surface)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps text and muted text readable on the dark page, panels and cards', () => {
    for (const surface of [PAGE_BACKGROUND.dark, dark[7], dark[6]]) {
      expect(contrast(dark[0], surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(dark[2], surface)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('gives the Forest, Slate and River accents readable white button text and links in light mode', () => {
    for (const id of ACCENT_IDS.filter((a) => a !== 'blaze')) {
      expect(contrast('#ffffff', accentSwatch(id, 'light'))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(accentSwatch(id, 'light'), PAGE_BACKGROUND.light)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps the Open now heading readable in both light and dark modes', () => {
    for (const surface of [PAGE_BACKGROUND.light, '#ffffff', gray[1]]) {
      expect(contrast(green[8], surface)).toBeGreaterThanOrEqual(4.5);
    }
    for (const surface of [PAGE_BACKGROUND.dark, dark[7], dark[6]]) {
      expect(contrast(green[4], surface)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps the dark-mode accent swatch check mark readable against every swatch', () => {
    for (const id of ACCENT_IDS) {
      expect(contrast(PAGE_BACKGROUND.dark, accentSwatch(id, 'dark'))).toBeGreaterThanOrEqual(4.5);
    }
  });
});
