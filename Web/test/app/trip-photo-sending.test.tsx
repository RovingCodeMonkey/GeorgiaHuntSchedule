/** Photos in a trip's conversation: sent with their words, kept when they can't go, and uploaded from any page. */
import { PAGE_USER_HEADER } from '@ga-hunts/api/page-user';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { useUiStore } from '../../src/state/ui';
import { keepPhotoUpload, pendingPhotoUploads } from '../../src/trips/phoneStore';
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
// jsdom draws no pictures.
const blob = new Blob(['jpeg'], { type: 'image/jpeg' });
vi.mock('../../src/trips/shrink', () => ({
  shrinkPhoto: () => Promise.resolve({ full: blob, thumb: blob, width: 800, height: 600 }),
}));

const sent: Sent[] = [];
const puts: string[] = [];
let refuse = false;
const server = setupServer();
/** Whose the messages were said to be. */
const named: (string | null)[] = [];
server.events.on('request:start', ({ request }) => {
  if (request.method === 'POST' && request.url.endsWith('/messages')) named.push(request.headers.get(PAGE_USER_HEADER));
});
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
const made: string[] = [];
const dropped: string[] = [];
beforeEach(() => {
  refuse = false;
  URL.createObjectURL = () => {
    made.push(`blob:${String(made.length)}`);
    return made.at(-1) ?? '';
  };
  URL.revokeObjectURL = (url) => {
    dropped.push(url);
  };
  server.use(
    meHandler({ config: INVITE_CONFIG, user: meUser({ id: SAM.id, role: 'user', staff: false, name: SAM.name }) }),
    // Before the trip's own, which takes a photo without a word.
    http.put('*/api/trips/5/photos/:photo', ({ params, request }) => {
      puts.push(`${String(params.photo)}${new URL(request.url).search}`);
      return HttpResponse.json({ photo: null });
    }),
    ...tripHandlers(() => samTrip({ people: [person(SAM, { role: 'maker' }), person(DALE)] }), sent, {
      answer: (route) => {
        if (route !== 'POST message') return undefined;
        if (refuse)
          return HttpResponse.json({ error: { code: 'RATE_LIMITED', message: 'Too fast.' } }, { status: 429 });
        const photos = [{ id: 8, width: 800, height: 600, alt: '', ready: false }];
        return HttpResponse.json({ trip: samTrip(), message: { id: 41, rev: 3, photos } });
      },
    }),
    http.get('*/api/public-lands/:id', () => HttpResponse.json(null)),
    ...marksHandlers().handlers,
    ...freeDaysHandlers().handlers,
    ...invitesHandlers().handlers,
    friendsHandler(),
  );
});
afterEach(() => {
  server.resetHandlers();
  for (const list of [sent, puts, made, dropped, named]) list.length = 0;
});
afterAll(() => {
  server.close();
});

const renderAt = (url: string) =>
  render(<App router={createAppRouter(url)} queryClient={createQueryClient({ retry: false })} />);

const pickPhoto = async (user: ReturnType<typeof userEvent.setup>): Promise<void> => {
  await screen.findByRole('button', { name: 'Add photos' });
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error('no file input');
  await user.upload(input, new File(['raw'], 'buck.jpg', { type: 'image/jpeg' }));
  await screen.findByRole('textbox', { name: 'Add a description' });
};

describe('a photo with words that the site doesn’t take', () => {
  it('stays whole in the list, and “Try again” sends both together, once', async () => {
    refuse = true;
    const user = userEvent.setup();
    renderAt('/trips/5?tab=messages');
    await pickPhoto(user);
    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'Look at him');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Too fast.')).toBeInTheDocument();
    // In one place: neither the words nor the photo are in the box again.
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
    expect(screen.queryByRole('textbox', { name: 'Add a description' })).not.toBeInTheDocument();

    refuse = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(puts).toEqual(['8?size=thumb', '8']);
    });
    const [first, second] = sent.filter((s) => s.route === 'POST message').map((s) => s.body);
    expect(second).toMatchObject({ text: 'Look at him', photos: [{ width: 800, height: 600 }] });
    expect((second as { client_id: string }).client_id).toBe((first as { client_id: string }).client_id);
    expect(screen.queryByText('Too fast.')).not.toBeInTheDocument();
    // The site refuses it when someone else is signed in in this browser by now.
    expect(named).toEqual([SAM.id, SAM.id]);
  });
});

describe('a photo not sent yet', () => {
  it('is there after a look at the plan, and the browser lets go of its picture meanwhile', async () => {
    const user = userEvent.setup();
    renderAt('/trips/5?tab=messages');
    await pickPhoto(user);
    await user.click(screen.getByRole('tab', { name: 'Plan' }));
    expect(made).toHaveLength(1);
    expect(dropped).toEqual(made);
    await user.click(screen.getByRole('tab', { name: 'Messages' }));
    expect(await screen.findByRole('textbox', { name: 'Add a description' })).toBeInTheDocument();
  });
});

describe('a photo still on the phone', () => {
  it('can be taken back while it can’t go: its user can’t sign out until then', async () => {
    const event = logLine(41, 'Look at him', {
      kind: 'message',
      photos: [{ id: 8, width: 800, height: 600, alt: '', ready: false }],
    });
    server.use(
      http.get('*/api/trips/5/changes', () =>
        HttpResponse.json({ rev: 3, plan_changed: false, events: [event], removed: [], has_more: false }),
      ),
      http.put('*/api/trips/5/photos/8', () => HttpResponse.error()),
    );
    const photo = { userId: SAM.id, tripId: 5, photoId: 8, thumb: blob, full: blob, attempts: 0, error: null };
    await keepPhotoUpload({ ...photo, key: '5/8' });
    act(() => {
      useUiStore.setState({ tripsOnPhone: true });
    });
    const user = userEvent.setup();
    renderAt('/trips/5?tab=messages');
    await user.click(await screen.findByRole('button', { name: 'Remove' }));
    await waitFor(async () => {
      expect(await pendingPhotoUploads()).toEqual([]);
    });
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
  });

  it('goes from any page of the site', async () => {
    const waits = {
      key: '5/8',
      userId: SAM.id,
      tripId: 5,
      photoId: 8,
      thumb: blob,
      full: blob,
      attempts: 1,
      error: null,
    };
    await keepPhotoUpload(waits);
    act(() => {
      useUiStore.setState({ tripsOnPhone: true });
    });
    renderAt('/trips');
    await waitFor(async () => {
      expect(puts).toEqual(['8?size=thumb', '8']);
      expect(await pendingPhotoUploads()).toEqual([]);
    });
  });
});
