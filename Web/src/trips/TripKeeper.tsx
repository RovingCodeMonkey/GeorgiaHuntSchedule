import { firstName } from '@ga-hunts/api/trip-events';
import { notifications } from '@mantine/notifications';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { meQuery } from '../auth/session';
import { dropPersonalQueries } from '../marks/useMarks';
import { useUiStore } from '../state/ui';
import { dropCopies, keepCopies } from './copies';
import { waitingLine } from './core/waiting';
import { isMessage } from './core/waitingItem';
import { waitingCheckIns } from './phoneStore';
import { flushPhotoUploads, onPhotoUploaded } from './photoUploads';
import { onCheckInNews, sendWaiting, type Outcome } from './sendWaiting';
import { applyTrip, PHONE_USER_KEY, TRIP_KEY, usePhoneUser } from './useTrips';
import { sendByItself, sheetSaysIt, useWaitingCheckIns } from './useWaiting';

/** How often a page that is open tries again: to send what waits, and to hear who is signed in. */
const TRY_AGAIN_MS = 30_000;
/** Several changes of a trip at once become one save. */
const SAVE_DELAY_MS = 1_000;

/**
 * Keeps the phone ready for a camp without signal, on every page of someone whose trip is on or near: copies of their trips,
 * the files of the trips' pages, and sending the check-ins, messages and photos that wait. Shows nothing but the message that a
 * check-in went.
 */
export default function TripKeeper(): null {
  useCopies();
  useSending();
  usePhotos();
  useSessionLater();
  usePagesKept();
  return null;
}

/** The copies follow what `/api/me` says and what the pages fetch. */
function useCopies(): void {
  const queryClient = useQueryClient();
  const me = useQuery(meQuery).data;
  const user = me && (me.user ?? null);
  const latest = useRef(user);
  useEffect(() => {
    latest.current = user;
  }, [user]);

  // Each answer of `/api/me` with another trip, or another state of one, saves it.
  const wanted = user && JSON.stringify([user.id, user.phone_trips]);
  useEffect(() => {
    const now = latest.current;
    if (now) void keepCopies(queryClient, now, now.phone_trips);
    // Nobody is signed in: nothing stays. Not known (no signal): only what is over goes.
    else void dropCopies(now === null ? 'all' : 'over');
  }, [queryClient, wanted]);

  // An open trip hears of the others' changes by itself (`useTripLive.ts`).
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = queryClient.getQueryCache().subscribe(({ type, query }) => {
      const [name, id, more] = query.queryKey as readonly unknown[];
      if (type !== 'updated' || name !== TRIP_KEY[0] || typeof id !== 'number' || more !== undefined) return;
      if (!latest.current?.phone_trips.some((t) => t.id === id)) return;
      timer ??= setTimeout(() => {
        timer = undefined;
        const now = latest.current;
        if (now) void keepCopies(queryClient, now, now.phone_trips);
      }, SAVE_DELAY_MS);
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [queryClient]);
}

/** Sends what waits as soon as there is signal, and says so. */
function useSending(): void {
  const queryClient = useQueryClient();
  const me = useQuery(meQuery).data;
  // Signed out they wait on: a session can end while one is still on the phone.
  const signedOut = me?.user === null;
  const userId = me?.user?.id;
  const some = useWaitingCheckIns().some((i) => i.refused === null);
  useEffect(() => {
    if (!some || signedOut) return;
    const send = (): void => {
      void sendWaiting(userId).then(async (left) => {
        // The browser gives up after a few tries of its own: ask it again.
        if (left > 0) for (const i of await waitingCheckIns()) if (!i.by_itself) await sendByItself(i.client_id);
      });
    };
    const look = (): void => {
      if (document.visibilityState === 'visible') send();
    };
    send();
    const timer = setInterval(send, TRY_AGAIN_MS);
    window.addEventListener('online', send);
    document.addEventListener('visibilitychange', look);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', send);
      document.removeEventListener('visibilitychange', look);
    };
  }, [some, signedOut, userId]);

  useEffect(
    () =>
      onCheckInNews((news) => {
        if (!news) return;
        const { item } = news;
        const said = sheetSaysIt(item);
        if (news.kind === 'sent') applyTrip(queryClient, item.trip_id, news.trip, { me: !said });
        if (!said) tell(news);
      }),
    [queryClient],
  );
}

/** Sends the photos that wait, whichever page is open. They are heavy: only while someone looks at the site. */
function usePhotos(): void {
  const queryClient = useQueryClient();
  const userId = useQuery(meQuery).data?.user?.id;
  useEffect(() => {
    // Signed out they wait for their user.
    if (userId === undefined) return;
    const send = (): void => {
      if (document.visibilityState === 'visible') void flushPhotoUploads(userId);
    };
    send();
    const timer = setInterval(send, TRY_AGAIN_MS);
    window.addEventListener('online', send);
    document.addEventListener('visibilitychange', send);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', send);
      document.removeEventListener('visibilitychange', send);
    };
  }, [userId]);

  useEffect(
    () =>
      onPhotoUploaded((tripId) => {
        void queryClient.invalidateQueries({ queryKey: [...TRIP_KEY, tripId] });
      }),
    [queryClient],
  );
}

function tell(news: Outcome): void {
  const { item } = news;
  // By the check-in's own id: two tabs, or a second try, never say it twice.
  const id = `check-in-${item.client_id}`;
  if (news.kind === 'refused') {
    const title = `Your ${isMessage(item) ? 'message' : 'check-in'} didn’t go`;
    notifications.show({ id, color: 'red', autoClose: false, title, message: news.message });
    return;
  }
  // That a message went shows where it stands. "Your check-in went out" is only ever said of one.
  if (isMessage(item)) return;
  const others = news.trip?.people.filter((p) => p.status === 'going' && p.user.id !== item.user_id) ?? [];
  const [first, ...rest] = others.map((p) => firstName(p.user.name));
  const seen = first === undefined ? '' : ` ${rest.length === 0 ? first : 'The others'} can see it now.`;
  notifications.show({
    id,
    color: 'green',
    autoClose: 10_000,
    title: 'Your check-in went out',
    message: `${waitingLine(item, new Date())}.${seen}`,
  });
}

/** A page opened from the copies asks on who is signed in, and gives way to the answer. */
function useSessionLater(): void {
  const queryClient = useQueryClient();
  const router = useRouter();
  const phone = usePhoneUser();
  const me = useQuery({ ...meQuery, refetchInterval: (q) => (q.state.data || !phone ? false : TRY_AGAIN_MS) }).data;
  useEffect(() => {
    if (!me || !phone) return;
    queryClient.removeQueries({ queryKey: PHONE_USER_KEY, exact: true });
    if (me.user?.id === phone.id) return;
    // The session is over, or someone else's: their trips leave the screen, and the page asks to sign in.
    dropPersonalQueries(queryClient);
    void router.invalidate();
  }, [me, phone, queryClient, router]);
}

/** Tells the service worker whether to keep the trips' pages: only people with a trip need them on the phone. */
function usePagesKept(): void {
  const keep = useUiStore((s) => s.tripsOnPhone);
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    void navigator.serviceWorker.ready.then((registration) => {
      registration.active?.postMessage({ type: keep ? 'keep-trip-pages' : 'drop-trip-pages' });
    });
  }, [keep]);
}
