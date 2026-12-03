import type { TriageMode } from '../config/env.js';
import type { BookletProfile } from '../config/profile.js';
import { PlanError } from '../domain/errors.js';
import type { PageText } from '../domain/text.js';
import type { LlmProvider } from '../infra/llm/index.js';
import {
  TARGET_CATEGORIES,
  detectSeasonStartYear,
  heuristicTriage,
  llmTriage,
  type PageCategory,
  type TriageResult,
} from './triage.js';

export interface PageSelection {
  readonly seasonStartYear: number;
  readonly referencePages: readonly number[];
  /** Target pages in ascending order with their category ('manual' when overridden). */
  readonly targets: readonly { readonly page: number; readonly category: PageCategory | 'manual' }[];
  readonly triage: TriageResult | null;
  readonly warnings: readonly string[];
}

export interface SelectionOptions {
  readonly triageMode: TriageMode;
  readonly profile: BookletProfile;
  /** Explicit target pages; bypasses category-based selection. */
  readonly pages?: readonly number[] | undefined;
  readonly legendPage?: number | undefined;
  readonly seasonStartYear?: number | undefined;
}

/** Decides which pages to parse, the legend page(s), and the season year. */
export async function selectPages(
  pages: readonly PageText[],
  provider: LlmProvider | null,
  opts: SelectionOptions,
): Promise<PageSelection> {
  const warnings: string[] = [];
  const pageCount = pages.length;

  const triage = await runTriage(pages, provider, opts, warnings);
  warnings.push(...triage.warnings);

  const seasonStartYear = opts.seasonStartYear ?? triage.seasonStartYear ?? detectSeasonStartYear(pages);
  if (!seasonStartYear) {
    throw new PlanError('Could not determine the season year; pass season_start_year explicitly');
  }

  const referencePages = opts.legendPage ? [opts.legendPage] : triage.referencePages;
  for (const p of [...referencePages, ...(opts.pages ?? [])]) {
    if (p < 1 || p > pageCount) throw new PlanError(`Page ${p} is out of range (1-${pageCount})`);
  }

  const targets = opts.pages
    ? opts.pages.map((page) => ({ page, category: triage.categories.get(page) ?? ('manual' as const) }))
    : [...triage.categories]
        .filter(([, category]) => TARGET_CATEGORIES.has(category))
        .map(([page, category]) => ({ page, category }))
        .sort((a, b) => a.page - b.page);

  if (targets.length === 0) throw new PlanError('No hunting season pages were identified in this PDF');

  return { seasonStartYear, referencePages, targets, triage, warnings };
}

async function runTriage(
  pages: readonly PageText[],
  provider: LlmProvider | null,
  opts: SelectionOptions,
  warnings: string[],
): Promise<TriageResult> {
  if (opts.triageMode === 'heuristic' || !provider) return heuristicTriage(pages, opts.profile);
  try {
    return await llmTriage(provider, pages);
  } catch (err) {
    if (opts.triageMode === 'llm') throw err;
    warnings.push(
      `LLM triage failed (${err instanceof Error ? err.message.slice(0, 200) : String(err)}); used heuristics`,
    );
    return heuristicTriage(pages, opts.profile);
  }
}

/**
 * Greedily packs ascending pages into chunks of at most `maxPages`, breaking
 * on page gaps or category changes so each chunk is a contiguous, uniform run.
 */
export function packChunks(
  pages: readonly { readonly page: number; readonly category: string }[],
  maxPages: number,
): number[][] {
  const chunks: number[][] = [];
  let current: number[] = [];
  let currentCategory: string | undefined;

  for (const { page, category } of pages) {
    const last = current.at(-1);
    const contiguous = last !== undefined && page === last + 1 && category === currentCategory;
    if (!contiguous || current.length >= maxPages) {
      if (current.length > 0) chunks.push(current);
      current = [];
    }
    current.push(page);
    currentCategory = category;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}
