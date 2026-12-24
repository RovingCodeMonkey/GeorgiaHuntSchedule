/**
 * The site's way to count a visit (`track.ts` sends it, `names.ts` and `picked.ts` name it). Those load after the page, and
 * only where counting is on: hunters open the site on weak signal, and never wait for a count. A failure is ignored.
 */
import type * as Counter from './counter';

type Counting = typeof Counter;

/** Counts kept at most, while there is nothing to give them to. */
const MAX_WAITING = 50;

/** undefined: not known yet. null: the site counts nothing. */
let address: string | null | undefined;
let arrival: readonly [address: string, referrer: string] | undefined;
let loading: Promise<Counting> | undefined;
let waiting: ((counter: Counting) => void)[] = [];

function withCounter(use: (counter: Counting) => void): void {
  if (address === null || waiting.length >= MAX_WAITING) return;
  waiting.push(use);
  flush();
}

/** Loads the counting code when there is a counter and something to count. After a failed load, the next count tries again. */
function flush(): void {
  if (typeof address !== 'string' || waiting.length === 0) return;
  const url = address;
  loading ??= import('./counter').then((counter) => {
    if (arrival) counter.noteArrival(...arrival);
    counter.setCounter(url);
    return counter;
  });
  loading.then(
    (counter) => {
      for (const use of waiting.splice(0)) use(counter);
    },
    () => {
      loading = undefined;
    },
  );
}

/** Keeps where the visit came from. Call once at start-up, before the router tidies the address. */
export function keepArrival(): void {
  arrival = [window.location.href, document.referrer];
}

/** Sets the counter's address once the filter options bring it (`useStatsUrl`). */
export function setCounter(url: string | null): void {
  address = url;
  if (url === null) waiting = [];
  flush();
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
  waiting = [];
}
