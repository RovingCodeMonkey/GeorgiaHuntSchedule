import { createTheme, DEFAULT_THEME, type MantineColor, type MantineThemeOverride } from '@mantine/core';

/**
 * Accent colour themes: they change the primary colour (buttons, links, highlights).
 * Location-type colours on cards and the map stay fixed because they carry meaning.
 */
export const ACCENTS = {
  forest: { label: 'Forest', color: 'green' },
  blaze: { label: 'Blaze orange', color: 'orange' },
  slate: { label: 'Slate blue', color: 'indigo' },
  river: { label: 'River teal', color: 'teal' },
} as const satisfies Record<string, { label: string; color: MantineColor }>;

export type AccentId = keyof typeof ACCENTS;
export const ACCENT_IDS = Object.keys(ACCENTS) as AccentId[];
export const DEFAULT_ACCENT: AccentId = 'forest';

/** Shades used for the primary colour: darker in light mode, lighter in dark mode, for contrast. */
const PRIMARY_SHADE = { light: 7, dark: 5 } as const;

export function buildTheme(accent: AccentId): MantineThemeOverride {
  return createTheme({
    primaryColor: ACCENTS[accent].color,
    primaryShade: PRIMARY_SHADE,
    // Picks black or white text on filled components so every accent stays readable.
    autoContrast: true,
    defaultRadius: 'md',
    fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  });
}

/** Swatch colour for an accent in the given scheme (matches the buttons). */
export function accentSwatch(accent: AccentId, scheme: 'light' | 'dark'): string {
  return DEFAULT_THEME.colors[ACCENTS[accent].color][PRIMARY_SHADE[scheme]];
}

/** Mantine's dark body background (dark[7]), used for the browser chrome colour in dark mode. */
export const DARK_BODY = DEFAULT_THEME.colors.dark[7];
