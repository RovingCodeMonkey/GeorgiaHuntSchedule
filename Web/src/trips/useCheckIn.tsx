/**
 * Sending check-ins: one's own, the answer to "Are you back?", and what someone heard from another ("Dale is home safe"),
 * each with Undo for ten seconds. Where the phone is goes in a second request, in its body, once the phone knows: the check-in never waits for it.
 */
import type { CheckInBody, TripDto, TripPersonDto } from '@ga-hunts/api/rpc';
import { CHECK_IN_UNDO_MS, firstName, type DueAnswer } from '@ga-hunts/api/trip-events';
import { Button, Group, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useCallback, useRef } from 'react';
import { api, unwrap } from '../api/client';
import { followerNames } from './core/follow';
import { listNames } from './core/plan';
import { useTripChange } from './useTrips';

/** An id of this phone's own for a check-in, so sending it twice is harmless. */
export function newClientId(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** What the sheet says; the id and the time it was tapped are added here. */
export type CheckInDraft = Omit<CheckInBody, 'client_id' | 'at'>;

/** Where the phone was, or why it can't say. */
export type PhoneFix =
  | { readonly lat: number; readonly lon: number; readonly accuracy_m: number; readonly at: string }
  | 'denied'
  | 'unavailable';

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

/**
 * Checks this user in; resolves to whether it went (it has said why not). `phone`: where the phone is, asked at the tap.
 * Tapping again after a failure sends the same check-in, with the time of the first tap.
 */
export function useCheckIn(trip: TripDto): (draft: CheckInDraft, phone: Promise<PhoneFix> | null) => Promise<boolean> {
  const change = useTripChange(trip.id);
  const tried = useRef<{ key: string; client_id: string; at: string } | null>(null);
  return useCallback(
    async (draft, phone) => {
      const key = JSON.stringify(draft);
      if (tried.current?.key !== key) {
        tried.current = { key, client_id: newClientId(), at: new Date().toISOString() };
      }
      const { client_id, at } = tried.current;
      const tripId = String(trip.id);
      const sent: number[] = [];
      const done = await change(
        async () => {
          const answer = await unwrap(
            api.trips[':tripId']['check-ins'].$post({
              param: { tripId },
              // `sent_at`: by it the server puts a phone's wrong clock right.
              json: { ...draft, client_id, at, sent_at: new Date().toISOString() },
            }),
          );
          sent.push(answer.check_in.id);
          return answer;
        },
        { me: true },
      );
      const [eventId] = sent;
      if (done === undefined || eventId === undefined) return false;
      tried.current = null;
      const param = { tripId, eventId: String(eventId) };
      let undone = false;
      showSaid(`${draft.what === 'home' ? 'You’re home safe.' : 'Checked in.'}${seenBy(trip)}`, () => {
        undone = true;
        void change(() => unwrap(api.trips[':tripId']['check-ins'][':eventId'].$delete({ param })), { me: true });
      });
      if (phone) {
        void phone.then(async (fix) => {
          if (undone) return;
          if (typeof fix === 'string') {
            notifications.show({
              color: 'gray',
              message:
                fix === 'denied'
                  ? 'Checked in, without where your phone is: this site isn’t allowed to see your location.'
                  : 'Checked in, without where your phone is: it couldn’t tell.',
            });
            return;
          }
          // Nothing depends on it now, and the check-in stands without it: a failure isn't worth a message.
          await unwrap(api.trips[':tripId']['check-ins'][':eventId'].place.$put({ param, json: fix })).catch(
            () => undefined,
          );
        });
      }
      return true;
    },
    [change, trip],
  );
}

/**
 * Answers "Are you back?"; resolves to whether it went (it has said why not). Tapping again after a failure sends the same
 * answer, so "1 more hour" is an hour from the first tap.
 */
export function useAnswerDue(trip: TripDto): (answer: DueAnswer) => Promise<boolean> {
  const change = useTripChange(trip.id);
  const tried = useRef<{ key: string; client_id: string; at: string } | null>(null);
  return useCallback(
    async (answer) => {
      const key = `${answer} ${trip.question?.at ?? ''}`;
      if (tried.current?.key !== key) {
        tried.current = { key, client_id: newClientId(), at: new Date().toISOString() };
      }
      const { client_id, at } = tried.current;
      const tripId = String(trip.id);
      const home = trip.question?.what === 'home';
      const sent: number[] = [];
      const done = await change(
        async () => {
          const reply = await unwrap(
            api.trips[':tripId'].due.$post({
              param: { tripId },
              json: { client_id, answer, at, sent_at: new Date().toISOString() },
            }),
          );
          sent.push(reply.check_in.id);
          return reply;
        },
        { me: true },
      );
      const [eventId] = sent;
      if (done === undefined || eventId === undefined) return false;
      tried.current = null;
      const said = {
        back: home ? 'You’re home safe.' : 'Checked in.',
        later: 'We’ll ask you again in an hour.',
        not_going: 'You didn’t go.',
      }[answer];
      showSaid(`${said}${seenBy(trip)}`, () => {
        const param = { tripId, eventId: String(eventId) };
        void change(() => unwrap(api.trips[':tripId']['check-ins'][':eventId'].$delete({ param })), { me: true });
      });
      return true;
    },
    [change, trip],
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
