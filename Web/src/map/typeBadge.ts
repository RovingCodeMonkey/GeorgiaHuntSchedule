import { colorFor, LOCATION_TYPE_COLORS } from './layers';

interface SchemeColors {
  light: string;
  dark: string;
}

/**
 * Text colour of a location type's badge, per scheme. The map's own colours (`LOCATION_TYPE_COLORS`) are too
 * light for 10 px text on their own pale tint in light mode, and too dark on a dark card, so each badge gets a
 * shade of its type's colour with at least 4.5:1 contrast on its background (WCAG AA). The map, the legend and
 * the badge's tint keep the map colour, so a badge still matches its pin.
 */
const BADGE_TEXT: Readonly<Record<string, SchemeColors>> = {
  WMA: { light: '#237532', dark: '#59b169' },
  PFA: { light: '#1767af', dark: '#5ca2e1' },
  VPA: { light: '#975800', dark: '#f08c00' },
  'State Park': { light: '#9937b1', dark: '#ca80db' },
  'Federal Land': { light: '#bc2929', dark: '#eb7979' },
};
const OTHER_TEXT: SchemeColors = { light: '#495057', dark: '#959a9e' };

/** The text colours of a type's badge, per scheme. */
export function typeBadgeText(locationType: string | null): SchemeColors {
  return (locationType === null ? undefined : BADGE_TEXT[locationType]) ?? OTHER_TEXT;
}

function variableName(locationType: string | null): string {
  const key = locationType && locationType in BADGE_TEXT ? locationType : 'other';
  return `--type-badge-${key.toLowerCase().replace(/[^a-z]+/g, '-')}`;
}

/** The badge text colours as CSS variables, per scheme (added by the theme's `cssVariablesResolver`). */
export function typeBadgeVariables(): { light: Record<string, string>; dark: Record<string, string> } {
  const light: Record<string, string> = {};
  const dark: Record<string, string> = {};
  for (const type of [...Object.keys(LOCATION_TYPE_COLORS), null]) {
    const name = variableName(type);
    light[name] = typeBadgeText(type).light;
    dark[name] = typeBadgeText(type).dark;
  }
  return { light, dark };
}

/**
 * Props for a location type's `Badge`. The light badge keeps the map colour's tint with readable text; the
 * filled one (the map popup) is the light-mode text shade, dark enough for white text in either scheme.
 */
export function typeBadgeProps(
  locationType: string | null,
  variant: 'light' | 'filled' = 'light',
): { color: string; variant: 'light' | 'filled'; c?: string } {
  if (variant === 'filled') return { color: typeBadgeText(locationType).light, variant };
  return { color: colorFor(locationType), variant, c: `var(${variableName(locationType)})` };
}
