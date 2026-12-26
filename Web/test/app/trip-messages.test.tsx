/**
 * The trip's Messages tab: unread badge, "New" divider, grouping, inline check-ins, red overdue card with "What to do",
 * QuestionPanel above messages, Enter sends on desktop vs newline on phone, remove message, "Earlier messages", mute,
 * offline waiting, and refused message retry keeping text.
 */
import type { TripDto, TripEventDto } from '@ga-hunts/api/rpc';
import { notifications } from '@mantine/notifications';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MantineProvider } from '@mantine/core';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { MessagesTab } from '../../src/components/trips/MessagesTab';
import { PeopleTab } from '../../src/components/trips/PeopleTab';
import type { TripLiveState } from '../../src/trips/useTripLive';
import {
  freeDaysHandlers,
  friendsHandler,
  INVITE_CONFIG,
  invitesHandlers,
  marksHandlers,
  meHandler,
  meUser,
} from '../msw/auth';
import {
  DALE,
  late,
  logLine,
  MARCUS,
  person,
  question,
  SAM,
  samTrip,
  SEARCH,
  status,
  tripHandlers,
  type Sent,
} from '../msw/trips';

vi.mock('../../src/components/trips/TripMap', () => ({ default: () => <div>Trip map</div> }));

const NOW = '2026-12-27T19:30:00Z';
let desktop = true;
vi.mock('../../src/components/layout/useBreakpoints', () => ({
  useBreakpoints: () => ({ isDesktop: desktop, isPhone: !desktop }),
}));

const msg = (id: number, by: typeof SAM, text: string, at: string, over: Partial<TripEventDto> = {}): TripEventDto =>
  logLine(id, text, { kind: 'message', about: by, by, text, at, rev: id, ...over });

const sent: Sent[] = [];
const server = setupServer(meHandler());

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  vi.useFakeTimers({ toFake: ['Date'] });
});
beforeEach(() => {
  desktop = true;
  vi.setSystemTime(new Date(NOW));
});
afterEach(() => {
  act(() => {
    notifications.clean();
  });
  server.resetHandlers();
  sent.length = 0;
});
afterAll(() => {
  server.close();
  vi.useRealTimers();
});

function useTripServer(trip: () => TripDto, options: Parameters<typeof tripHandlers>[2] = {}): void {
  const sam = meUser({ id: SAM.id, role: 'user', staff: false, name: SAM.name });
  server.use(
    meHandler({ config: INVITE_CONFIG, user: sam }),
    ...tripHandlers(trip, sent, options),
    http.get('*/api/public-lands/:id', () => HttpResponse.json(null)),
    ...marksHandlers().handlers,
    ...freeDaysHandlers().handlers,
    ...invitesHandlers().handlers,
    friendsHandler(),
  );
}

function renderAt(url: string): void {
  const queryClient = createQueryClient({ retry: false });
  render(<App router={createAppRouter(url)} queryClient={queryClient} />);
}

