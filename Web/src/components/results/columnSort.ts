/** The column's sort: this direction when it is the (first) sort key, else null. */
export type ColumnSort = 'ascending' | 'descending' | null;

/** `SortableTh`'s `sorted` for a column: its direction when `key` is the sort key, else null. Pure. */
export function columnSort<K>(sortKey: K | undefined, descending: boolean, key: K): ColumnSort {
  if (sortKey !== key) return null;
  return descending ? 'descending' : 'ascending';
}
