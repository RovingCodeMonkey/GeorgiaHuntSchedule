/** Wording for the admin Data sources pages (pure). */
import type {
  BadgeKind,
  CellValue,
  DataLoadSummary,
  DataSourceSummary,
  LoadOrigin,
  LoadStatus,
  RowChange,
} from '@ga-hunts/api/rpc';

export const ORIGIN_LABELS: Readonly<Record<LoadOrigin, string>> = {
  fetch: 'Fetched',
  upload: 'Uploaded',
  form: 'Typed',
  seed: 'Seed file',
  restore: 'Restored',
  auto: 'Checked automatically',
};

export const STATUS_BADGES: Readonly<Record<LoadStatus, { readonly label: string; readonly color: string }>> = {
  staged: { label: 'Waiting for review', color: 'blue' },
  applied: { label: 'Applied', color: 'green' },
  superseded: { label: 'Replaced', color: 'gray' },
  discarded: { label: 'Discarded', color: 'gray' },
};

/** A source's state badge colour (always beside its words). */
export const BADGE_COLORS: Readonly<Record<BadgeKind, string>> = {
  clash: 'orange',
  review: 'blue',
  failing: 'red',
  attention: 'orange',
  expected: 'yellow',
  current: 'green',
  unchecked: 'gray',
};

/** Sources with loads waiting for review: the count beside "Data sources" in the admin menu. */
export function sourcesToReview(sources: readonly Pick<DataSourceSummary, 'badge'>[]): number {
  return sources.filter((s) => s.badge.kind === 'review' || s.badge.kind === 'clash').length;
}

/** What "Check now" found, in one sentence for a toast. */
export function checkResultText(report: { readonly outcome: string; readonly message: string }): string {
  return report.outcome === 'failed' ? `The check failed: ${report.message}` : report.message;
}

type SeasonUnit = DataSourceSummary['seasonUnit'];

/** "2025–26" (a hunt year), "Spring 2026" (a spring source: the spring after the year begins), or "All". */
export function seasonLabel(season: number | null, unit: SeasonUnit = 'hunt-year'): string {
  if (season === null) return 'All';
  if (unit === 'spring') return `Spring ${String(season + 1)}`;
  return `${String(season)}–${String((season + 1) % 100).padStart(2, '0')}`;
}

/** "2019–25 (7 seasons)", "2025–26", "Springs 2022–26 (5)", "Spring 2026", or "None yet". */
export function seasonsHeld(seasons: readonly number[], unit: SeasonUnit = 'hunt-year'): string {
  const first = seasons[0];
  const last = seasons[seasons.length - 1];
  if (first === undefined || last === undefined) return 'None yet';
  if (first === last) return seasonLabel(first, unit);
  if (unit === 'spring') {
    return `Springs ${String(first + 1)}–${String((last + 1) % 100).padStart(2, '0')} (${String(seasons.length)})`;
  }
  return `${String(first)}–${String((last + 1) % 100).padStart(2, '0')} (${String(seasons.length)} seasons)`;
}

/**
 * The hunt year whose figures are most likely published. Hunt years: DNR posts a season's check-ins
 * after it closes in January, so from February on it is last calendar year's season. Springs: Game
 * Check's figures are final once the season ends in May, so from June on it is this year's spring
 * (which belongs to the hunt year before).
 */
export function latestCompletedSeason(today: Date, unit: SeasonUnit = 'hunt-year'): number {
  if (unit === 'spring') return today.getMonth() >= 5 ? today.getFullYear() - 1 : today.getFullYear() - 2;
  return today.getMonth() >= 1 ? today.getFullYear() - 1 : today.getFullYear() - 2;
}

/** "+3 · ~2 · −1 · 40 same" for a load's counts. */
export function countsLabel(counts: DataLoadSummary['counts']): string {
  return `+${String(counts.added)} · ~${String(counts.changed)} · −${String(counts.removed)} · ${String(counts.unchanged)} same`;
}

/** Who and how: "Fetched by staff@example.org", "Seed file". */
export function originLabel(load: Pick<DataLoadSummary, 'origin' | 'createdByLabel'>): string {
  const how = ORIGIN_LABELS[load.origin];
  return load.createdByLabel && load.origin !== 'seed' ? `${how} by ${load.createdByLabel}` : how;
}

/** The cell names of a preview's changed rows, in first-seen order. */
export function changeColumns(changes: readonly RowChange[]): string[] {
  const columns: string[] = [];
  for (const change of changes) {
    for (const key of Object.keys(change.after ?? change.before ?? {})) if (!columns.includes(key)) columns.push(key);
  }
  return columns;
}

export function cellText(value: CellValue | undefined): string {
  if (value === undefined || value === null) return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
}

/** True when a changed row's cell differs before and after. */
export function cellChanged(change: RowChange, column: string): boolean {
  return change.kind === 'changed' && (change.before?.[column] ?? null) !== (change.after?.[column] ?? null);
}
