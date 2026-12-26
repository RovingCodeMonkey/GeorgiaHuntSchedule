/**
 * Pure helpers for the trip's Messages tab: timeline grouping, late-sent placement, "New" divider,
 * "Seen by" labels, and safe link detection. No React or Mantine here.
 */
import type { TripEventDto, TripPersonDto } from '@ga-hunts/api/rpc';
import { easternTime, firstName, MESSAGE_GROUP_MS } from '@ga-hunts/api/trip-events';
import { listNames } from './plan';
import type { WaitingCheckIn } from './waitingItem';

/** One safe piece of a message body: plain text or an `http(s)` link. */
export interface LinkPart {
  readonly text: string;
  readonly href: string | null;
}

const URL_PATTERN = /https?:\/\/[^\s<>]+/gi;
const TRAILING_PUNCT = /[.,;:!?)]+$/;

/** Splits message text into plain segments and safe `http://` / `https://` links (strips trailing punctuation). */
export function linkifyParts(text: string): LinkPart[] {
  const parts: LinkPart[] = [];
  let cursor = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const start = match.index;
    const raw = match[0];
    if (start > cursor) parts.push({ text: text.slice(cursor, start), href: null });
    const cleaned = raw.replace(TRAILING_PUNCT, '');
    const trailing = raw.slice(cleaned.length);
    if (cleaned.startsWith('http://') || cleaned.startsWith('https://')) {
      parts.push({ text: cleaned, href: cleaned });
    } else {
      parts.push({ text: cleaned, href: null });
    }
    if (trailing) parts.push({ text: trailing, href: null });
    cursor = start + raw.length;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor), href: null });
  return parts.length === 0 ? [{ text, href: null }] : parts;
}

/**
 * "Seen by Dale", "Seen by Dale and Marcus", "Seen by 5 of 8", or "Seen by everyone".
 * Returns null when no other going member has seen `lastOwnRev`.
 */
export function seenByLabel(people: readonly TripPersonDto[], lastOwnRev: number | null, meId: string): string | null {
  if (lastOwnRev === null) return null;
  const others = people.filter((p) => p.status === 'going' && p.user.id !== meId);
  if (others.length === 0) return null;
  const seen = others.filter((p) => p.seen_rev >= lastOwnRev);
  if (seen.length === 0) return null;
  if (others.length > 3 && seen.length === others.length) return 'Seen by everyone';
  if (seen.length <= 3) return `Seen by ${listNames(seen.map((p) => firstName(p.user.name)))}`;
  return `Seen by ${String(seen.length)} of ${String(others.length)}`;
}

export interface TimelineMessage {
  readonly kind: 'server';
  readonly event: TripEventDto;
  readonly sentLate: boolean;
}

export interface TimelineWaitingMessage {
  readonly kind: 'waiting';
  readonly item: WaitingCheckIn;
  readonly text: string;
}

export type TimelineItem =
  | { readonly kind: 'day'; readonly day: string }
  | { readonly kind: 'new' }
  | {
      readonly kind: 'message-group';
      readonly key: string;
      readonly authorId: string;
      readonly authorName: string;
      readonly authorImage: string | null;
      readonly own: boolean;
      readonly items: readonly (TimelineMessage | TimelineWaitingMessage)[];
    }
  | { readonly kind: 'event'; readonly event: TripEventDto };

const byTime = (a: { readonly at: string; readonly id: number }, b: { readonly at: string; readonly id: number }): number =>
  a.at.localeCompare(b.at) || a.id - b.id;

/**
 * Builds the ordered Messages timeline:
 * - Splits already-seen events from unseen events using `initialSeenRev`.
 * - Any unseen message that arrived late (`received_at !== null` and `at` predates the latest seen event)
 *   is moved after the "New" divider so it never silently hides above the fold.
 * - Groups consecutive non-removed messages from the same sender within 5 minutes on the same Georgia day.
 * - Appends local waiting/refused messages at the end under their author.
 */
