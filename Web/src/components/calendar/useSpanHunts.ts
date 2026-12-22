import type { UseQueryResult } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import type { CalendarSpanDto, HuntDto, HuntSearchResponse } from '../../api/client';
import { useHuntSearch } from '../../api/queries';
import { spanHuntsBody } from '../../calendar/spans';
import type { MarkView } from '../../marks/marks';
import type { ApiSearchBody } from '../../search/request';

/** Hunts per page, and per "Show 10 more". */
export const SPAN_PAGE = 10;
/** The user's own marked hunts on one bar asked for at once (a bar rarely holds more than a few). */
const OWN_LIMIT = 50;
/** The marks put first. */
const OWN_MARKS: readonly MarkView[] = ['going', 'interested'];

/**
 * Which of the user's marks to put first on a bar: Going and Interested, or, when the search keeps only
 * some marks ("My marks" isn't every hunt), only those of the two it keeps; null for none.
 */
export function ownMarksFor(body: Pick<ApiSearchBody, 'marks'>): readonly MarkView[] | null {
  const own = body.marks ? OWN_MARKS.filter((m) => body.marks?.includes(m)) : OWN_MARKS;
  return own.length > 0 ? own : null;
}

export interface SpanHunts {
  /** The bar's hunts loaded so far, the user's own first (once each), kept by the area filter. */
  readonly hunts: readonly HuntDto[];
  /** Hunt ids among `hunts` that are the user's own (put first). */
  readonly ownIds: ReadonlySet<number>;
  /** The main search (loading, error, offline, fetching more). */
  readonly result: UseQueryResult<HuntSearchResponse>;
  /** Whether the bar has hunts not loaded yet. */
  readonly more: boolean;
  readonly loadMore: () => void;
  readonly filter: string;
  readonly setFilter: (filter: string) => void;
}

/**
 * A bar's hunts, ten at a time, with an area filter over those loaded: the drawer's lists and the bars
 * opened in place share it. With `ownFirst` (the bar holds a hunt the user marked), a second search asks
 * for the user's Going and Interested hunts on the bar, which come first and leave the main list, so a
 * hunt the bar is ringed for shows even when it isn't among the first ten.
 */
export function useSpanHunts(body: ApiSearchBody | null, span: CalendarSpanDto, ownFirst: boolean): SpanHunts {
  const [limit, setLimit] = useState(SPAN_PAGE);
  const [filter, setFilter] = useState('');
  const huntsBody = useMemo(() => (body ? spanHuntsBody(body, span, limit) : null), [body, span, limit]);
  const ownBody = useMemo(() => {
    const own = body && ownFirst ? ownMarksFor(body) : null;
    return body && own ? { ...spanHuntsBody(body, span, OWN_LIMIT), marks: [...own] } : null;
  }, [body, span, ownFirst]);
  const result = useHuntSearch(huntsBody);
  const ownResult = useHuntSearch(ownBody);
  const data = result.data;
  const ownHunts = useMemo(() => (ownBody ? (ownResult.data?.hunts ?? []) : []), [ownBody, ownResult.data]);
  const ownIds = useMemo(() => new Set(ownHunts.map((h) => h.id)), [ownHunts]);
  const needle = filter.trim().toLowerCase();
  const hunts = useMemo(() => {
    const keep = (h: HuntDto): boolean => needle === '' || h.location_name.toLowerCase().includes(needle);
    return [...ownHunts, ...(data?.hunts ?? []).filter((h) => !ownIds.has(h.id))].filter(keep);
  }, [ownHunts, ownIds, data, needle]);
  const pageCount = data ? (data.clusters?.length ?? data.hunts.length) : 0;
  return {
    hunts,
    ownIds,
    result,
    more: data !== undefined && data.total > data.offset + pageCount,
    loadMore: () => {
      setLimit((n) => n + SPAN_PAGE);
    },
    filter,
    setFilter,
  };
}
