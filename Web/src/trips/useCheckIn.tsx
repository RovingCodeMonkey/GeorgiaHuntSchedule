/**
 * Sending check-ins: one's own, the answer to "Are you back?", and what someone heard from another ("Dale is home safe"),
 * each with Undo for ten seconds. One's own is kept on the phone until the site has it (`useWaiting.ts`). Where the phone is goes
 * in a second request, in its body, once the phone knows, or with a check-in that still waits: the check-in never waits for it.
 */
import type { TripDto, TripPersonDto } from '@ga-hunts/api/rpc';
import { CHECK_IN_UNDO_MS, firstName, type DueAnswer } from '@ga-hunts/api/trip-events';
import { Button, Group, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef } from 'react';
import { api, unwrap } from '../api/client';
import { meQuery } from '../auth/session';
import { followerNames } from './core/follow';
import { listNames } from './core/plan';
import { shownFor, shownForAnswer } from './core/waiting';
import type { CheckInDraft, PhoneSpot, WaitingCheckIn } from './core/waitingItem';
import { addPhone } from './sendWaiting';
import { applyTrip, TRIP_KEY, useTripChange } from './useTrips';
import { sendOrKeep } from './useWaiting';

/** An id of this phone's own for a check-in, so sending it twice is harmless. */
export function newClientId(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Where the phone was, or why it can't say. */
export type PhoneFix = PhoneSpot | 'denied' | 'unavailable';

/** Asks the phone where it is (the browser asks the user the first time). Call it from the tap itself. */
export function askPhone(): Promise<PhoneFix> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) {
      resolve('unavailable');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => {
        resolve({
          lat: p.coords.latitude,
          lon: p.coords.longitude,
          accuracy_m: Math.round(p.coords.accuracy),
          at: new Date(p.timestamp).toISOString(),
        });
      },
      (error) => {
        resolve(error.code === error.PERMISSION_DENIED ? 'denied' : 'unavailable');
      },
      { enableHighAccuracy: true, timeout: 60_000, maximumAge: 60_000 },
    );
  });
}

/** The green message, with Undo while the server allows it. */
export function showSaid(message: string, onUndo: () => void): void {
  const id = `check-in-${newClientId()}`;
  notifications.show({
    id,
    color: 'green',
    autoClose: CHECK_IN_UNDO_MS,
    withCloseButton: false,
    message: (
      <Group justify="space-between" wrap="nowrap" gap="sm">
        <Text size="sm">{message}</Text>
        <Button
          size="compact-sm"
          variant="light"
          mih={36}
          style={{ flexShrink: 0 }}
          onClick={() => {
            notifications.hide(id);
            onUndo();
          }}
        >
          Undo
        </Button>
      </Group>
    ),
  });
}

/** "Dale, Marcus and Mom can see it." */
function seenBy(trip: TripDto): string {
  const others = trip.people.filter((p) => p.status === 'going' && p.user.id !== trip.me.user.id);
  const names = [...others.map((p) => firstName(p.user.name)), ...followerNames(trip)];
  return names.length === 0 ? '' : ` ${listNames(names)} can see it.`;
}

/** What the sheet hears: it went, it waits on the phone for a signal, or the site refused it (why has been said). */
export type Said = 'sent' | 'waiting' | 'refused';

/**
 * Says something about oneself: it is kept on the phone first and leaves only once the site has it, so it is said at the
 * latest when there is signal again. `words`: what the green message says once it went.
 */
function useSay(
  trip: TripDto,
): (said: WaitingCheckIn['said'], words: string, phone?: Promise<PhoneFix> | null) => Promise<Said> {
  const change = useTripChange(trip.id);
  const queryClient = useQueryClient();
  return useCallback(
    async (said, words, phone = null) => {
      const at = new Date().toISOString();
      const client_id = newClientId();
      const item: WaitingCheckIn = {
        client_id,
        user_id: trip.me.user.id,
        trip_id: trip.id,
        at,
        said,
        shown:
          'draft' in said
            ? shownFor(trip, said.draft)
            : 'answer' in said
              ? shownForAnswer(trip, said.answer, at)
              : { state: null, place: null, back_by: null },
        phone: null,
        tried: false,
        by_itself: false,
        refused: null,
      };
      const signedIn = queryClient.getQueryData(meQuery.queryKey)?.user?.id;
      const outcome = await sendOrKeep(item, signedIn);
      const waits = outcome.kind === 'waiting';
      let undone = false;
      if (outcome.kind === 'refused') {
        // The pin or the trip may be gone: the page then shows it as it is.
        void queryClient.invalidateQueries({ queryKey: [...TRIP_KEY, trip.id], exact: true });
        notifications.show({ id: `trip-${String(trip.id)}-failed`, color: 'red', message: outcome.message });
        return 'refused';
      }
      if (outcome.kind === 'waiting') {
        notifications.show({ color: 'yellow', autoClose: 10_000, ...waitingWords(outcome.by_itself) });
      } else {
        applyTrip(queryClient, trip.id, outcome.trip, { me: true });
        const param = { tripId: String(trip.id), eventId: String(outcome.event_id) };
        showSaid(`${words}${seenBy(trip)}`, () => {
          undone = true;
          void change(() => unwrap(api.trips[':tripId']['check-ins'][':eventId'].$delete({ param })), { me: true });
        });
      }
      void phone?.then((fix) => {
        if (undone) return;
        if (typeof fix !== 'string') {
          void addPhone(client_id, fix);
          return;
        }
        notifications.show({
          color: 'gray',
          message: `${waits ? 'Your check-in goes' : 'Checked in,'} without where your phone is: ${
            fix === 'denied' ? 'this site isn’t allowed to see your location' : 'it couldn’t tell'
          }.`,
        });
      });
      return waits ? 'waiting' : 'sent';
    },
    [change, queryClient, trip],
  );
}

