/**
 * The signed-in user's marks and "My marks" choice: queries, optimistic writes, and dropping them
 * when the user changes. Signed out, there are no marks and nothing is filtered.
 */
import { notifications } from '@mantine/notifications';
import {
  useIsRestoring,
  useQuery,
  useQueryClient,
  type Query,
  type QueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { api, errorText, unwrap, type AnimalIconKey } from '../api/client';
import { ME_KEY, samePageUser } from '../api/pageUser';
import { meQuery, patchMe, useMe, type MeResponse } from '../auth/session';
import { dropFriendQueries, HUNT_INVITES_KEY } from '../friends/useFriends';
import { resetCalendarFriends } from '../state/calendarFriends';
import { useUiStore } from '../state/ui';
import { dropTripPhotos } from '../trips/photoCache';
import { dropFreeDays } from './useFreeDays';
import { showIgnoredToast } from './ignoredToast';
import {
  DEFAULT_SHOW_MARKS,
  markDays,
  marksById,
  markVisible,
  sortShowMarks,
  visibilityChanged,
  type HuntMark,
  type HuntMarkDto,
  type MarkableHunt,
  type MarkDays,
  type MarkView,
} from './marks';

export const MARKS_KEY = ['marks'] as const;

export type ViewerScope = 'anon' | 'signed-in';

/**
 * Separates signed-out ('anon') from signed-in ('signed-in') search caches, preventing
 * personalized responses from persisting to IndexedDB while `/api/me` resolves or after sign-in.
 */
export function useViewerScope(): { readonly scope: ViewerScope; readonly ready: boolean } {
  const me = useMe();
  if (me.data?.user) return { scope: 'signed-in', ready: true };
  if (me.data !== undefined || me.fetchStatus === 'paused' || me.isError) {
    return { scope: 'anon', ready: true };
  }
  return { scope: 'anon', ready: false };
}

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

/** The "My marks" choice saved on the account; the default when signed out. */
export function useShowMarks(): readonly MarkView[] {
  return useMe().data?.user?.show_marks ?? DEFAULT_SHOW_MARKS;
}

/**
 * The search parameter `marks`: the user's choice whenever signed in (the default too, so Ignored
 * hunts stay hidden); absent signed out. Searches are POSTs, so this loses no HTTP cache.
 */
export function useMarksParam(): readonly MarkView[] | undefined {
  const signedIn = Boolean(useMe().data?.user);
  const show = useShowMarks();
  return signedIn ? show : undefined;
}

/** Re-reads the user's marks and every search sent with `marks` (a mark changed elsewhere, e.g. an accepted invite). */
export function refreshMarks(queryClient: QueryClient): Promise<unknown> {
  return Promise.all([queryClient.invalidateQueries({ queryKey: MARKS_KEY }), refreshMarkedSearches(queryClient)]);
}

/** Searches that depend on marks: re-read after a mark moves a hunt in or out of the choice. */
function refreshMarkedSearches(queryClient: QueryClient): Promise<unknown> {
  return queryClient.invalidateQueries({ predicate: hasMarkedBody });
}

/** Queries fetched for one user: their marks and every search sent with `marks`. */
export function hasMarkedBody(query: Query): boolean {
  return query.queryKey.some(isMarkedPart);
}

function isMarkedPart(part: unknown): boolean {
  return typeof part === 'object' && part !== null && 'marks' in part;
}

const BOOSTED_SORT = /^-?(recommended|trophy|trophy_success)$/;

/**
 * Searches sorted by `recommended` or a trophy sort: the API boosts the signed-in user's marked hunts, so the order is
 * theirs. Not re-read after a mark write (a card jumping away under the thumb is worse than an order
 * a few minutes behind), only dropped when the user changes.
 */
export function hasRecommendedBody(query: Query): boolean {
  return query.queryKey.some(isBoostedPart);
}

function isBoostedPart(part: unknown): boolean {
  return (
    typeof part === 'object' &&
    part !== null &&
    'sort' in part &&
    Array.isArray(part.sort) &&
    part.sort.some((s) => typeof s === 'string' && BOOSTED_SORT.test(s))
  );
}

/** Whether a search's answer depends on who asks: it carries `marks`, or a sort the user's marks raise. */
export function isPersonalBody(body: object): boolean {
  return isMarkedPart(body) || isBoostedPart(body);
}

/** Search cache entries explicitly scoped to anonymous viewers (safe for offline persistence). */
export function hasAnonScope(query: Query): boolean {
  return query.queryKey.includes('anon');
}

/** Search cache entries explicitly scoped to signed-in viewers (never persisted offline). */
export function hasSignedInScope(query: Query): boolean {
  return query.queryKey.includes('signed-in');
}

/** Search/location cache entries carrying device or shared `lat`/`lon` coordinates. */
function hasLocationBody(query: Query): boolean {
  return query.queryKey.some(
    (part) =>
      typeof part === 'object' &&
      part !== null &&
      (('lat' in part && part.lat !== undefined) || ('lon' in part && part.lon !== undefined)),
  );
}

/** Drops every search made from a place: the saved copy of public answers has the signed-out ones, with the place (rounded). */
export function dropLocationSearches(queryClient: QueryClient): void {
  queryClient.removeQueries({ predicate: hasLocationBody });
}

/** Drops the user's marks, free days, trips, admin/account caches, personal searches, and friends on sign-out or user switch. */
export function dropPersonalQueries(queryClient: QueryClient): void {
  queryClient.removeQueries({ queryKey: MARKS_KEY });
  dropFreeDays(queryClient);
  // The trips list, and all of each trip: its log, who follows it, and whose copies the phone has (`trips/useTrips.ts`, not
  // imported here: it stays out of the first download).
  queryClient.removeQueries({ queryKey: ['trips'] });
  queryClient.removeQueries({ queryKey: ['trip'] });
  queryClient.removeQueries({ queryKey: ['admin'] });
  queryClient.removeQueries({ queryKey: ['account'] });
  queryClient.removeQueries({
    predicate: (q) => hasMarkedBody(q) || hasSignedInScope(q) || (hasRecommendedBody(q) && !hasAnonScope(q)),
  });
  dropFriendQueries(queryClient);
  resetCalendarFriends();
}

/**
 * Marks a hunt (or clears it with null), at once on screen; a failure puts it back and says so.
 * `days` sets the days the mark covers (null: the whole hunt); left out, the mark keeps its days.
 * Resolves to whether it saved.
 */
export function useSetMark(): (
  hunt: MarkableHunt,
  status: HuntMark | null,
  days?: MarkDays | null,
) => Promise<boolean> {
  const setMarks = useSetMarks();
  return useCallback((hunt, status, days) => setMarks([hunt], status, days), [setMarks]);
}

/**
 * Marks several hunts alike (a cluster card's Mark button), at once on screen. The requests go side
 * by side; any failure re-reads the marks (some may have saved) and shows one message. Resolves to
 * whether every write saved.
 */
export function useSetMarks(): (
  hunts: readonly MarkableHunt[],
  status: HuntMark | null,
  days?: MarkDays | null,
) => Promise<boolean> {
  const queryClient = useQueryClient();
  const show = useShowMarks();
  return useCallback(
    (hunts, status, days) =>
      writeMarks(
        queryClient,
        show,
        hunts.map((hunt) => ({ hunt, status, days })),
        true,
      ),
    [queryClient, show],
  );
}

/** One hunt's new mark: `days` undefined keeps the mark's days, null means the whole hunt. */
interface MarkWrite {
  readonly hunt: MarkableHunt;
  readonly status: HuntMark | null;
  readonly days?: MarkDays | null | undefined;
}

/**
 * Writes marks optimistically, side by side. Searches are read again when a hunt moves in or out of
 * the "My marks" choice; ignoring hunts that the choice then hides offers Undo (`undoable`), which
 * writes the earlier marks back. Resolves to whether every write saved.
 */
async function writeMarks(
  queryClient: QueryClient,
  show: readonly MarkView[],
  writes: readonly MarkWrite[],
  undoable: boolean,
): Promise<boolean> {
  const stillTheirs = samePageUser();
  await queryClient.cancelQueries({ queryKey: MARKS_KEY });
  if (!stillTheirs()) return false;
  const before = queryClient.getQueryData<readonly HuntMarkDto[]>(MARKS_KEY);
  const ids = new Set(writes.map((w) => w.hunt.id));
  const previous = new Map((before ?? []).filter((m) => ids.has(m.hunt_id)).map((m) => [m.hunt_id, m]));
  const others = (before ?? []).filter((m) => !ids.has(m.hunt_id));
  // Ignored always covers the whole hunt.
  const daysOf = (w: MarkWrite): MarkDays | null | undefined => (w.status === 'ignored' ? undefined : w.days);
  const optimistic = writes.flatMap((w) => {
    if (w.status === null) return [];
    const days = daysOf(w);
    const kept = w.status === 'ignored' ? null : markDays(previous.get(w.hunt.id) ?? null);
    return [optimisticMark(w.hunt, w.status, days === undefined ? kept : days, previous.get(w.hunt.id)?.icon)];
  });
  queryClient.setQueryData<readonly HuntMarkDto[]>(MARKS_KEY, [...optimistic, ...others]);
  try {
    const saved = await Promise.all(
      writes.map(async (w) => {
        const param = { huntId: String(w.hunt.id) };
        if (w.status === null) {
          await unwrap(api.me.marks[':huntId'].$delete({ param }));
          return null;
        }
        const days = daysOf(w);
        const json = days === undefined ? { status: w.status } : { status: w.status, days: days ? [...days] : null };
        return unwrap(api.me.marks[':huntId'].$put({ param, json }));
      }),
    );
    // Saved for them; the marks on the page are someone else's by now.
    if (!stillTheirs()) return true;
    const stored = saved.filter((m): m is HuntMarkDto => m !== null);
    queryClient.setQueryData<readonly HuntMarkDto[]>(MARKS_KEY, (now) => [
      ...stored,
      ...(now ?? []).filter((m) => !ids.has(m.hunt_id)),
    ]);
    const statusOf = (w: MarkWrite): HuntMark | null => previous.get(w.hunt.id)?.status ?? null;
    if (writes.some((w) => visibilityChanged(show, statusOf(w), w.status))) {
      await refreshMarkedSearches(queryClient);
    } else if (writes.some((w) => statusOf(w) !== w.status)) {
      // Nothing moves under this choice, but cached searches for another choice are now wrong:
      // mark them stale without re-reading the ones on screen.
      await queryClient.invalidateQueries({ predicate: hasMarkedBody, refetchType: 'none' });
    }
    // No longer going: the server withdrew the user's pending invites to these hunts.
    if (writes.some((w) => w.status !== 'going' && previous.get(w.hunt.id)?.status === 'going')) {
      await queryClient.invalidateQueries({ queryKey: HUNT_INVITES_KEY });
    }
    const hidden = writes.filter(
      (w) =>
        w.status === 'ignored' &&
        !markVisible(show, 'ignored') &&
        markVisible(show, previous.get(w.hunt.id)?.status ?? null),
    );
    if (undoable && hidden.length > 0) {
      showIgnoredToast(hidden.length, () => {
        // The toast outlives the user: these marks are never the next one's to get back.
        if (!stillTheirs()) return;
        const back = hidden.map((w) => {
          const was = previous.get(w.hunt.id) ?? null;
          return { hunt: w.hunt, status: was?.status ?? null, days: markDays(was) };
        });
        void writeMarks(queryClient, show, back, false);
      });
    }
    return true;
  } catch (err) {
    if (stillTheirs()) {
      queryClient.setQueryData(MARKS_KEY, before);
      if (writes.length > 1) void queryClient.invalidateQueries({ queryKey: MARKS_KEY });
    }
    notifications.show({ color: 'red', message: errorText(err, 'Could not save your mark. Try again.', 'CONFLICT') });
    return false;
  }
}

/** Saves the "My marks" choice on the account, at once on screen; a failure puts it back. */
export function useSetShowMarks(): (show: readonly MarkView[]) => Promise<void> {
  const queryClient = useQueryClient();
  return useCallback(
    async (show) => {
      const user = queryClient.getQueryData(meQuery.queryKey)?.user;
      if (!user) return;
      const next = sortShowMarks(show);
      patchMe(queryClient, user.id, { show_marks: next });
      try {
        await unwrap(api.me.settings.$put({ json: { show_marks: next } }));
      } catch (err) {
        patchMe(queryClient, user.id, { show_marks: user.show_marks });
        notifications.show({ color: 'red', message: errorText(err, 'Could not save that choice. Try again.') });
      }
    },
    [queryClient],
  );
}

/** Whose answer of `/api/me` this is: null signed out, undefined while there is none. */
const ownerOf = (me: MeResponse | undefined): string | null | undefined => (me ? (me.user?.id ?? null) : undefined);

/** Whether the sign-in this browser last noted is over: signed out elsewhere, or someone else signed in, since the last visit counts too. */
function lastUserIsGone(userId: string | null): boolean {
  const { wasSignedIn, signedInAs } = useUiStore.getState();
  return wasSignedIn && (userId === null || userId !== signedInAs);
}

let channel: BroadcastChannel | null = null;

/** The channel to the site's other tabs: says that the last user is gone, and who is signed in now. None in an old browser. */
function otherTabs(): BroadcastChannel | null {
  if (typeof BroadcastChannel !== 'undefined') channel ??= new BroadcastChannel('ga-hunts-last-user');
  return channel;
}

/** Clears the location this tab knows, and the searches made from it. */
function dropLocation(queryClient: QueryClient): void {
  useUiStore.getState().forgetLocation();
  dropLocationSearches(queryClient);
}

/**
 * Clears the location the last user left in this browser, here and in the other tabs. That of someone who wasn't signed in
 * stays, also when they sign in.
 */
function dropLastLocation(queryClient: QueryClient, userId: string | null): void {
  if (!lastUserIsGone(userId)) return;
  dropLocation(queryClient);
  otherTabs()?.postMessage(userId);
}

/** Drops all that is the previous user's whenever the signed-in user changes. */
export function useMarksOwner(): void {
  const queryClient = useQueryClient();
  // With the answer itself, before the page draws it: a trip still shown as the last user saw it would send what is tapped
  // there in the new user's name (`api/pageUser.ts`), and a search would start from the last user's location.
  useEffect(() => {
    let shown = ownerOf(queryClient.getQueryData<MeResponse>(ME_KEY));
    return queryClient.getQueryCache().subscribe(({ query }: { readonly query: Query }) => {
      if (query.queryKey[0] !== ME_KEY[0]) return;
      const owner = ownerOf(query.state.data as MeResponse | undefined);
      if (owner === undefined || owner === shown) return;
      const changed = shown !== undefined;
      shown = owner;
      if (changed) dropPersonalQueries(queryClient);
      dropLastLocation(queryClient, owner);
    });
  }, [queryClient]);
  // A tab opened before the sign-in, and not looked at since, never hears of it: it would keep the location, and save it
  // again with the next setting changed there. It notes who is signed in now, so that it doesn't clear, once it is looked
  // at, what the next person has set by then.
  useEffect(() => {
    const tabs = otherTabs();
    if (tabs === null) return;
    tabs.onmessage = ({ data }: MessageEvent<string | null>) => {
      dropLocation(queryClient);
      useUiStore.getState().setSignedInAs(data);
    };
    return () => {
      tabs.onmessage = null;
    };
  }, [queryClient]);
  // The saved copy of public answers brings back the searches made from the location when it is read after /api/me answered.
  const isRestoring = useIsRestoring();
  const { data: me, dataUpdatedAt } = useMe();
  // Unknown while /api/me loads: not "signed out". Reading it as signed out made the user's first
  // answer look like a change, which dropped the marked searches just started and left them pending.
  const userId = ownerOf(me);
  const previous = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (userId === undefined || isRestoring) return;
    const changed = previous.current !== undefined && previous.current !== userId;
    if (changed || lastUserIsGone(userId)) dropTripPhotos();
    // Again, for an answer that was there before the page listened above, or before the saved copy was read.
    dropLastLocation(queryClient, userId);
    previous.current = userId;
    // With every answer, also one that changes nothing here: another tab may have said that this user is gone, and they
    // signed in again since. Only when it differs, as each save writes all of this tab's settings.
    const { wasSignedIn, signedInAs, setSignedInAs } = useUiStore.getState();
    if (signedInAs !== userId || wasSignedIn !== (userId !== null)) setSignedInAs(userId);
  }, [queryClient, userId, isRestoring, dataUpdatedAt]);
}

/** The mark as the server will return it; a new mark's icon is the default until the reply (milliseconds later). */
function optimisticMark(
  hunt: MarkableHunt,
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
