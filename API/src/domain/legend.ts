import type { SpecificationTag } from './hunt.js';

/** What an icon means once decoded. */
export type IconEffect =
  /** Adds a specification tag to every hunt it is attached to (or the whole area, if in the header). */
  | { readonly kind: 'tag'; readonly tag: SpecificationTag }
  /** Quota marker; may carry a slot count suffix ("Q300"). */
  | { readonly kind: 'quota' }
  /** Non-hunt amenity (dog training, ranges) — recorded on the area, not on hunts. */
  | { readonly kind: 'area-attribute'; readonly name: string };

export interface LegendEntry {
  readonly glyph: string;
  readonly description: string;
  readonly effect: IconEffect;
}

/**
 * A decoded legend. Glyphs can collide ("Q" = Quota and "Q" = Antler Restricted),
 * so lookups are by glyph + font when the font is known.
 */
export interface IconLegend {
  readonly entries: readonly LegendEntry[];
  /** `${font}|${glyph}` -> effect, learned from the legend page of this PDF. */
  readonly byFontGlyph: ReadonlyMap<string, IconEffect>;
  /** Font ids that render icons (as opposed to body text). */
  readonly iconFonts: ReadonlySet<string>;
}
