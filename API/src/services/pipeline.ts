import type { TriageMode } from '../config/env.js';
import type { BookletProfile } from '../config/profile.js';
import {
  excerptPages,
  identityKey,
  type BookletExtraction,
  type BookletLink,
  type ExcerptRef,
  type StoredExcerpt,
} from '../domain/booklet.js';
import type { DocumentSource } from '../domain/document.js';
import type { HuntRecord } from '../domain/hunt.js';
import type { OnProgress } from '../domain/jobs.js';
import type { PageText } from '../domain/text.js';
import type { LlmProvider } from '../infra/llm/index.js';
import type { Logger } from '../lib/logger.js';
import { detectLegend } from '../parser/legend.js';
import { parseListings, type BulletStats, type ParsedArea, type ParsedListing } from '../parser/listings.js';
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
  /** Told how far it is. */
  readonly onProgress?: OnProgress | undefined;
  /** Told the hunt year as soon as it is known. */
  readonly onSeason?: ((seasonStartYear: number) => Promise<void>) | undefined;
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
  /** The booklet's listings and tables the records came from, and each record's lines there. */
  readonly booklet: BookletExtraction;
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

  const pages = await doc.pages((done, total) => {
    opts.onProgress?.({ step: 'reading', done, total });
  });
  opts.onProgress?.({ step: 'finding', done: null, total: null });
  const selection = await selectPages(pages, opts.useLlm ? deps.llm : null, {
    triageMode: opts.triageMode,
    profile,
    pages: opts.pages,
    legendPage: opts.legendPage,
    seasonStartYear: opts.seasonStartYear,
  });
  warnings.push(...selection.warnings);
  await opts.onSeason?.(selection.seasonStartYear);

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

  const drafts = [...statewide.hunts, ...resolved.drafts];
  const normalized = normalizeDrafts(drafts, selection.seasonStartYear, profile);
  warnings.push(...normalized.warnings);
  // Their Details fall back to the hunt's own line; worth a look, never a failed import.
  const unplaced = drafts.filter((d) => d.origin === 'parser' && !d.excerpt);
  if (unplaced.length > 0) {
    warnings.push(
      `Booklet excerpt: ${String(unplaced.length)} parser rows have no listing line (` +
        `${unplaced
          .slice(0, 5)
          .map((d) => `${d.location_name}: "${d.source_text.slice(0, 60)}"`)
          .join('; ')})`,
    );
  }

  return {
    seasonStartYear: selection.seasonStartYear,
    records: normalized.records,
    booklet: bookletOf(listing.listings, statewide.excerpts, normalized.records, normalized.excerpts),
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

/**
 * The excerpts records point at (listings and tables no record uses are left out) and one link per record
 * identity and excerpt, its lines merged.
 */
export function bookletOf(
  listings: readonly ParsedListing[],
  tables: readonly StoredExcerpt[],
  records: readonly HuntRecord[],
  refs: readonly (ExcerptRef | null)[],
): BookletExtraction {
  const links = new Map<string, BookletLink>();
  records.forEach((record, k) => {
    const ref = refs[k];
    if (!ref) return;
    const identity = {
      location_type: record.location_type,
      location_name: record.location_name,
      animal: record.animal,
      weapon_type: record.weapon_type,
      start_date: record.start_date,
      end_date: record.end_date,
    };
    const key = `${identityKey(identity)}|${ref.key}`;
    const lines = [...new Set([...(links.get(key)?.lines ?? []), ...ref.lines])].sort((a, b) => a - b);
    links.set(key, { ...identity, excerpt: ref.key, lines });
  });
  const used = new Set([...links.values()].map((l) => l.excerpt));
  const excerpts: StoredExcerpt[] = [
    ...listings.map((listing): StoredExcerpt => {
      const body = {
        kind: 'listing' as const,
        name: listing.name,
        location_type: listing.type,
        lines: [...listing.lines],
      };
      const pages = excerptPages(body);
      return { key: listing.key, page_from: pages.from, page_to: pages.to, body };
    }),
    ...tables,
  ].filter((e) => used.has(e.key));
  return { excerpts, links: [...links.values()] };
}
