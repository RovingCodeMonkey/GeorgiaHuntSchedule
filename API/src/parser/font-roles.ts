import type { BookletProfile } from '../config/profile.js';
import type { IconLegend } from '../domain/legend.js';
import type { Line } from './layout.js';
import { speciesOf, weaponsOf } from './vocab.js';

/**
 * Typographic roles in this document. pdf.js font ids are assigned per load,
 * so roles are learned from content (known header words, bullets, the legend)
 * rather than hard-coded.
 */
export interface FontRoles {
  readonly header: string | null;
  readonly label: string | null;
  readonly body: string | null;
  readonly bullet: ReadonlySet<string>;
  readonly icon: ReadonlySet<string>;
  readonly quota: ReadonlySet<string>;
}

/** Hunt-line bullets: "»" (current booklets) and "•" (older booklets). */
export const BULLETS: ReadonlySet<string> = new Set(['»', '•']);
/** Decorative glyphs that may prefix headers ("■ BANKS LAKE NWR") and carry no meaning. */
export const DECORATIONS: ReadonlySet<string> = new Set(['■', '▪', '◆', '●', '□']);

export function isBullet(text: string): boolean {
  return BULLETS.has(text.trim());
}

export function startsWithBullet(text: string): boolean {
  return BULLETS.has(text.trim().charAt(0));
}

export function isDecoration(text: string): boolean {
  return DECORATIONS.has(text.trim());
}

export function learnFontRoles(lines: readonly Line[], legend: IconLegend, profile: BookletProfile): FontRoles {
  const vocab = profile.listings;
  const header = new Counter();
  const label = new Counter();
  const body = new Counter();
  const bullet = new Set<string>();

  for (const line of lines) {
    const first = line.items[0];
    if (!first) continue;
    for (const item of line.items) if (isBullet(item.str)) bullet.add(item.font);
    if (line.items.length === 1 && speciesOf(line.text, vocab)) header.add(first.font);
    if (line.items.length === 1 && weaponsOf(line.text, vocab)) label.add(first.font);
    for (const item of line.items) if (item.str.length > 12) body.add(item.font);
  }

  const quota = new Set<string>();
  const icon = new Set<string>();
  for (const [key, effect] of legend.byFontGlyph) {
    const font = key.slice(0, key.lastIndexOf('|'));
    if (effect.kind === 'quota') quota.add(font);
  }
  for (const font of legend.iconFonts) if (!quota.has(font)) icon.add(font);

  return {
    header: header.top(),
    label: label.top(),
    body: body.top([...quota, ...icon, ...bullet]),
    bullet,
    icon,
    quota,
  };
}

class Counter {
  private readonly counts = new Map<string, number>();

  add(key: string): void {
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
  }

  top(exclude: readonly string[] = []): string | null {
    let best: string | null = null;
    let bestCount = 0;
    for (const [key, count] of this.counts) {
      if (exclude.includes(key)) continue;
      if (count > bestCount) {
        best = key;
        bestCount = count;
      }
    }
    return best;
  }
}
