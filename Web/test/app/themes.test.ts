import { DEFAULT_THEME, mergeMantineTheme } from '@mantine/core';
import { describe, expect, it } from 'vitest';
import { ACCENT_IDS, accentSwatch, buildTheme, PAGE_BACKGROUND } from '../../src/app/themes';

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
