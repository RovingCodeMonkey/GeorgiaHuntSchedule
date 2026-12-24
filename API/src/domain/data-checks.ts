/**
 * The daily check for new data at each source (admin data-sources plan, section 6). Each source has
 * cheap, conditional probes (an ArcGIS layer's last edit, a web page's ETag and text); a probe that
 * moved leads to a download, and a load is staged (origin `auto`) only when what was downloaded
 * differs from what is applied. Nothing is applied without staff. A source's check state is one row
 * in `source_checks` (housekeeping, updated in place). No I/O here.
 */
import type { SourceKey } from './data-sources.js';

/** What one probe remembers between checks. */
export interface ProbeState {
  readonly etag: string | null;
  readonly lastModified: string | null;
  /** ArcGIS `editingInfo.dataLastEditDate` (ms since the epoch). */
  readonly dataLastEdit: number | null;
  /** SHA-256 of what the probe compares (a page's main text). */
  readonly contentSha256: string | null;
}

export const EMPTY_PROBE: ProbeState = { etag: null, lastModified: null, dataLastEdit: null, contentSha256: null };

/** A source's check state. */
export interface SourceCheck {
  readonly sourceKey: SourceKey;
  /** Per probe ("layer", "page"): the adapter names them. */
  readonly probes: Readonly<Record<string, ProbeState>>;
  /** ISO times. */
  readonly checkedAt: string;
  /** When a probe last found the source changed. */
  readonly changedAt: string | null;
  readonly lastOkAt: string | null;
  /** Failed checks in a row (0 after a success). */
  readonly failures: number;
  readonly lastError: string | null;
  /** Something for staff to look at that the check couldn't stage (a page it couldn't read). */
  readonly note: string | null;
  /** When the source may be checked again (its cadence, or the back-off after failures). */
  readonly nextCheckAt: string;
}

/** After this many failures in a row the badge says the check is failing. */
export const FAILING_AFTER = 3;

/** Days to wait after the 1st, 2nd, 3rd and later failures in a row. */
export const CHECK_BACKOFF_DAYS = [1, 2, 4, 7] as const;

export function backoffDays(failures: number): number {
  const at = Math.min(Math.max(failures, 1), CHECK_BACKOFF_DAYS.length) - 1;
  return CHECK_BACKOFF_DAYS[at] ?? 7;
}

/** Requests one run may make (all sources together), unless `DATA_CHECK_MAX_REQUESTS` says otherwise. */
export const DEFAULT_CHECK_MAX_REQUESTS = 40;

/** Thrown when a run has used its request budget: the run stops and carries on next time. */
export class CheckBudgetExceeded extends Error {
  constructor() {
    super('The check used its request budget; it carries on next time');
    this.name = 'CheckBudgetExceeded';
  }
}

/** What a conditional request for a web page found. */
export type PageProbe =
  | { readonly notModified: true }
  | {
      readonly notModified: false;
      readonly body: string;
      readonly etag: string | null;
      readonly lastModified: string | null;
    };

/** A file's headers (HEAD): what changes when the publisher replaces it. */
export type FileProbe =
  | { readonly notModified: true }
  | {
      readonly notModified: false;
      readonly etag: string | null;
      readonly lastModified: string | null;
      /** Content-Length, when sent. */
      readonly length: number | null;
    };

/** Per group: rows and sums of the fields asked for (a cheap fingerprint of a season). */
export interface GroupFigures {
  readonly count: number;
  readonly sums: Readonly<Record<string, number>>;
}

/** Polite requests to the sources (one at a time, per-host rate limits, retries). Port; `infra/` has the HTTP one. */
export interface SourceProbes {
  /** An ArcGIS layer's `editingInfo.dataLastEditDate` (ms), or null when it doesn't say. */
  layerEdited(layerUrl: string): Promise<number | null>;
  /** Rows per value of `groupBy`, with sums of `sumFields` (one statistics query). */
  groupFigures(layerUrl: string, groupBy: string, sumFields: readonly string[]): Promise<Map<string, GroupFigures>>;
  /** A page, asked with If-None-Match / If-Modified-Since from the last visit. */
  page(url: string, previous: ProbeState): Promise<PageProbe>;
  /** A file's headers only (HEAD, conditional): for PDFs too large to fetch every time. */
  file(url: string, previous: ProbeState): Promise<FileProbe>;
  /**
   * A page answered to a form POST (the Deer Registry's list), as text; not conditional. Absent on
   * probes that can't send one.
   */
  postForm?(url: string, fields: Readonly<Record<string, string>>): Promise<string>;
}

