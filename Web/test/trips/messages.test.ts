/** Pure unit tests for trip message timeline grouping, late-sent placement, "New" divider, read labels, and safe links. */
import type { TripEventDto, TripPersonDto } from '@ga-hunts/api/rpc';
import { describe, expect, it } from 'vitest';
import { buildTimeline, linkifyParts, seenByLabel } from '../../src/trips/core/messages';
import type { WaitingCheckIn } from '../../src/trips/core/waitingItem';
import { DALE, KAYLA, logLine, MARCUS, person, SAM } from '../msw/trips';

const msg = (id: number, by: typeof SAM, text: string, at: string, over: Partial<TripEventDto> = {}): TripEventDto =>
  logLine(id, text, {
    kind: 'message',
    about: by,
    by,
    text,
    at,
    rev: id,
    ...over,
  });

const waitingMsg = (clientId: string, text: string, at: string, over: Partial<WaitingCheckIn> = {}): WaitingCheckIn => ({
  client_id: clientId,
  user_id: SAM.id,
  trip_id: 5,
  at,
  said: { message: text },
  shown: { state: null, place: null, back_by: null },
  phone: null,
  tried: false,
  by_itself: false,
  refused: null,
  ...over,
});

describe('linkifyParts', () => {
  it('links http and https URLs and strips trailing punctuation', () => {
    expect(linkifyParts('Meet at https://example.org/camp, okay? And http://maps.test/a).')).toEqual([
      { text: 'Meet at ', href: null },
      { text: 'https://example.org/camp', href: 'https://example.org/camp' },
      { text: ',', href: null },
      { text: ' okay? And ', href: null },
      { text: 'http://maps.test/a', href: 'http://maps.test/a' },
      { text: ').', href: null },
    ]);
  });

  it('does not linkify javascript: or plain words', () => {
    expect(linkifyParts('Try javascript:alert(1) or example.org')).toEqual([
      { text: 'Try javascript:alert(1) or example.org', href: null },
    ]);
  });

  it('returns empty string segment cleanly', () => {
    expect(linkifyParts('')).toEqual([{ text: '', href: null }]);
  });
});

describe('seenByLabel', () => {
  const members = (seen: Partial<Record<string, number>>): TripPersonDto[] => [
    person(SAM, { seen_rev: 100 }),
    person(DALE, { seen_rev: seen.dale ?? 0 }),
    person(MARCUS, { seen_rev: seen.marcus ?? 0 }),
    person(KAYLA, { seen_rev: seen.kayla ?? 0 }),
  ];

  it('returns null when no own message or nobody else has seen it', () => {
    expect(seenByLabel(members({}), null, SAM.id)).toBeNull();
    expect(seenByLabel(members({ dale: 4 }), 5, SAM.id)).toBeNull();
  });

  it('names 1 to 3 readers', () => {
    expect(seenByLabel(members({ dale: 5 }), 5, SAM.id)).toBe('Seen by Dale');
    expect(seenByLabel(members({ dale: 5, marcus: 6 }), 5, SAM.id)).toBe('Seen by Dale and Marcus');
    expect(seenByLabel(members({ dale: 5, marcus: 5, kayla: 5 }), 5, SAM.id)).toBe('Seen by Dale, Marcus and Kayla');
  });

  it('summarizes > 3 others as count or everyone', () => {
    const p4 = { id: 'u5', name: 'Eva Grant', image: null };
    const p5 = { id: 'u6', name: 'Ben Ford', image: null };
    const large = [
      person(SAM, { seen_rev: 10 }),
      person(DALE, { seen_rev: 5 }),
      person(MARCUS, { seen_rev: 5 }),
      person(KAYLA, { seen_rev: 5 }),
      person(p4, { seen_rev: 5 }),
      person(p5, { seen_rev: 4 }),
    ];
    expect(seenByLabel(large, 5, SAM.id)).toBe('Seen by 4 of 5');
    const all = large.map((p) => ({ ...p, seen_rev: 5 }));
    expect(seenByLabel(all, 5, SAM.id)).toBe('Seen by everyone');
  });

  it('ignores invited members who are not going yet', () => {
    const list = [person(SAM, { seen_rev: 10 }), person(DALE, { status: 'invited', seen_rev: 10 })];
    expect(seenByLabel(list, 5, SAM.id)).toBeNull();
  });
});

