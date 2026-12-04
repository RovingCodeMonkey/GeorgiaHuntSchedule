/** URL state helpers shared by every page that keeps filters in the URL. Pure. */

/** Drops undefined values and empty lists so URLs stay short and readable. */
export function compactSearch<T extends object>(state: T): T {
  // Object.fromEntries loses the key types; the result has a subset of `state`'s keys, all optional in T.
  return Object.fromEntries(
    Object.entries(state).filter(([, value]) => value !== undefined && !(Array.isArray(value) && value.length === 0)),
  ) as T;
}

/**
 * The URL after a change: the patch merged in, back to page 1 unless the patch gives a page, and
 * compacted.
 */
export function withPatch<T extends { readonly page?: number }>(prev: T, patch: Partial<T>): T {
  return compactSearch({ ...prev, page: undefined, ...patch });
}
