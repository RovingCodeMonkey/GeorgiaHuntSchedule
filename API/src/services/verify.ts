import type { HuntRecord } from '../domain/hunt.js';
import { uprightItems, type PageText, type TextItem } from '../domain/text.js';
import type { ExtractionResult } from './pipeline.js';
import { DEFAULT_LAYOUT_OPTIONS } from '../parser/layout.js';

/**
 * Build/test-cycle verification of an extraction against its source PDF.
 * Checks are independent of the parser's own bookkeeping where possible
 * (e.g. bullets are re-counted from raw page text).
 */
export interface VerificationCheck {
  readonly name: string;
  readonly passed: boolean;
  readonly detail: string;
}

export interface AreaSummary {
  readonly name: string;
  readonly type: string;
  readonly pages: string;
  readonly rows: number;
  readonly status: 'ok' | 'no hunts this year' | 'MISSING';
}

export interface VerificationReport {
  readonly passed: boolean;
  readonly checks: readonly VerificationCheck[];
  readonly areas: readonly AreaSummary[];
}

/** Species that every Georgia booklet's statewide tables must provide. */
const REQUIRED_STATEWIDE = ['Deer', 'Bear', 'Turkey', 'Squirrel', 'Rabbit', 'Quail', 'Dove', 'Duck', 'Canada Goose'];
const BULLETS: ReadonlySet<string> = new Set(['»', '•']);

export function verifyExtraction(result: ExtractionResult): VerificationReport {
  const { stats, records, warnings, diagnostics, seasonStartYear } = result;
  const checks: VerificationCheck[] = [];
  const check = (name: string, passed: boolean, detail: string): void => {
    checks.push({ name, passed, detail });
  };

  // 1. Every "»" line on listing pages is accounted for (raw count vs parser outcome).
  const raw = countBullets(diagnostics.areaPages);
  const b = stats.bullets;
  const handled = b.hunts + b.noSeason + b.unparsed + b.nonHuntSections + b.outsideArea;
  check(
    'Every » hunt line accounted for',
    raw === handled && b.outsideArea === 0,
    `raw ${raw}; hunts ${b.hunts}, no-season ${b.noSeason}, unparsed ${b.unparsed}, notes/directions ${b.nonHuntSections}, outside an area ${b.outsideArea}`,
  );

  // 2. Nothing left unresolved by the parser or the LLM.
  const unresolved = warnings.filter((w) => w.startsWith('Unresolved') || w.startsWith('LLM gap filling failed'));
  check(
    'No unresolved listings',
    unresolved.length === 0,
    unresolved.length === 0 ? 'none' : unresolved.slice(0, 5).join(' | '),
  );

  // 3. Coverage of every area header and property-index entry.
  const { coverage } = stats;
  check(
    'Every area covered',
    coverage.missing.length === 0,
    `${coverage.coveredAreas}/${coverage.expectedAreas}${coverage.missing.length > 0 ? `; missing: ${coverage.missing.join(', ')}` : ''}`,
  );

  // 4. Statewide tables yielded the core species.
  const statewideAnimals = new Set(
    records.filter((r) => r.location_type === 'Statewide' || r.location_type === 'County Zone').map((r) => r.animal),
  );
  const absent = REQUIRED_STATEWIDE.filter((a) => !statewideAnimals.has(a));
  check(
    'Statewide seasons found',
    absent.length === 0,
    `${stats.statewideTables} tables; ${absent.length === 0 ? 'all core species present' : `missing: ${absent.join(', ')}`}`,
  );

  // 5. Every "State Season" listing borrowed real dates.
  const unresolvedStateSeasons = warnings.filter((w) => w.startsWith('No statewide season found'));
  check(
    'State seasons resolved',
    unresolvedStateSeasons.length === 0,
    unresolvedStateSeasons.length === 0 ? 'all resolved' : unresolvedStateSeasons.slice(0, 5).join(' | '),
  );

  // 6. Dates are ordered and inside the July–June season.
  const badDates = records.filter((r) => !datesValid(r, seasonStartYear));
  check(
    'Dates within season and ordered',
    badDates.length === 0,
    badDates.length === 0
      ? `${records.length} rows checked`
      : badDates
          .slice(0, 5)
          .map((r) => `${r.location_name} ${r.animal} ${r.start_date ?? ''}..${r.end_date ?? ''}`)
          .join(' | '),
  );

  const areas = summarizeAreas(result);
  return { passed: checks.every((c) => c.passed), checks, areas };
}

/**
 * Counts line-leading "»"/"•" bullets in page bodies (header/footer bands excluded).
 * A bullet with text just before it on the same baseline is a separator
 * ("100 acres • 229.426.5267"), not a list bullet.
 */
export function countBullets(pages: readonly PageText[]): number {
  let count = 0;
  for (const page of pages) {
    const top = page.height * (1 - DEFAULT_LAYOUT_OPTIONS.headerBand);
    const bottom = page.height * DEFAULT_LAYOUT_OPTIONS.footerBand;
    const items = uprightItems(page.items);
    const isSeparator = (b: TextItem): boolean =>
      items.some(
        (o) =>
          o !== b &&
          o.str.trim() !== '' &&
          Math.abs(o.y - b.y) < 1.5 &&
          b.x - (o.x + o.width) >= -1 &&
          b.x - (o.x + o.width) < SEPARATOR_GAP,
      );
    count += items.filter((i) => BULLETS.has(i.str.trim()) && i.y < top && i.y > bottom && !isSeparator(i)).length;
  }
  return count;
}

/** Max whitespace (pt) between preceding text and a separator bullet. */
const SEPARATOR_GAP = 4;

function datesValid(r: HuntRecord, seasonStartYear: number): boolean {
  if (r.start_date === null || r.end_date === null) return r.start_date === r.end_date;
  const min = `${seasonStartYear}-07-01`;
  const max = `${seasonStartYear + 1}-06-30`;
  return r.start_date <= r.end_date && r.start_date >= min && r.end_date <= max;
}

function summarizeAreas(result: ExtractionResult): AreaSummary[] {
  return result.diagnostics.areas.map((a) => {
    // Rows are named after the area, optionally with a sub-area suffix ("… (Butler Island)").
    const rows = result.records.filter(
      (r) => r.location_name === a.name || r.location_name.startsWith(a.name + ' ('),
    ).length;
    return {
      name: a.name,
      type: a.type,
      pages: a.pages.join(', '),
      rows,
      status: rows > 0 ? 'ok' : a.noHuntsReason ? 'no hunts this year' : 'MISSING',
    };
  });
}
