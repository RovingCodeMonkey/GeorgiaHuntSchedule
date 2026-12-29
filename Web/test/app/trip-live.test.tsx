/** An open trip over its live connection: what counts as unread, what others have seen, and a sign-in that ended. */
import type { MeUser, TripDto } from '@ga-hunts/api/rpc';
import { WS_CLOSE, type LiveEventDto, type ServerLiveFrame } from '@ga-hunts/api/trip-live';
import { act, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import {
  freeDaysHandlers,
  friendsHandler,
  INVITE_CONFIG,
  invitesHandlers,
  marksHandlers,
  meHandler,
  meUser,
} from '../msw/auth';
import { DALE, person, SAM, samTrip, tripHandlers, type Sent } from '../msw/trips';

vi.mock('../../src/components/trips/TripMap', () => ({ default: () => <div>Trip map</div> }));

const sockets: Socket[] = [];
/** The site's end of the connection. */
class Socket {
  static readonly OPEN = 1;
  readyState = 1;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: { readonly data: string }) => void) | null = null;
  onclose: ((event: { readonly code: number; readonly reason: string }) => void) | null = null;
  readonly send = vi.fn();
  readonly close = vi.fn();
  constructor() {
    sockets.push(this);
  }
  async say(frame: ServerLiveFrame): Promise<void> {
    await act(async () => {
      this.onmessage?.({ data: JSON.stringify(frame) });
      // TanStack Query tells the page a moment later.
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
  end(code: number): void {
    act(() => {
      this.onclose?.({ code, reason: '' });
    });
  }
}

const sent: Sent[] = [];
const server = setupServer();
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  vi.unstubAllGlobals();
  server.resetHandlers();
  sockets.length = 0;
  sent.length = 0;
});
afterAll(() => {
  server.close();
});

const sam: MeUser = meUser({ id: SAM.id, role: 'user', staff: false, name: SAM.name });
const onTrip = (): TripDto => {
  const me = person(SAM, { role: 'maker', seen_rev: 3 });
  return samTrip({ rev: 3, me, people: [me, person(DALE, { seen_rev: 1 })] });
};

/** The trip's page, with its connection open. */
async function openTrip(): Promise<Socket> {
  server.use(
    meHandler({ config: INVITE_CONFIG, user: sam }),
    ...tripHandlers(onTrip, sent),
    http.get('*/api/public-lands/:id', () => HttpResponse.json(null)),
    ...marksHandlers().handlers,
    ...freeDaysHandlers().handlers,
    ...invitesHandlers().handlers,
    friendsHandler(),
  );
  // After MSW, which puts its own in the browser's place for the handlers above.
  vi.stubGlobal('WebSocket', Socket);
  render(<App router={createAppRouter('/trips/5')} queryClient={createQueryClient({ retry: false })} />);
  await screen.findByRole('tab', { name: 'Messages' });
  await waitFor(() => {
    expect(sockets).toHaveLength(1);
  });
  return opened(0);
}
function opened(index: number): Socket {
  const socket = sockets[index];
  if (!socket) throw new Error('no such connection');
  act(() => {
    socket.onopen?.({});
  });
  return socket;
}

const message = (id: number, rev: number, over: Partial<LiveEventDto> = {}): ServerLiveFrame => ({
  type: 'message',
  rev,
  event: {
    id,
    kind: 'message',
    about: DALE,
    by: DALE,
    text: 'Look at this',
    note: '',
    at: new Date().toISOString(),
    received_at: null,
    rev,
    removed: false,
    ...over,
  },
});
const unread = (): string => screen.getByRole('tab', { name: /Messages/ }).textContent;
const photo = (ready: boolean) => [{ id: 8, width: 800, height: 600, alt: '', ready }];

describe('the number on Messages', () => {
  it('counts a message once, though it comes again when its photo is in', async () => {
    const site = await openTrip();
    await site.say(message(41, 4, { photos: photo(false) }));
    expect(unread()).toBe('Messages1');
    await site.say(message(41, 5, { photos: photo(true) }));
    expect(unread()).toBe('Messages1');
    await site.say(message(42, 6));
    expect(unread()).toBe('Messages2');
  });

  it('never counts the photo of a message from before the page was opened', async () => {
    const site = await openTrip();
    await site.say(message(20, 4, { photos: photo(true) }));
    expect(unread()).toBe('Messages');
  });

  it('stays when this user writes from another device without having seen the others’', async () => {
    const site = await openTrip();
    await site.say(message(41, 4));
    await site.say(message(42, 5, { by: SAM, about: SAM }));
    expect(unread()).toBe('Messages1');
    // Seen there after all.
    await site.say({ type: 'seen', user_id: SAM.id, rev: 5 });
    expect(unread()).toBe('Messages');
  });
});

describe('a connection closed as signed out', () => {
  it('shows that the sign-in ended, with the way back, and asks for nothing more', async () => {
    const site = await openTrip();
    server.use(meHandler());
    site.end(WS_CLOSE.unauthorized);
    expect(await screen.findByText('You’re signed out')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login?redirect=%2Ftrips%2F5');
    expect(screen.queryByRole('tab', { name: 'Messages' })).not.toBeInTheDocument();
    expect(sockets).toHaveLength(1);
  });

  it('opens again when only another device signed out', async () => {
    const site = await openTrip();
    site.end(WS_CLOSE.unauthorized);
    await waitFor(() => {
      expect(sockets).toHaveLength(2);
    });
    await opened(1).say(message(41, 4));
    expect(unread()).toBe('Messages1');
  });
});
