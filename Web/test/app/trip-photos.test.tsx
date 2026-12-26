import type { TripDto, TripEventDto } from '@ga-hunts/api/rpc';
import { notifications } from '@mantine/notifications';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
import { DALE, logLine, person, SAM, samTrip, tripHandlers, type Sent } from '../msw/trips';

vi.mock('../../src/components/trips/TripMap', () => ({ default: () => <div>Trip map</div> }));

const sent: Sent[] = [];
const server = setupServer(meHandler());

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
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
});

function openMessages(trip: TripDto, lines: () => readonly TripEventDto[] = () => []): void {
  const sam = meUser({ id: SAM.id, role: 'user', staff: false, name: SAM.name });
  server.use(
    meHandler({ config: INVITE_CONFIG, user: sam }),
    ...tripHandlers(() => trip, sent, { log: lines }),
    http.get('*/api/public-lands/:id', () => HttpResponse.json(null)),
    ...marksHandlers().handlers,
    ...freeDaysHandlers().handlers,
    friendsHandler(),
    ...invitesHandlers().handlers,
  );
  window.history.replaceState({}, '', `/trips/${String(trip.id)}?tab=messages`);
  const router = createAppRouter();
  const queryClient = createQueryClient({ keepPublic: false });
  render(<App router={router} queryClient={queryClient} />);
}

describe('Messages tab photos', () => {
  it('shows "Photo on its way" placeholder for pending photos and opens lightbox with Save for ready photos', async () => {
    const user = userEvent.setup();
    const trip = samTrip({
      people: [person(SAM, { role: 'maker' }), person(DALE)],
    });
    openMessages(trip, () => [
      logLine(1, 'Pending shot', {
        kind: 'message',
        about: DALE,
        by: DALE,
        photos: [{ id: 101, width: 1600, height: 1200, alt: 'Deer trail', ready: false }],
      }),
      logLine(2, 'Sunrise at camp', {
        kind: 'message',
        about: DALE,
        by: DALE,
        photos: [{ id: 102, width: 1200, height: 800, alt: 'Camp sunrise', ready: true }],
      }),
    ]);

    expect(await screen.findByText('Photo on its way')).toBeInTheDocument();
    const openBtn = screen.getByRole('button', { name: 'Open Dale Hughes’s photo' });
    const thumbImg = within(openBtn).getByRole('img', { name: 'Camp sunrise' });
    expect(thumbImg).toHaveAttribute('src', '/api/trips/5/photos/102?size=thumb');

    await user.click(openBtn);
    const dialog = await screen.findByRole('dialog', { name: 'Photo from Dale Hughes' });
    expect(within(dialog).getByRole('link', { name: 'Save' })).toHaveAttribute(
      'href',
      '/api/trips/5/photos/102?download=1',
    );
  });

  it('shows the Save photos banner when a trip has ended and has photos', async () => {
    const trip = samTrip({
      ended_at: '2026-12-30T20:00:00.000Z',
      photo_count: 3,
    });
    openMessages(trip);

    expect(
      await screen.findByText('Messages and photos are deleted 90 days after everyone is home.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save photos' })).toBeInTheDocument();
  });
});
