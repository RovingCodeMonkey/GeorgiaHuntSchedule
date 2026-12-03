import type { TriageMode } from '../config/env.js';
import type { BookletProfile } from '../config/profile.js';
import type { DocumentSource } from '../domain/document.js';
import type { HuntRecord } from '../domain/hunt.js';
import type { PageText } from '../domain/text.js';
import type { LlmProvider } from '../infra/llm/index.js';
import type { Logger } from '../lib/logger.js';
import { detectLegend } from '../parser/legend.js';
import { parseListings, type BulletStats, type ParsedArea } from '../parser/listings.js';
import { parsePropertyIndex } from '../parser/property-index.js';
import { parseCountyZones } from '../parser/county-zones.js';
import { parseStatewide } from '../parser/statewide.js';
import { computeCoverage, type CoverageReport } from './coverage.js';
import { fillGaps } from './fill-gaps.js';
import type { LocationIndex } from './locations.js';
import { normalizeDrafts } from './normalize.js';
import { selectPages } from './plan.js';
import { resolveStateSeasons } from './state-seasons.js';

export interface ExtractionDeps {
  readonly profile: BookletProfile;
  readonly llm: LlmProvider | null;
  readonly locations: LocationIndex;
  readonly logger: Logger;
}

export interface ExtractionOptions {
  readonly triageMode: TriageMode;
  readonly useLlm: boolean;
  readonly pagesPerChunk: number;
  readonly concurrency: number;
  readonly pages?: readonly number[] | undefined;
  readonly legendPage?: number | undefined;
  readonly seasonStartYear?: number | undefined;
}

export interface ExtractionStats {
  readonly pageCount: number;
  readonly areaPages: readonly number[];
  readonly statewidePages: readonly number[];
  readonly parsedAreas: number;
  readonly parserIssues: number;
  readonly gapPages: readonly number[];
  readonly llmCalls: number;
  readonly records: number;
  readonly coverage: CoverageReport;
  readonly bullets: Readonly<BulletStats>;
  readonly statewideTables: number;
  readonly durationMs: number;
}

/** Parser-level detail for verification and review (not part of the API response). */
export interface ExtractionDiagnostics {
  readonly areas: readonly ParsedArea[];
  readonly areaPages: readonly PageText[];
  readonly referencePages: readonly number[];
}

export interface ExtractionResult {
  readonly seasonStartYear: number;
  readonly records: readonly HuntRecord[];
  readonly warnings: readonly string[];
  readonly stats: ExtractionStats;
  readonly diagnostics: ExtractionDiagnostics;
}

/**
 * End-to-end extraction:
 * triage → legend → deterministic parsing (listings + statewide tables) →
 * LLM gap filling (optional) → coverage → state seasons → normalization.
 */
export async function runExtraction(
  doc: DocumentSource,
  deps: ExtractionDeps,
  opts: ExtractionOptions,
): Promise<ExtractionResult> {
  const started = performance.now();
  const { profile, logger } = deps;
  const warnings: string[] = [];

  const pages = await doc.pages();
  const selection = await selectPages(pages, opts.useLlm ? deps.llm : null, {
    triageMode: opts.triageMode,
    profile,
    pages: opts.pages,
    legendPage: opts.legendPage,
    seasonStartYear: opts.seasonStartYear,
  });
  warnings.push(...selection.warnings);

  const byCategory = (match: (c: string) => boolean): PageText[] => {
    const wanted = new Set(selection.targets.filter((t) => match(t.category)).map((t) => t.page));
    return pages.filter((p) => wanted.has(p.page));
  };
  const areaPages = byCategory((c) => c === 'area_listings' || c === 'manual');
  const statewidePages = byCategory((c) => c === 'statewide_seasons' || c === 'manual');
  const referencePages = pages.filter((p) => selection.referencePages.includes(p.page));
  const indexPages = pages.filter((p) => selection.triage?.categories.get(p.page) === 'property_index');

  const legend = detectLegend([...areaPages, ...referencePages], profile);
  if (legend.entries === profile.defaultLegend) {
    warnings.push('Icon legend not found in the booklet; using the default legend from the profile');
  }
  const listing = parseListings(areaPages, { legend, profile });
  const statewide = parseStatewide(statewidePages, profile);
  const issues = [...listing.issues, ...statewide.issues];
  warnings.push(...listing.notices);
  logger.info('parsed', {
    areas: listing.areas.length,
    drafts: listing.hunts.length,
    statewide: statewide.hunts.length,
    issues: issues.length,
  });

  let areaDrafts = [...listing.hunts];
  let llmCalls = 0;
  let gapPages: readonly number[] = [];
  if (opts.useLlm && deps.llm && issues.length > 0) {
    const filled = await fillGaps(
      issues,
      areaDrafts,
      doc,
      { llm: deps.llm, logger },
      {
        referencePages: selection.referencePages,
        pagesPerChunk: opts.pagesPerChunk,
        concurrency: opts.concurrency,
      },
    );
    areaDrafts = filled.drafts;
    llmCalls = filled.llmCalls;
    gapPages = filled.gapPages;
    warnings.push(...filled.warnings);
    for (const issue of filled.unresolved) {
      warnings.push(
        `Unresolved on page ${issue.page}${issue.area ? ` (${issue.area})` : ''}: ${issue.message} — "${issue.text}" (LLM returned no records)`,
      );
    }
  } else {
    for (const issue of issues) {
      warnings.push(
        `Unresolved on page ${issue.page}${issue.area ? ` (${issue.area})` : ''}: ${issue.message} — "${issue.text}"`,
      );
    }
  }

  const coverage = computeCoverage(listing.areas, areaDrafts, indexPages.flatMap(parsePropertyIndex));
  for (const name of coverage.missing) warnings.push(`Coverage: no hunts extracted for "${name}"`);

  // Zone county lists can sit on any rules page, so scan the whole booklet.
  const countyZones = parseCountyZones(pages, profile);
  const resolved = resolveStateSeasons(areaDrafts, statewide.hunts, deps.locations, profile, countyZones);
  warnings.push(...resolved.warnings);

  const normalized = normalizeDrafts([...statewide.hunts, ...resolved.drafts], selection.seasonStartYear, profile);
  warnings.push(...normalized.warnings);

  return {
    seasonStartYear: selection.seasonStartYear,
    records: normalized.records,
    warnings,
    stats: {
      pageCount: pages.length,
      areaPages: areaPages.map((p) => p.page),
      statewidePages: statewidePages.map((p) => p.page),
      parsedAreas: listing.areas.length,
      parserIssues: issues.length,
      gapPages,
      llmCalls,
      records: normalized.records.length,
      coverage,
      bullets: listing.bullets,
      statewideTables: statewide.tables,
      durationMs: Math.round(performance.now() - started),
    },
    diagnostics: { areas: listing.areas, areaPages, referencePages: selection.referencePages },
  };
}
