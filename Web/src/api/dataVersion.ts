/**
 * The version of the public data (`X-Data-Version`, a random token on every API answer). Public answers are kept until
 * it changes, so this is what tells the page that its copies are old. The version the copies belong to is saved with
 * them (`app/savedCopy.tsx`), never apart from them, so the two can't disagree after a restart or without storage.
 */

/** At most one round of asking again in this time: a long import gives the data a new version every few seconds. */
export const ROUND_GAP_MS = 10_000;

/** What the public answers held by this page were checked against, or null before the first answer. */
let checked: string | null = null;
/** The newest version heard, and the number of the request that brought it. */
let newest: { readonly version: string; readonly request: number } | null = null;
let requests = 0;
let lastRound = -Infinity;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

/** A number for a request about to be sent: answers don't always arrive in the order they were asked for. */
export function nextRequest(): number {
  return ++requests;
}

/** The version to save beside a copy of the public answers. */
export function checkedVersion(): string | null {
  return checked;
}

/** Answers restored from a saved copy belong to this version ("" when the copy doesn't say). */
export function startFromVersion(version: string | null): void {
  checked = version ?? '';
  // An answer may have come before the copy was read, with news about it.
  newest ??= { version: checked, request: 0 };
  askAgainIfOther(newest.version);
}

/** Takes the version of an answer that has arrived. */
export function heardVersion(version: string | null, request: number): void {
  if (version === null) return;
  if (newest === null || request > newest.request) newest = { version, request };
  checked ??= version;
  // An older request may bring an older version: its own answer, now in the cache, is the one that is out of date.
  askAgainIfOther(version);
}

function askAgainIfOther(version: string): void {
  if (version !== checked) timer ??= setTimeout(askAgain, Math.max(0, lastRound + ROUND_GAP_MS - Date.now()));
}

/** Runs `listener` when the public answers held here may be out of date. Returns the way to stop. */
export function onOutdated(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function askAgain(): void {
  timer = undefined;
  lastRound = Date.now();
  if (newest) checked = newest.version;
  for (const listener of listeners) listener();
}

/** For tests: as on a first visit. */
export function forgetVersion(): void {
  clearTimeout(timer);
  timer = undefined;
  checked = null;
  newest = null;
  lastRound = -Infinity;
}