export type CheckOutcome = 'unchanged' | 'changed' | 'staged' | 'failed' | 'skipped' | 'budget';

/** One source's result in a run. */
export interface CheckReport {
  readonly sourceKey: SourceKey;
  readonly outcome: CheckOutcome;
  /** Loads staged by this run. */
  readonly staged: readonly number[];
  /** What happened, for a person ("No change since Dec 4"). */
  readonly message: string;
}

export type BadgeKind = 'clash' | 'review' | 'failing' | 'attention' | 'expected' | 'current' | 'unchecked';

/** A source's state on the Data sources page. */
export interface SourceBadge {
  readonly kind: BadgeKind;
  readonly label: string;
  readonly detail: string | null;
}

/**
 * A source's badge, most urgent first: clashes staff must settle, loads waiting for review, a failing check, a change the check
 * couldn't stage, data the usual calendar says is due, then up to date (checked) or not checked.
 */
export function sourceBadge(input: {
  /** Staged loads waiting. */
  readonly staged: number;
  /** Clashes without an answer in the newest load that has any (trophy antlers; 0 otherwise). */
  readonly openClashes?: number;
  readonly check: SourceCheck | null;
  /** The adapter's "usually published by now" sentence, or null. */
  readonly expected: string | null;
  /** Whether this server checks the source. */
  readonly checked: boolean;
}): SourceBadge {
  const { check, openClashes = 0 } = input;
  if (openClashes > 0) {
    return {
      kind: 'clash',
      label: openClashes === 1 ? '1 clash' : `${String(openClashes)} clashes`,
      detail: 'Choose which scores to use',
    };
  }
  if (input.staged > 0) {
    return {
      kind: 'review',
      label: input.staged === 1 ? '1 to review' : `${String(input.staged)} to review`,
      detail: null,
    };
  }
  if (check && check.failures >= FAILING_AFTER) {
    const since = check.lastOkAt === null ? 'never worked' : `last worked ${check.lastOkAt.slice(0, 10)}`;
    return { kind: 'failing', label: 'Check failing', detail: `${check.lastError ?? 'Unknown error'} (${since})` };
  }
  if (check?.note) return { kind: 'attention', label: 'Look at the source', detail: check.note };
  if (input.expected !== null) return { kind: 'expected', label: 'Expected', detail: input.expected };
  if (check?.lastOkAt) return { kind: 'current', label: 'Up to date', detail: null };
  return {
    kind: 'unchecked',
    label: 'Not checked',
    detail: input.checked ? 'Not checked yet' : 'This server doesn’t check this source',
  };
}

/** The hours (America/New_York) the daily run starts in: a random minute between 2 and 5 AM. */
export const CHECK_WINDOW = { fromHour: 2, toHour: 5 } as const;

const TIME_ZONE = 'America/New_York';

/** The next daily run (`CHECK_WINDOW`). */
export const nextCheckTime = (now: Date, random: () => number): Date => nextTimeInWindow(now, random, CHECK_WINDOW);

/** A random minute between two hours (Georgia time) today, or tomorrow when today's window has started. */
export function nextTimeInWindow(
  now: Date,
  random: () => number,
  window: { readonly fromHour: number; readonly toHour: number },
): Date {
  const minutes = window.fromHour * 60 + Math.floor(random() * (window.toHour - window.fromHour) * 60);
  const today = localDate(now);
  const atToday = zonedTime(today, minutes);
  const windowStart = zonedTime(today, window.fromHour * 60);
  if (now.getTime() < windowStart.getTime()) return atToday;
  return zonedTime(addDays(today, 1), minutes);
}

/** The local calendar date in Georgia (YYYY-MM-DD). */
function localDate(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(at);
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The instant a Georgia wall-clock time (minutes after midnight) falls at on that day. */
function zonedTime(day: string, minutes: number): Date {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const wall = Date.UTC(y, m - 1, d, Math.floor(minutes / 60), minutes % 60);
  // Two passes settle the offset across a DST change.
  let guess = wall - offsetMs(new Date(wall));
  guess = wall - offsetMs(new Date(guess));
  return new Date(guess);
}

/** Georgia's offset from UTC at an instant (negative: behind). */
function offsetMs(at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const part = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second'));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}
