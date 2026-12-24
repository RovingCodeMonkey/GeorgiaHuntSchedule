import {
  Badge,
  Chip,
  createTheme,
  DEFAULT_THEME,
  defaultVariantColorsResolver,
  type CSSVariablesResolver,
  type MantineColor,
  type MantineColorsTuple,
  type MantineThemeOverride,
  type VariantColorsResolver,
} from '@mantine/core';
import { contrastRatio, darkenToContrast, LABEL_CONTRAST } from '../map/contrast';
import { typeBadgeVariables } from '../map/typeBadge';

/**
 * "Warm paper": the app's neutral palette. A faint cream page behind white cards, warm greys for borders and muted
 * text, and near-black text instead of pure black, so light mode is gentler than Mantine's white-on-white while
 * staying clean. Dark mode gets the same warmth. Every text colour passes WCAG AA (4.5:1) on the surfaces it sits on.
 */

/** Light-mode neutrals (Mantine's `gray`): 0–2 hovers and controls, 3–4 borders, 5 placeholders, 6 muted text. */
const WARM_GRAY: MantineColorsTuple = [
  '#faf8f4',
  '#f1eee8',
  '#e8e3da',
  '#e5e0d7',
  '#d6cfc3',
  '#8f897f',
  '#65605a',
  '#4b4741',
  '#36332e',
  '#25231f',
];

/** Dark-mode neutrals (Mantine's `dark`): 0 text, 2 muted text, 4 borders, 6 cards and inputs, 7 panels, 8 page. */
const WARM_DARK: MantineColorsTuple = [
  '#e5e1da',
  '#c9c4bb',
  '#a49e95',
  '#7c766d',
  '#45413b',
  '#37342f',
  '#2b2925',
  '#22201d',
  '#1b1a17',
  '#141311',
];

/**
 * A calmer, deeper green than Mantine's for the Forest accent (shade 7 in light mode, 5 in dark). It also replaces
 * Mantine's `green` wherever the app uses it, so greens stay consistent. Location-type colours are hex values in
 * `src/map/layers.ts` and don't change.
 */
const FOREST_GREEN: MantineColorsTuple = [
  '#edf4e9',
  '#dbead4',
  '#bcd9b3',
  '#9cc794',
  '#82b97d',
  '#6aa967',
  '#4a8f4f',
  '#357a40',
  '#2c6636',
  '#23532c',
];

/** Text colour in light mode (Mantine's `black`). */
const INK = '#25231f';

/** Page background behind cards and panels, per scheme (`--app-page`, see `styles.css`). */
export const PAGE_BACKGROUND = { light: '#f9f7f3', dark: WARM_DARK[8] } as const;

/** Header, sidebar, menus and other panels in light mode (`--mantine-color-body`). Cards stay pure white. */
const PANEL_LIGHT = '#fffefc';

/**
 * Accent colour themes: they change the primary colour (buttons, links, highlights). `light` is the shade used in
 * light mode, picked so white text on it and the links it colours stay readable on the page.
 * Location-type colours on cards and the map stay fixed because they carry meaning.
 */
export const ACCENTS = {
  forest: { label: 'Forest', color: 'green', light: 7 },
  blaze: { label: 'Blaze orange', color: 'orange', light: 9 },
  slate: { label: 'Slate blue', color: 'indigo', light: 7 },
  river: { label: 'River teal', color: 'teal', light: 9 },
} as const satisfies Record<string, { label: string; color: MantineColor; light: number }>;

export type AccentId = keyof typeof ACCENTS;
export const ACCENT_IDS = Object.keys(ACCENTS) as AccentId[];
export const DEFAULT_ACCENT: AccentId = 'forest';

/** Shade used for the primary colour in dark mode: lighter, for contrast on dark surfaces. */
const DARK_PRIMARY_SHADE = 5;

type Shade = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

const COLORS = { ...DEFAULT_THEME.colors, gray: WARM_GRAY, dark: WARM_DARK, green: FOREST_GREEN };

/**
 * Light-mode text colours that Mantine leaves below WCAG AA (4.5:1), darkened until they reach it:
 * - the light variant (light badges, alerts) is shade 9 on shade 1, short for teal, lime, yellow and orange;
 * - coloured text and outline controls (`c="red"`, `variant="outline"`) use the primary shade (7 for Forest and
 *   Slate), short on the page for red, orange, teal and other bright colours.
 * `primaryShade` is the accent's light-mode shade.
 */
export function lightSchemeTextColors(primaryShade: number): Record<string, string> {
  const out: Record<string, string> = {};
  const min = LABEL_CONTRAST + 0.1;
  for (const [name, shades] of Object.entries(COLORS)) {
    const [text, tint] = [shades[9], shades[1]];
    if (contrastRatio(text, tint) < LABEL_CONTRAST) {
      out[`--mantine-color-${name}-light-color`] = darkenToContrast(text, tint, min);
    }
    const strong = shades[primaryShade] ?? shades[9];
    if (contrastRatio(strong, PAGE_BACKGROUND.light) < LABEL_CONTRAST) {
      const darker = darkenToContrast(strong, PAGE_BACKGROUND.light, min);
      out[`--mantine-color-${name}-text`] = darker;
      out[`--mantine-color-${name}-outline`] = darker;
    }
  }
  return out;
}