export function buildTimeline(
  events: readonly TripEventDto[],
  waitingMessages: readonly WaitingCheckIn[],
  me: { readonly id: string; readonly name: string; readonly image: string | null },
  initialSeenRev: number,
): TimelineItem[] {
  const sorted = [...events].filter((e) => e.kind === 'message' || e.text !== '').sort(byTime);
  const seenEvents: TripEventDto[] = [];
  const unseenEvents: TripEventDto[] = [];
  const lateUnseenMessages: TripEventDto[] = [];

  // Latest timestamp already seen (for detecting unseen messages whose tapped time predates it).
  const latestSeenAt = sorted
    .filter((e) => e.rev <= initialSeenRev)
    .reduce((max, e) => (e.at > max ? e.at : max), '');

  for (const event of sorted) {
    const isUnreadOther = event.rev > initialSeenRev && event.kind === 'message' && !event.removed && event.by?.id !== me.id;
    const isLateArrival =
      isUnreadOther && event.received_at !== null && latestSeenAt !== '' && event.at < latestSeenAt;
    if (isLateArrival) {
      lateUnseenMessages.push(event);
    } else if (event.rev > initialSeenRev && event.kind === 'message') {
      unseenEvents.push(event);
    } else {
      seenEvents.push(event);
    }
  }

  // Waiting messages whose text/time aren't already echoed by a server message.
  const pending: WaitingCheckIn[] = waitingMessages.filter((w) => 'message' in w.said);

  const output: TimelineItem[] = [];
  let currentDay = '';
  let insertedNew = false;

  const ensureDay = (iso: string): void => {
    const { day } = easternTime(new Date(iso));
    if (day !== currentDay) {
      currentDay = day;
      output.push({ kind: 'day', day });
    }
  };

  const pushMessage = (
    authorId: string,
    authorName: string,
    authorImage: string | null,
    at: string,
    item: TimelineMessage | TimelineWaitingMessage,
    canGroup: boolean,
  ): void => {
    const { day } = easternTime(new Date(at));
    const prev = output.at(-1);
    const prevLast = prev?.kind === 'message-group' ? prev.items.at(-1) : undefined;
    const prevAt = prevLast
      ? prevLast.kind === 'server'
        ? prevLast.event.at
        : prevLast.item.at
      : '';
    const prevRemoved = prevLast?.kind === 'server' && prevLast.event.removed;
    const withinWindow =
      prevAt !== '' && Math.abs(Date.parse(at) - Date.parse(prevAt)) <= MESSAGE_GROUP_MS;

    if (
      canGroup &&
      !prevRemoved &&
      prev?.kind === 'message-group' &&
      prev.authorId === authorId &&
      currentDay === day &&
      withinWindow
    ) {
      output[output.length - 1] = { ...prev, items: [...prev.items, item] };
      return;
    }

    ensureDay(at);
    output.push({
      kind: 'message-group',
      key: item.kind === 'server' ? `msg-${String(item.event.id)}` : `wait-${item.item.client_id}`,
      authorId,
      authorName,
      authorImage,
      own: authorId === me.id,
      items: [item],
    });
  };

  const addServerEvent = (event: TripEventDto, sentLate: boolean): void => {
    if (event.kind === 'message') {
      const authorId = event.by?.id ?? event.about.id;
      const authorName = event.by?.name ?? event.about.name;
      const authorImage = event.by?.image ?? event.about.image;
      pushMessage(
        authorId,
        authorName,
        authorImage,
        event.at,
        { kind: 'server', event, sentLate },
        !event.removed,
      );
      return;
    }
    ensureDay(event.at);
    output.push({ kind: 'event', event });
  };

  for (const event of seenEvents) addServerEvent(event, false);

  const newEntries: { readonly event: TripEventDto; readonly sentLate: boolean }[] = [
    ...unseenEvents.map((event) => ({ event, sentLate: false })),
    ...lateUnseenMessages.map((event) => ({ event, sentLate: true })),
  ];

  for (const entry of newEntries) {
    if (
      !insertedNew &&
      entry.event.kind === 'message' &&
      !entry.event.removed &&
      entry.event.by?.id !== me.id
    ) {
      output.push({ kind: 'new' });
      insertedNew = true;
    }
    addServerEvent(entry.event, entry.sentLate);
  }

  for (const item of pending) {
    if (!('message' in item.said)) continue;
    pushMessage(
      me.id,
      me.name,
      me.image,
      item.at,
      { kind: 'waiting', item, text: item.said.message },
      true,
    );
  }

  return output;
}