describe('Messages tab', () => {
  it('shows unread badge, opens with New divider, groups bubbles, shows Seen by, and marks seen', async () => {
    const t = samTrip({
      rev: 5,
      unread: 1,
      me: person(SAM, { role: 'maker', seen_rev: 3 }),
      people: [person(SAM, { role: 'maker', seen_rev: 3 }), person(DALE, { seen_rev: 3 }), person(MARCUS, { seen_rev: 3 })],
    });
    useTripServer(() => t, {
      log: () => [
        msg(1, DALE, 'First line', '2026-12-27T19:00:00.000Z', { rev: 1 }),
        msg(2, DALE, 'Second line', '2026-12-27T19:02:00.000Z', { rev: 2 }),
        msg(3, SAM, 'See you there', '2026-12-27T19:05:00.000Z', { rev: 3 }),
        msg(4, DALE, 'Meet at gate 4', '2026-12-27T19:10:00.000Z', { rev: 4 }),
      ],
    });
    const user = userEvent.setup();
    renderAt('/trips/5');

    const tab = await screen.findByRole('tab', { name: /Messages/ });
    expect(tab).toHaveTextContent('1');
    await user.click(tab);

    const log = await screen.findByRole('log', { name: 'Messages' });
    expect(within(log).getByText('New')).toBeInTheDocument();
    // Dale's two grouped lines share one visible author name.
    expect(within(log).getAllByText('Dale Hughes')).toHaveLength(2);
    expect(within(log).getByText('Seen by Dale and Marcus')).toBeInTheDocument();
    expect(within(log).getByText('Meet at gate 4')).toBeInTheDocument();

    await waitFor(() => {
      expect(sent.some((s) => s.route === 'PUT seen' && (s.body as { rev: number }).rev === 5)).toBe(true);
    });
  });

  it('sends on Enter on desktop, inserts newline on phone, and preserves text with Try again on refusal', async () => {
    const t = samTrip({ people: [person(SAM, { role: 'maker' }), person(DALE)] });
    useTripServer(() => t, {
      answer: (route, body) => {
        if (route === 'POST message' && (body as { text: string }).text === 'bad msg') {
          return HttpResponse.json({ error: { code: 'VALIDATION', message: 'Too fast.' } }, { status: 400 });
        }
        return undefined;
      },
    });
    const user = userEvent.setup();
    renderAt('/trips/5?tab=messages');

    const box = await screen.findByRole('textbox', { name: 'Message' });
    await user.type(box, 'On my way{Enter}');
    await waitFor(() => {
      expect(sent.some((s) => s.route === 'POST message' && (s.body as { text: string }).text === 'On my way')).toBe(true);
    });

    await user.type(box, 'bad msg{Enter}');
    expect(await screen.findByText('Too fast.')).toBeInTheDocument();
    expect(screen.getByText('bad msg')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();

    // Phone: Enter starts a newline instead of sending.
    desktop = false;
    renderAt('/trips/5?tab=messages');
    const boxes = await screen.findAllByRole('textbox', { name: 'Message' });
    const phoneBox = boxes.at(-1) as HTMLTextAreaElement;
    const countBefore = sent.filter((s) => s.route === 'POST message').length;
    await user.type(phoneBox, 'line 1{Enter}line 2');
    expect(sent.filter((s) => s.route === 'POST message')).toHaveLength(countBefore);
    expect(phoneBox.value).toBe('line 1\nline 2');
  });

  it('shows QuestionPanel above messages, red overdue box with What to do, remove menu, and mute toggle', async () => {
    let t = samTrip({
      people: [person(SAM, { role: 'maker' }), person(DALE)],
      question: question(),
      now: [status(DALE, { late: late(SEARCH) })],
    });
    useTripServer(() => t, {
      log: () => [
        logLine(1, 'Dale is 3 hours overdue.', { kind: 'told', about: DALE, by: null, at: '2026-12-27T19:00:00.000Z', rev: 1 }),
        msg(2, DALE, 'Check https://example.org/map', '2026-12-27T19:05:00.000Z', { rev: 2 }),
        msg(3, SAM, '', '2026-12-27T19:06:00.000Z', { rev: 3, removed: true }),
      ],
      answer: (route) => {
        if (route === 'PUT me') {
          t = { ...t, muted: true };
          return HttpResponse.json({ trip: t });
        }
        return undefined;
      },
    });
    const user = userEvent.setup();
    renderAt('/trips/5?tab=messages');

    // QuestionPanel stands above the log.
    const ask = await screen.findByRole('region', { name: 'Are you back at Camp, site 14?' });
    const log = await screen.findByRole('log', { name: 'Messages' });
    expect(ask.compareDocumentPosition(log) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    expect(within(log).getByText('Dale is 3 hours overdue.')).toBeInTheDocument();
    expect(within(log).getByRole('link', { name: 'https://example.org/map' })).toHaveAttribute(
      'href',
      'https://example.org/map',
    );
    expect(within(log).getByText('Message removed')).toBeInTheDocument();

    // Mute toggle calls PUT /me with muted: true.
    await user.click(screen.getByRole('button', { name: 'Mute this trip' }));
    await waitFor(() => {
      expect(sent.some((s) => s.route === 'PUT me' && (s.body as { muted?: boolean }).muted === true)).toBe(true);
    });
    expect(await screen.findByText('Message notifications are muted. Overdue safety notices still come through.')).toBeInTheDocument();

    // Maker can remove Dale's message.
    await user.click(screen.getByRole('button', { name: 'Message options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Remove message', hidden: true }));
    await waitFor(() => {
      expect(sent.some((s) => s.route === 'DELETE message 2')).toBe(true);
    });

    // "What to do" opens the Plan tab.
    await user.click(within(log).getByRole('button', { name: 'What to do' }));
    expect(await screen.findByRole('region', { name: 'Right now' })).toBeInTheDocument();
  });

  it('loads earlier messages when has_more is true', async () => {
    const t = samTrip({ people: [person(SAM, { role: 'maker' }), person(DALE)] });
    useTripServer(() => t);
    server.use(
      http.get('*/api/trips/:id/changes', ({ request }) => {
        const before = new URL(request.url).searchParams.get('before');
        if (before === '2') {
          return HttpResponse.json({
            rev: t.rev,
            plan_changed: false,
            events: [msg(1, DALE, 'Old message', '2026-12-27T18:00:00.000Z', { rev: 1 })],
            removed: [],
            has_more: false,
          });
        }
        return HttpResponse.json({
          rev: t.rev,
          plan_changed: false,
          events: [msg(2, DALE, 'Newer message', '2026-12-27T19:00:00.000Z', { rev: 2 })],
          removed: [],
          has_more: true,
        });
      }),
    );
    const user = userEvent.setup();
    renderAt('/trips/5?tab=messages');

    expect(await screen.findByText('Newer message')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Earlier messages' }));
    expect(await screen.findByText('Old message')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Earlier messages' })).not.toBeInTheDocument();
  });

  it('shows online text, typing dots outside the polite log, and Online on People tab', async () => {
    const t = samTrip({ people: [person(SAM, { role: 'maker' }), person(DALE)] });
    useTripServer(() => t);
    const live: TripLiveState = {
      connected: true,
      onlineIds: new Set([DALE.id]),
      typingIds: new Set([DALE.id]),
      sendMessage: () => Promise.resolve('sent'),
      sendSeen: () => true,
      sendTyping: vi.fn(),
      liveEvents: [],
    };
    const queryClient = createQueryClient({ retry: false });
    const { QueryClientProvider } = await import('@tanstack/react-query');
    render(
      <QueryClientProvider client={queryClient}>
        <MantineProvider>
          <MessagesTab trip={t} waiting={[]} noSignal={false} live={live} onOpenPlan={vi.fn()} />
          <PeopleTab
            trip={t}
            me={SAM.id}
            onlineIds={live.onlineIds}
            onYourDates={vi.fn()}
            onInvite={vi.fn()}
            onOverdueInfo={vi.fn()}
            onFollow={vi.fn()}
          />
        </MantineProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByText('Online: Dale')).toBeInTheDocument();
    const typing = screen.getByText('Dale is typing');
    expect(typing.closest('[aria-live="off"]')).not.toBeNull();
    expect(screen.getByRole('listitem', { name: 'Dale Hughes' })).toHaveTextContent('Online');
  });
});
