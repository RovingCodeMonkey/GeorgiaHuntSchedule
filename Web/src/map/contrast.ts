/**
 * Colour contrast (pure). In a file of its own because the theme uses it: from `labels.ts`, every first visit would
 * download the map's label code too.
 */

function channels(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex([r, g, b]: readonly number[]): string {
  return `#${[r, g, b]
    .map((c) =>
      Math.round(c ?? 0)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

/** WCAG relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

/** WCAG contrast ratio of two #rrggbb colours. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

/** Text must reach this against its background, or its halo on the map (WCAG AA). */
export const LABEL_CONTRAST = 4.5;

/** `hex` darkened towards black until it reaches `min` contrast against `background` (unchanged if it already does). */
export function darkenToContrast(hex: string, background: string, min = LABEL_CONTRAST): string {
  const base = channels(hex);
  for (let keep = 1; keep > 0; keep -= 0.02) {
    const color = toHex(base.map((c) => c * keep));
    if (contrastRatio(color, background) >= min) return color;
  }
  return '#000000';
}
