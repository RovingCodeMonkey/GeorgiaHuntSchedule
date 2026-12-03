import type { BookletProfile } from '../config/profile.js';
import type { IconEffect, IconLegend, LegendEntry } from '../domain/legend.js';
import { uprightItems, type PageText, type TextItem } from '../domain/text.js';

export interface Box {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

interface LegendRow {
  readonly glyph: TextItem;
  readonly description: string;
}

const LEGEND_HEADING = /^\s*LEGEND\s*$/i;
const MAX_LEGEND_WIDTH = 160;
const MAX_LEGEND_DEPTH = 260;
const MAX_GLYPH_LENGTH = 3;
/** Max horizontal gap (pt) between a glyph and the start of its description. */
const MAX_GLYPH_GAP = 16;
/** Max horizontal gap (pt) between words of one description. */
const MAX_WORD_GAP = 6;

/**
 * Finds "glyph  description" rows beneath a LEGEND heading on one page.
 * Works on raw items (not layout lines) because glyphs and descriptions sit in
 * separate x-columns that a layout pass may split apart.
 */
function findLegendRows(page: PageText): { rows: LegendRow[]; box: Box } | null {
  const heading = page.items.find((i) => LEGEND_HEADING.test(i.str));
  if (!heading) return null;

  const candidates = uprightItems(page.items).filter(
    (i) =>
      i !== heading &&
      i.y < heading.y &&
      i.y > heading.y - MAX_LEGEND_DEPTH &&
      i.x >= heading.x - 6 &&
      i.x <= heading.x + MAX_LEGEND_WIDTH,
  );

  const rows: LegendRow[] = [];
  let rightEdge = heading.x + heading.width;
  for (const glyph of candidates) {
    const text = glyph.str.trim();
    if (text.length === 0 || text.length > MAX_GLYPH_LENGTH || glyph.x > heading.x + 8) continue;
    // Description items must be horizontally contiguous with the glyph; text on the same
    // baseline in the next column belongs to a listing, not the legend.
    const sameRow = candidates
      .filter((d) => d !== glyph && d.font !== glyph.font && Math.abs(d.y - glyph.y) <= 2 && d.x > glyph.x)
      .sort((a, b) => a.x - b.x);
    const parts: TextItem[] = [];
    let reach = glyph.x + glyph.width;
    for (const d of sameRow) {
      const maxGap = parts.length === 0 ? MAX_GLYPH_GAP : MAX_WORD_GAP;
      if (d.x - reach > maxGap) break;
      parts.push(d);
      reach = d.x + d.width;
    }
    const description = parts
      .map((d) => d.str.trim())
      .join(' ')
      .trim();
    if (description.length <= 2) continue;
    rows.push({ glyph, description });
    for (const part of parts) rightEdge = Math.max(rightEdge, part.x + part.width);
  }
  if (rows.length === 0) return null;

  // Bound the box by the legend's own text so neighbouring columns are untouched.
  const lowest = Math.min(...rows.map((r) => r.glyph.y));
  const box: Box = {
    minX: heading.x - 6,
    maxX: rightEdge + 2,
    minY: lowest - 14, // include a trailing wrapped description line
    maxY: heading.y + heading.height + 2,
  };
  return { rows, box };
}

/** Matches a legend description to the profile's known entries (by description keywords). */
function effectFor(description: string, profile: BookletProfile): IconEffect | null {
  const lower = description.toLowerCase();
  const entry = profile.defaultLegend.find((e) => lower.startsWith(e.description.toLowerCase()));
  return entry?.effect ?? null;
}

/**
 * Builds the icon legend for this document. Glyph → meaning is learned from the
 * PDF's own legend (so future legend changes are picked up), keyed by font so
 * colliding glyphs ("Q" quota vs. "Q" antler-restricted) resolve correctly.
 * Falls back to the profile's default legend (glyph-only lookup).
 */
export function detectLegend(pages: readonly PageText[], profile: BookletProfile): IconLegend {
  const byFontGlyph = new Map<string, IconEffect>();
  const iconFonts = new Set<string>();
  const entries: LegendEntry[] = [];

  for (const page of pages) {
    const found = findLegendRows(page);
    if (!found || found.rows.length < 3) continue;
    for (const { glyph, description } of found.rows) {
      const effect = effectFor(description, profile);
      if (!effect) continue;
      const g = glyph.str.trim();
      byFontGlyph.set(`${glyph.font}|${g}`, effect);
      iconFonts.add(glyph.font);
      entries.push({ glyph: g, description, effect });
    }
    if (entries.length > 0) break;
  }

  return { entries: entries.length > 0 ? entries : profile.defaultLegend, byFontGlyph, iconFonts };
}

/** Bounding box of the legend sidebar on a page (to exclude it from listing parsing). */
export function legendBox(page: PageText): Box | null {
  return findLegendRows(page)?.box ?? null;
}

/**
 * Resolves one icon glyph. Uses the font-aware map when the font is known;
 * otherwise falls back to the first legend entry with that glyph.
 */
export function resolveIcon(legend: IconLegend, font: string, glyph: string): IconEffect | null {
  return legend.byFontGlyph.get(`${font}|${glyph}`) ?? legend.entries.find((e) => e.glyph === glyph)?.effect ?? null;
}
