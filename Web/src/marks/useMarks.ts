/**
 * The signed-in user's marks and "Show hunts" choice: queries, optimistic writes, and dropping
 * them when the user changes. Signed out, there are no marks and the choice is All.
 */
import { notifications } from '@mantine/notifications';
import { useQuery, useQueryClient, type Query, type QueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { api, ApiError, unwrap, type AnimalIconKey, type HuntDto } from '../api/client';
import { meQuery, useMe, type MeResponse } from '../auth/session';
import { dropFriendQueries, HUNT_INVITES_KEY } from '../friends/useFriends';
import {
  markDays,
  markedParam,
  marksById,
  type MarkDays,
  type HuntFilterChoice,
  type HuntMark,
  type HuntMarkDto,
  type MarkedFilter,
} from './marks';

export const MARKS_KEY = ['marks'] as const;

const NO_MARKS: readonly HuntMarkDto[] = [];

/** The user's marks (empty while signed out or loading). */
export function useMyMarks(): UseQueryResult<readonly HuntMarkDto[]> & { readonly marks: readonly HuntMarkDto[] } {
  const signedIn = Boolean(useMe().data?.user);
  const query = useQuery({
    queryKey: MARKS_KEY,
    queryFn: async () => (await unwrap(api.me.marks.$get())).marks,
    enabled: signedIn,
    staleTime: 60_000,
  });
  return Object.assign(query, { marks: signedIn ? (query.data ?? NO_MARKS) : NO_MARKS });
}

const lookups = new WeakMap<readonly HuntMarkDto[], ReadonlyMap<number, HuntMarkDto>>();

/** One lookup per marks list, shared by every card and row that shows it. */
function lookupOf(marks: readonly HuntMarkDto[]): ReadonlyMap<number, HuntMarkDto> {
  let found = lookups.get(marks);
  if (!found) {
    found = marksById(marks);
    lookups.set(marks, found);
  }
  return found;
}

export interface MarkLookup {
  /** Whether marking is possible (a user is signed in). */
  readonly canMark: boolean;
  readonly statusOf: (huntId: number) => HuntMark | null;
  /** The whole mark (status and days), or null when unmarked. */
  readonly markOf: (huntId: number) => HuntMarkDto | null;
}

/** The user's mark per hunt, for cards, rows and table cells. */
export function useMarkLookup(): MarkLookup {
  const { marks } = useMyMarks();
  const canMark = Boolean(useMe().data?.user);
  const byId = lookupOf(marks);
  return useMemo(
    () => ({
      canMark,
      statusOf: (id: number) => byId.get(id)?.status ?? null,
      markOf: (id: number) => byId.get(id) ?? null,
    }),
    [canMark, byId],
  );
}

/** The "Show hunts" choice saved on the account; All when signed out. */
export function useHuntFilter(): HuntFilterChoice {
  return useMe().data?.user?.hunt_filter ?? 'all';
}

/** The search parameter for the user's choice (absent for All or signed out). */
export function useMarkedParam(): MarkedFilter | undefined {
  return markedParam(useHuntFilter());
}

/** Re-reads the user's marks and every search sent with `marked` (a mark changed elsewhere, e.g. an accepted invite). */
export function refreshMarks(queryClient: QueryClient): Promise<unknown> {
  return Promise.all([queryClient.invalidateQueries({ queryKey: MARKS_KEY }), refreshMarkedSearches(queryClient)]);
}

/** Searches that depend on marks: re-read after a mark changes while the filter is on. */
function refreshMarkedSearches(queryClient: QueryClient): Promise<unknown> {
  return queryClient.invalidateQueries({ predicate: hasMarkedBody });
}

/** Queries fetched for one user: their marks and every search sent with `marked`. */
function hasMarkedBody(query: Query): boolean {
  return query.queryKey.some((part) => typeof part === 'object' && part !== null && 'marked' in part);
}

/**
 * Searches sorted by `recommended`: the API boosts the signed-in user's marked hunts, so the order is
 * theirs. Not re-read after a mark write (a card jumping away under the thumb is worse than an order
 * a few minutes behind), only dropped when the user changes.
 */
function hasRecommendedBody(query: Query): boolean {
  return query.queryKey.some(
    (part) =>
      typeof part === 'object' &&
      part !== null &&
      'sort' in part &&
      Array.isArray(part.sort) &&
      part.sort.some((s) => s === 'recommended' || s === '-recommended'),
  );
}

/** Drops the user's marks, marked and recommended searches, and friends (sign-out, or another user signing in). */
export function dropPersonalQueries(queryClient: QueryClient): void {
  queryClient.removeQueries({ queryKey: MARKS_KEY });
  queryClient.removeQueries({ predicate: (q) => hasMarkedBody(q) || hasRecommendedBody(q) });
  dropFriendQueries(queryClient);
}

/**
 * Marks a hunt (or clears it with null), at once on screen; a failure puts it back and says so.
 * `days` sets the days the mark covers (null: the whole hunt); left out, the mark keeps its days.
 */
export function useSetMark(): (hunt: HuntDto, status: HuntMark | null, days?: MarkDays | null) => Promise<void> {
  const setMarks = useSetMarks();
  return useCallback((hunt, status, days) => setMarks([hunt], status, days), [setMarks]);
}

/**
 * Marks several hunts alike (a cluster card's Mark button), at once on screen. The requests go side
 * by side; any failure re-reads the marks (some may have saved) and shows one message.
 */
export function useSetMarks(): (
  hunts: readonly HuntDto[],
  status: HuntMark | null,
  days?: MarkDays | null,
) => Promise<void> {
  const queryClient = useQueryClient();
  const filterOn = useHuntFilter() !== 'all';
  return useCallback(
    async (hunts, status, days) => {
      await queryClient.cancelQueries({ queryKey: MARKS_KEY });
      const before = queryClient.getQueryData<readonly HuntMarkDto[]>(MARKS_KEY);
      const ids = new Set(hunts.map((h) => h.id));
      const previous = new Map((before ?? []).filter((m) => ids.has(m.hunt_id)).map((m) => [m.hunt_id, m]));
      const others = (before ?? []).filter((m) => !ids.has(m.hunt_id));
      const optimistic =
        status === null
          ? []
          : hunts.map((h) =>
              optimisticMark(
                h,
                status,
                days === undefined ? markDays(previous.get(h.id) ?? null) : days,
                previous.get(h.id)?.icon,
              ),
            );
      queryClient.setQueryData<readonly HuntMarkDto[]>(MARKS_KEY, [...optimistic, ...others]);
      try {
        const saved = await Promise.all(
          hunts.map(async (hunt) => {
            const param = { huntId: String(hunt.id) };
            if (status === null) {
              await unwrap(api.me.marks[':huntId'].$delete({ param }));
              return null;
            }
            const json = days === undefined ? { status } : { status, days: days ? [...days] : null };
            return unwrap(api.me.marks[':huntId'].$put({ param, json }));
          }),
        );
        const stored = saved.filter((m): m is HuntMarkDto => m !== null);
        queryClient.setQueryData<readonly HuntMarkDto[]>(MARKS_KEY, (now) => [
          ...stored,
          ...(now ?? []).filter((m) => !ids.has(m.hunt_id)),
        ]);
        if (filterOn) await refreshMarkedSearches(queryClient);
        // No longer going: the server withdrew the user's pending invites to these hunts.
        if (status !== 'going' && [...previous.values()].some((m) => m.status === 'going')) {
          await queryClient.invalidateQueries({ queryKey: HUNT_INVITES_KEY });
        }
      } catch (err) {
        queryClient.setQueryData(MARKS_KEY, before);
        if (hunts.length > 1) void queryClient.invalidateQueries({ queryKey: MARKS_KEY });
        notifications.show({ color: 'red', message: errorText(err, 'Could not save your mark. Try again.') });
      }
    },
    [queryClient, filterOn],
  );
}

/** Saves the "Show hunts" choice on the account, at once on screen; a failure puts it back. */
export function useSetHuntFilter(): (filter: HuntFilterChoice) => Promise<void> {
  const queryClient = useQueryClient();
  return useCallback(
    async (filter) => {
      const before = queryClient.getQueryData<MeResponse>(meQuery.queryKey);
      const user = before?.user;
      if (!before || !user) return;
      queryClient.setQueryData<MeResponse>(meQuery.queryKey, { ...before, user: { ...user, hunt_filter: filter } });
      try {
        await unwrap(api.me.settings.$put({ json: { hunt_filter: filter } }));
      } catch (err) {
        queryClient.setQueryData(meQuery.queryKey, before);
        notifications.show({ color: 'red', message: errorText(err, 'Could not save that choice. Try again.') });
      }
    },
    [queryClient],
  );
}

/** Drops the previous user's marks and marked searches whenever the signed-in user changes. */
export function useMarksOwner(): void {
  const queryClient = useQueryClient();
  const me = useMe().data;
  // Unknown while /api/me loads: not "signed out". Reading it as signed out made the user's first
  // answer look like a change, which dropped the marked searches just started and left them pending.
  const userId = me === undefined ? undefined : (me.user?.id ?? null);
  const previous = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (userId === undefined) return;
    if (previous.current !== undefined && previous.current !== userId) dropPersonalQueries(queryClient);
    previous.current = userId;
  }, [queryClient, userId]);
}

/** The mark as the server will return it; a new mark's icon is the default until the reply (milliseconds later). */
function optimisticMark(
  hunt: HuntDto,
  status: HuntMark,
  days: MarkDays | null,
  icon: AnimalIconKey = 'paw',
): HuntMarkDto {
  return {
    hunt_id: hunt.id,
    status,
    days,
    updated_at: new Date().toISOString(),
    season_start_year: hunt.season_start_year,
    public_land_id: hunt.public_land_id,
    location_type: hunt.location_type,
    location_name: hunt.location_name,
    animal: hunt.animal,
    icon,
    weapon_type: hunt.weapon_type,
    start_date: hunt.start_date,
    end_date: hunt.end_date,
  };
}

/** Our own plain messages for a lost connection or the marks cap; a fixed sentence otherwise. */
function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError && (err.code === 'NETWORK' || err.code === 'CONFLICT') ? err.message : fallback;
}