/** Never "sent": it is on this phone and nowhere else. An iPhone sends nothing while the site is closed. */
const waitingWords = (byItself: boolean): { title: string; message: string } => ({
  title: 'Waiting for signal',
  message: byItself
    ? 'Your check-in is on this phone, not sent yet. It goes by itself once there is signal.'
    : 'Your check-in is on this phone, not sent yet. It goes once there is signal and this site is open.',
});

/** Checks this user in. `phone`: where the phone is, asked at the tap. */
export function useCheckIn(trip: TripDto): (draft: CheckInDraft, phone: Promise<PhoneFix> | null) => Promise<Said> {
  const say = useSay(trip);
  return useCallback(
    (draft, phone) => say({ draft }, draft.what === 'home' ? 'You’re home safe.' : 'Checked in.', phone),
    [say],
  );
}

/** Answers "Are you back?": "1 more hour" is an hour from the tap, whenever it gets through. */
export function useAnswerDue(trip: TripDto): (answer: DueAnswer) => Promise<Said> {
  const say = useSay(trip);
  const home = trip.question?.what === 'home';
  return useCallback(
    (answer) => {
      const words = {
        back: home ? 'You’re home safe.' : 'Checked in.',
        later: 'We’ll ask you again in an hour.',
        not_going: 'You didn’t go.',
      }[answer];
      return say({ answer, home }, words);
    },
    [say, home],
  );
}

/** What someone heard: they are OK and still out, back by a time or not saying when, or home safe. */
export type Heard = { readonly how: 'out'; readonly back_by: string | null } | { readonly how: 'home' };

/** "I've heard from Sam": tells everyone; resolves to whether it went (it has said why not). */
export function useHeard(trip: TripDto, person: TripPersonDto): (heard: Heard) => Promise<boolean> {
  const change = useTripChange(trip.id);
  const tried = useRef<{ key: string; client_id: string } | null>(null);
  return useCallback(
    async (heard) => {
      const key = JSON.stringify(heard);
      if (tried.current?.key !== key) tried.current = { key, client_id: newClientId() };
      const { client_id } = tried.current;
      const tripId = String(trip.id);
      const sent: number[] = [];
      await change(async () => {
        const reply = await unwrap(
          api.trips[':tripId'].people[':userId'].heard.$post({
            param: { tripId, userId: person.user.id },
            json: {
              client_id,
              how: heard.how,
              ...(heard.how === 'out' && heard.back_by !== null ? { back_by: heard.back_by } : {}),
            },
          }),
        );
        sent.push(reply.check_in.id);
        return reply;
      });
      const [eventId] = sent;
      if (eventId === undefined) return false;
      tried.current = null;
      const name = firstName(person.user.name);
      showSaid(
        heard.how === 'home' ? `${name} is marked home safe.` : `Everyone on the trip sees that ${name} is OK.`,
        () => {
          const param = { tripId, eventId: String(eventId) };
          void change(() => unwrap(api.trips[':tripId']['check-ins'][':eventId'].$delete({ param })));
        },
      );
      return true;
    },
    [change, trip.id, person],
  );
}

/**
 * Says these people are home safe, with one Undo for all. All at once, so that on a weak signal the first isn't too old to
 * take back by the time the message shows. Resolves to those it failed for (it has said why).
 */
export function useMarkHome(trip: TripDto): (people: readonly TripPersonDto[]) => Promise<readonly TripPersonDto[]> {
  const change = useTripChange(trip.id);
  /** Ids of those tried and not known to have gone: trying again must not say it twice. */
  const ids = useRef(new Map<string, string>());
  return useCallback(
    async (people) => {
      const tripId = String(trip.id);
      const answers = await Promise.all(
        people.map(async (person) => {
          const userId = person.user.id;
          const client_id = ids.current.get(userId) ?? newClientId();
          ids.current.set(userId, client_id);
          const sent: number[] = [];
          await change(async () => {
            const answer = await unwrap(
              api.trips[':tripId'].people[':userId'].heard.$post({
                param: { tripId, userId },
                json: { client_id, how: 'home' },
              }),
            );
            sent.push(answer.check_in.id);
            return answer;
          });
          const [eventId] = sent;
          if (eventId !== undefined) ids.current.delete(userId);
          return { person, eventId };
        }),
      );
      const said = answers.flatMap(({ person, eventId }) => (eventId === undefined ? [] : [{ person, eventId }]));
      if (said.length > 0) {
        const names = listNames(said.map(({ person }) => firstName(person.user.name)));
        showSaid(`${names} ${said.length === 1 ? 'is' : 'are'} marked home safe.`, () => {
          for (const { eventId } of said) {
            const param = { tripId, eventId: String(eventId) };
            void change(() => unwrap(api.trips[':tripId']['check-ins'][':eventId'].$delete({ param })));
          }
        });
      }
      return answers.filter((a) => a.eventId === undefined).map((a) => a.person);
    },
    [change, trip.id],
  );
}