/**
 * Text for a filled control in each named colour, per scheme: black or white, whichever reads better on that
 * scheme's filled shade. Mantine works it out from the light-mode shade only, so dark mode (a lighter shade)
 * kept white text on light colours.
 */
export function filledContrastColors(shade: number): Record<string, string> {
  return Object.fromEntries(
    Object.entries(COLORS).map(([name, shades]) => {
      const fill = shades[shade] ?? shades[9];
      return [`--app-contrast-${name}`, contrastRatio(fill, '#ffffff') >= contrastRatio(fill, INK) ? '#ffffff' : INK];
    }),
  );
}

/** A plain colour name ("red", not "red.9" or a hex), whose filled text comes from `filledContrastColors`. */
function namedColor(color: string | undefined): color is string {
  return color !== undefined && Object.hasOwn(COLORS, color);
}

/** Page and panel colours that Mantine's own variables don't cover. */
export const cssVariablesResolver: CSSVariablesResolver = (theme) => {
  const typeBadges = typeBadgeVariables();
  const shade = typeof theme.primaryShade === 'number' ? theme.primaryShade : theme.primaryShade.light;
  return {
    variables: {},
    light: {
      '--mantine-color-body': PANEL_LIGHT,
      '--app-page': PAGE_BACKGROUND.light,
      ...lightSchemeTextColors(shade),
      ...filledContrastColors(shade),
      ...typeBadges.light,
      // Form errors (Mantine's red 6 here, red 8 in dark) read below AA; red text is darkened above, lighter in dark.
      '--mantine-color-error': 'var(--mantine-color-red-text)',
    },
    dark: {
      '--app-page': PAGE_BACKGROUND.dark,
      '--mantine-color-error': 'var(--mantine-color-red-text)',
      ...filledContrastColors(DARK_PRIMARY_SHADE),
      ...typeBadges.dark,
    },
  };
};

/**
 * Mantine picks the text colour of a filled primary control from the light-mode shade only, so in dark mode
 * (a lighter shade) white text stayed on a light green. Filled primary controls take the scheme's own
 * contrast colour instead (`--mantine-primary-color-contrast`, worked out per scheme by Mantine).
 */
const variantColorResolver: VariantColorsResolver = (input) => {
  const colors = defaultVariantColorsResolver(input);
  const primary = input.color === undefined || input.color === input.theme.primaryColor;
  const autoContrast = input.autoContrast ?? input.theme.autoContrast;
  if (input.variant === 'filled' && autoContrast) {
    if (primary) return { ...colors, color: 'var(--mantine-primary-color-contrast)' };
    if (namedColor(input.color)) return { ...colors, color: `var(--app-contrast-${input.color})` };
  }
  return colors;
};

export function buildTheme(accent: AccentId): MantineThemeOverride {
  return createTheme({
    colors: COLORS,
    black: INK,
    primaryColor: ACCENTS[accent].color,
    primaryShade: { light: ACCENTS[accent].light as Shade, dark: DARK_PRIMARY_SHADE },
    // Picks black or white text on filled components so every accent stays readable.
    autoContrast: true,
    // WCAG's crossover: above this luminance black text reads better than white (Mantine's default is 0.3).
    luminanceThreshold: 0.179,
    variantColorResolver,
    components: {
      // The cross on a message has no words of its own.
      Notification: { defaultProps: { closeButtonProps: { 'aria-label': 'Close' } } },
      // A checked Chip without its own colour has white text in Mantine's CSS; the scheme's contrast colour
      // reads on the dark-mode primary too.
      // Badge sets its filled text itself (from the light-mode shade), past the variant resolver above.
      Badge: Badge.extend({
        vars: (theme, props) => {
          const autoContrast = props.autoContrast ?? theme.autoContrast;
          if ((props.variant ?? 'filled') !== 'filled' || !autoContrast) return { root: {} };
          if (props.color === undefined || props.color === theme.primaryColor) {
            return { root: { '--badge-color': 'var(--mantine-primary-color-contrast)' } };
          }
          return { root: namedColor(props.color) ? { '--badge-color': `var(--app-contrast-${props.color})` } : {} };
        },
      }),
      Chip: Chip.extend({
        vars: (_theme, props) => ({
          root:
            props.color === undefined
              ? {
                  '--chip-color': 'var(--mantine-primary-color-contrast)',
                  // Mantine's darker hover takes that text below AA in dark mode.
                  '--chip-hover': 'var(--mantine-primary-color-filled)',
                }
              : {},
        }),
      }),
    },
    defaultRadius: 'md',
    // Mantine's own transitions (menus, modals, tooltips) end at once with the system's reduced motion.
    respectReducedMotion: true,
    fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  });
}

/** Swatch colour for an accent in the given scheme (matches the buttons). */
export function accentSwatch(accent: AccentId, scheme: 'light' | 'dark'): string {
  const { color, light } = ACCENTS[accent];
  return COLORS[color][scheme === 'light' ? light : DARK_PRIMARY_SHADE];
}

/** The dark-mode header colour (Mantine's body, dark[7]), used for the browser chrome colour in dark mode. */
export const DARK_BODY = WARM_DARK[7];
