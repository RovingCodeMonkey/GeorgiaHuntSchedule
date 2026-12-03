import { z } from 'zod';
import type { BookletProfile } from '../config/profile.js';
import { pageToPlainText, type PageText } from '../domain/text.js';
import type { LlmProvider } from '../infra/llm/index.js';

/**
 * Page triage: decides which pages carry hunt dates. The heuristic mode costs
 * no API calls; the LLM mode makes one cheap text-only call over page snippets.
 */

export const PageCategorySchema = z.enum([
  'reference_legend',
  'statewide_seasons',
  'zone_map',
  'area_listings',
  'summary_tables',
  'property_index',
  'rules_only',
  'non_hunting',
]);
export type PageCategory = z.infer<typeof PageCategorySchema>;

/** Categories parsed for hunts. Zone maps are excluded (zones come from tables/CSV). */
export const TARGET_CATEGORIES: ReadonlySet<PageCategory> = new Set(['statewide_seasons', 'area_listings']);

export interface TriageResult {
  readonly seasonStartYear: number | null;
  readonly referencePages: readonly number[];
  readonly categories: ReadonlyMap<number, PageCategory>;
  readonly titles: ReadonlyMap<number, string>;
  readonly warnings: readonly string[];
}

// ---------------------------------------------------------------------------
// Heuristic triage
// ---------------------------------------------------------------------------

const DATE_RE = /\b(Jan|Feb|Mar|Apr|May|June?|July?|Aug|Sept?|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2}\b/gi;
const COLOR_RE = /\b(Yellow|Orange|Green|Magenta|Cyan|Gray|Grey|Blue|Red|Purple|Pink)\b/g;

/**
 * A page's headline text: side tabs (rotated), the running header band and
 * large titles. Section keywords are matched here so that body text which
 * merely mentions "youth hunts" or "application period" doesn't reclassify a page.
 */
function headlineText(page: PageText): string {
  const heights = page.items.map((i) => i.height).sort((a, b) => a - b);
  const median = heights[Math.floor(heights.length / 2)] ?? 0;
  const headerTop = page.height * 0.94;
  return page.items
    .filter((i) => i.rotated === true || i.y >= headerTop || i.height > median * 1.4)
    .map((i) => i.str)
    .join(' ')
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

export function heuristicTriage(pages: readonly PageText[], profile: BookletProfile): TriageResult {
  const categories = new Map<number, PageCategory>();
  const titles = new Map<number, string>();
  const kw = profile.triage;

  for (const page of pages) {
    const raw = pageToPlainText(page);
    const text = raw.toUpperCase();
    const headline = headlineText(page);
    const dates = raw.match(DATE_RE)?.length ?? 0;
    const colors = new Set(raw.match(COLOR_RE) ?? []).size;
    const inText = (needles: readonly string[]): boolean => needles.some((n) => text.includes(n));
    const inHeadline = (needles: readonly string[]): boolean => needles.some((n) => headline.includes(n));

    const category: PageCategory = inHeadline(kw.nonHunting)
      ? 'non_hunting'
      : inText(kw.referenceLegend)
        ? 'reference_legend'
        : inHeadline(kw.propertyIndex)
          ? 'property_index'
          : inHeadline(kw.areaListings)
            ? 'area_listings'
            : inHeadline(kw.summaryTables)
              ? 'summary_tables'
              : colors >= 4 && dates < 5
                ? 'zone_map'
                : dates >= 8 && /HUNTING|SEASON/.test(text)
                  ? 'statewide_seasons'
                  : inText(kw.rulesOnly)
                    ? 'rules_only'
                    : 'non_hunting';

    categories.set(page.page, category);
    titles.set(page.page, `${dates} date mentions | ${headline.slice(0, 60)}`);
  }

  const legend = [...categories].find(([, c]) => c === 'reference_legend')?.[0];
  return {
    seasonStartYear: detectSeasonStartYear(pages),
    referencePages: legend ? [legend] : [],
    categories,
    titles,
    warnings: [],
  };
}

/** Finds "2026-2027" / "2026–2027" near the front of the booklet. */
export function detectSeasonStartYear(pages: readonly PageText[]): number | null {
  for (const page of pages.slice(0, 4)) {
    const m = /\b(20\d\d)\s*[-–—]\s*(20\d\d)\b/.exec(pageToPlainText(page));
    if (m?.[1] && m[2] && Number(m[2]) === Number(m[1]) + 1) return Number(m[1]);
  }
  return null;
}

// ---------------------------------------------------------------------------
// LLM triage
// ---------------------------------------------------------------------------

const TriageResponseSchema = z.object({
  season_start_year: z.number().int().nullable(),
  reference_pages: z
    .array(z.number().int())
    .describe('Up to 2 pages defining icons/abbreviations used in area listings.'),
  pages: z.array(z.object({ page: z.number().int(), category: PageCategorySchema, title: z.string() })),
});

const TRIAGE_SYSTEM_PROMPT = `You are triaging the pages of a US state hunting & fishing regulations booklet.
You receive the extracted text of every page (truncated, layout lost). Classify EVERY page exactly once:
- reference_legend: defines icons/symbols/abbreviations used in area listings, or explains how to read a listing.
- statewide_seasons: statewide or zone-based season dates for hunting (big game, small game, migratory birds, trapping, dog-deer, alligator), including tables keyed to map zones.
- zone_map: a map whose colors/zones determine which season table applies to which county.
- area_listings: per-property hunt dates for wildlife management areas, public fishing areas, VPA lands, state parks, national forests, refuges or other federal lands.
- summary_tables: cross-reference tables that repeat hunts already listed per property (youth/quota/specialty hunt lists, dog training lists).
- property_index: a map or index of properties with page references.
- rules_only: hunting rules, licensing, equipment or definitions with no hunt dates.
- non_hunting: fishing, boating, records, contacts, ads, covers, anything else.
Also report the season start year and the reference pages.`;

const SNIPPET_CHARS = 1500;

export async function llmTriage(provider: LlmProvider, pages: readonly PageText[]): Promise<TriageResult> {
  const body = pages
    .map((p) => `=== PAGE ${p.page} ===\n${pageToPlainText(p).slice(0, SNIPPET_CHARS) || '[no text layer]'}`)
    .join('\n\n');

  const { data } = await provider.generateStructured({
    system: TRIAGE_SYSTEM_PROMPT,
    parts: [{ type: 'text', text: `The booklet has ${pages.length} pages.\n\n${body}` }],
    schema: TriageResponseSchema,
  });

  const warnings: string[] = [];
  const pageCount = pages.length;
  const inRange = (p: number): boolean => Number.isInteger(p) && p >= 1 && p <= pageCount;
  const categories = new Map<number, PageCategory>();
  const titles = new Map<number, string>();

  for (const { page, category, title } of data.pages) {
    if (!inRange(page) || categories.has(page)) continue;
    categories.set(page, category);
    titles.set(page, title);
  }
  for (let p = 1; p <= pageCount; p++) {
    if (!categories.has(p)) {
      warnings.push(`Triage did not classify page ${p}; treating as rules_only`);
      categories.set(p, 'rules_only');
    }
  }

  return {
    seasonStartYear: data.season_start_year ?? detectSeasonStartYear(pages),
    referencePages: [...new Set(data.reference_pages.filter(inRange))].slice(0, 2),
    categories,
    titles,
    warnings,
  };
}