describe('buildTimeline', () => {
  it('groups consecutive non-removed messages from the same sender within 5 minutes on the same Georgia day', () => {
    const events = [
      msg(1, DALE, 'Heading out', '2026-12-27T19:00:00.000Z'),
      msg(2, DALE, 'Taking the trail', '2026-12-27T19:04:00.000Z'),
      msg(3, DALE, 'Back later', '2026-12-27T19:10:00.000Z'),
      msg(4, DALE, '', '2026-12-27T19:11:00.000Z', { removed: true }),
      msg(5, DALE, 'After removed', '2026-12-27T19:12:00.000Z'),
    ];
    const items = buildTimeline(events, [], SAM, 10);
    expect(items.map((i) => i.kind)).toEqual(['day', 'message-group', 'message-group', 'message-group', 'message-group']);
    const first = items[1];
    expect(first?.kind === 'message-group' && first.items).toHaveLength(2);
    const second = items[2];
    expect(second?.kind === 'message-group' && second.items).toHaveLength(1);
    const removed = items[3];
    expect(removed?.kind === 'message-group' && removed.items[0]?.kind === 'server' && removed.items[0].event.removed).toBe(true);
    const after = items[4];
    expect(after?.kind === 'message-group' && after.items).toHaveLength(1);
  });

  it('inserts the New divider before unseen messages and moves late-arriving unseen messages after it', () => {
    const events = [
      msg(1, DALE, 'Earlier', '2026-12-27T19:00:00.000Z', { rev: 2 }),
      msg(2, SAM, 'Seen reply', '2026-12-27T19:20:00.000Z', { rev: 3 }),
      // Sent at 19:10 (before 19:20), arrived at 19:30 with rev > initialSeenRev.
      msg(3, DALE, 'Had no signal', '2026-12-27T19:10:00.000Z', { rev: 4, received_at: '2026-12-27T19:30:00.000Z' }),
      msg(4, DALE, 'Fresh message', '2026-12-27T19:31:00.000Z', { rev: 5 }),
    ];
    const items = buildTimeline(events, [], SAM, 3);
    const order = items.flatMap((entry) => {
      if (entry.kind === 'new') return ['NEW'];
      if (entry.kind === 'message-group') {
        return entry.items.map((it) => (it.kind === 'server' ? `${it.event.text}${it.sentLate ? ' [LATE]' : ''}` : it.text));
      }
      return [];
    });
    expect(order).toEqual(['Earlier', 'Seen reply', 'NEW', 'Fresh message', 'Had no signal [LATE]']);
  });

  it('places check-ins as their own event rows and appends waiting messages under the user', () => {
    const events = [
      msg(1, DALE, 'Ready?', '2026-12-27T19:00:00.000Z'),
      logLine(2, 'Sam has arrived at Camp, site 14.', { at: '2026-12-27T19:01:00.000Z' }),
      msg(3, DALE, 'Cool', '2026-12-27T19:02:00.000Z'),
    ];
    const waiting = [waitingMsg('c-1', 'Be right there', '2026-12-27T19:03:00.000Z')];
    const items = buildTimeline(events, waiting, SAM, 10);
    expect(items.map((i) => i.kind)).toEqual(['day', 'message-group', 'event', 'message-group', 'message-group']);
    const last = items[4];
    expect(last?.kind === 'message-group' && last.own && last.items[0]?.kind === 'waiting').toBe(true);
  });

  it('splits message groups when crossing midnight in Georgia time', () => {
    const events = [
      msg(1, DALE, 'Late night', '2026-12-28T04:59:00.000Z'), // 11:59 PM Dec 27 EST
      msg(2, DALE, 'Past midnight', '2026-12-28T05:01:00.000Z'), // 12:01 AM Dec 28 EST
    ];
    const items = buildTimeline(events, [], SAM, 10);
    expect(items.map((i) => i.kind)).toEqual(['day', 'message-group', 'day', 'message-group']);
  });
});
