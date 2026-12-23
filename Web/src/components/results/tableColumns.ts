/** Which of the desktop table's optional columns a page of hunts needs. Pure. */
import type { HuntDto } from '../../api/client';
import type { SortKey } from '../../search/schema';

/** The columns that show only when they tell the hunts on the page apart. */
export interface DataColumns {
  readonly animal: boolean;
  readonly showRut: boolean;
  readonly hunters: boolean;
  readonly harvest: boolean;
  readonly success: boolean;
  readonly avg: boolean;
  readonly bestBuck: boolean;
}

type DataFields = Pick<
  HuntDto,
  'animal' | 'rut' | 'last_hunters' | 'last_harvest' | 'last_success' | 'avg_success' | 'antlers'
>;

/**
 * The optional columns worth showing: Animal when the page has more than one animal, a data column
 * when a hunt on the page has a value for it, and always the one the table is sorted by (so a
 * sorted column never vanishes). The Rut column also needs `showRut` (public land).
 */
export function dataColumns(
  hunts: readonly DataFields[],
  showRut: boolean,
  sortedBy: SortKey | undefined,
): DataColumns {
  const any = (key: SortKey, value: (h: DataFields) => unknown): boolean =>
    sortedBy === key || hunts.some((h) => value(h) !== null);
  return {
    animal: sortedBy === 'animal' || new Set(hunts.map((h) => h.animal)).size > 1,
    showRut: showRut && any('rut', (h) => h.rut),
    hunters: any('last_hunters', (h) => h.last_hunters),
    harvest: any('last_harvest', (h) => h.last_harvest),
    success: any('last_success', (h) => h.last_success),
    avg: any('avg_success', (h) => h.avg_success),
    bestBuck: any('antlers', (h) => h.antlers),
  };
}
