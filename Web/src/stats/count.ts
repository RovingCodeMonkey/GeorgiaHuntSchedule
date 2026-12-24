/**
 * The site's way to count a visit (`track.ts` sends it, `names.ts` and `picked.ts` name it). Those load after the page, and
 * only where counting is on: hunters open the site on weak signal, and never wait for a count. A failure is ignored.
 */
import type * as Counter from './counter';

type Counting = typeof Counter;

/** undefined: not known yet. null: the site counts nothing. */
let address: string | null | undefined;
let arrival: readonly [address: string, referrer: string] | undefined;
let loading: Promise<Counting> | undefined;

function withCounter(use: (counter: Counting) => void): void {
  if (address === null) return;
  loading ??= import('./counter').then((counter) => {
    if (arrival) counter.noteArrival(...arrival);
    return counter;
  });
  loading.then(use).catch(() => {
    // The next count tries again.
    loading = undefined;
  });
}

/** Keeps where the visit came from. Call once at start-up, before the router tidies the address. */
export function keepArrival(): void {
  arrival = [window.location.href, document.referrer];
}

/** Sets the counter's address once the filter options bring it (`useStatsUrl`). */
export function setCounter(url: string | null): void {
  address = url;
  withCounter((counter) => {
    counter.setCounter(url);
  });
}

/** Counts a public page, by its own address without a query (`useCountPage`). */
export function countPage(path: string): void {
  withCounter((counter) => {
    counter.countPage(path);
  });
}

/** Counts features or actions by their fixed names: `countUse((names) => names.ACTIONS.share)`. */
export function countUse(name: (names: Counting) => string | readonly string[] | null): void {
  withCounter((counter) => {
    const named = name(counter);
    for (const one of typeof named === 'string' ? [named] : (named ?? [])) counter.countUse(one);
  });
}

/** For tests: a fresh visit. */
export function forgetCounter(): void {
  address = undefined;
  arrival = undefined;
  loading = undefined;
}
