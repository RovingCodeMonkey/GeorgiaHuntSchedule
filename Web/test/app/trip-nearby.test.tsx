/**
 * Stage 4 ("Have you seen Sam?") UI tests:
 * - Account's "Asking nearby groups" card has explicit opt-in switches (`allow_nearby_asks`, `receive_nearby_asks`)
 * - MissingPanel shows "Ask other groups" when eligible and opens AskSheet with recipient count and privacy note
 * - SeenPage displays minimal info, submits sighting, and supports Report modal
 * - StopAskPage reads `#<key>` from hash and posts to `/api/nearby/stop`
 */
import type { NearbyAskViewDto } from '@ga-hunts/api/rpc';
import { notifications } from '@mantine/notifications';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import {
  accountHandlers,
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
  window.history.replaceState(null, '', '/');
});
afterAll(() => {
  server.close();
});

function renderAt(url: string): ReturnType<typeof createQueryClient> {
  const queryClient = createQueryClient({ retry: false });
  render(<App router={createAppRouter(url)} queryClient={queryClient} />);
  return queryClient;
}

describe('nearby asks UI', () => {
  /** The site's record of the settings: a change names what it changes, and the answer has all of them. */
  function profileOnSite(over: Record<string, unknown> = {}) {
    const site = {
      record: {
        phone: null,
        findable_by_name: false,
        share_marks: true,
        email_notices: true,
        allow_nearby_asks: false,
        receive_nearby_asks: false,
        ...over,
      } as Record<string, unknown>,
      puts: [] as Record<string, unknown>[],
      /** Each waits for these before it is answered, in turn. */
      holds: [] as Promise<void>[],
    };
    const user = meUser({ id: SAM.id, role: 'user', staff: false, name: SAM.name });
    server.use(
      meHandler({ config: INVITE_CONFIG, user }),
      http.get('*/api/me/profile', () => HttpResponse.json(site.record)),
      http.put('*/api/me/profile', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        site.puts.push(body);
        site.record = { ...site.record, ...body };
        const answer = site.record;
        await site.holds.shift();
        return HttpResponse.json(answer);
      }),
      ...accountHandlers(user),
      ...marksHandlers().handlers,
      ...freeDaysHandlers().handlers,
      ...invitesHandlers().handlers,
      friendsHandler(),
    );
    return site;
  }
  const ALLOW = /^Let others ask nearby groups if I’m overdue/;

  it('shows explicit opt-in switches (default off) in a card of their own on the account page', async () => {
    const site = profileOnSite();
    const user = userEvent.setup();
    renderAt('/account');

    const allow = await screen.findByLabelText(/Let others ask nearby groups if I’m overdue/i);
    const receive = screen.getByLabelText(/Let nearby groups ask me if someone is overdue/i);
    expect(allow).not.toBeChecked();
    expect(receive).not.toBeChecked();

    await user.click(allow);
    await user.click(receive);
    await user.click(screen.getByRole('button', { name: 'Save nearby settings' }));

    await waitFor(() => {
      expect(site.puts).toEqual([{ allow_nearby_asks: true, receive_nearby_asks: true }]);
    });

    // The Friends card is saved by itself, and says nothing about these.
    await user.click(screen.getByRole('switch', { name: /by name/i }));
    await user.click(screen.getByRole('button', { name: 'Save friend settings' }));
    await waitFor(() => {
      expect(site.puts[1]).toEqual({ findable_by_name: true });
    });
  });

  it('stays off when it was switched off on a trip after Account was loaded', async () => {
    const site = profileOnSite({ allow_nearby_asks: true });
    const trip = () => samTrip({ allow_nearby_asks: site.record.allow_nearby_asks === true });
    server.use(
      ...tripHandlers(trip, sent, {
        answer: (route) => {
          if (route === 'PUT me') site.record = { ...site.record, allow_nearby_asks: false };
          return undefined;
        },
      }),
      http.get('*/api/public-lands/:id', () => HttpResponse.json(null)),
    );
    const user = userEvent.setup();
    const router = createAppRouter('/account');
    render(<App router={router} queryClient={createQueryClient({ retry: false })} />);
    expect(await screen.findByRole('switch', { name: ALLOW })).toBeChecked();

    await act(() => router.navigate({ to: '/trips/$tripId', params: { tripId: '5' } }));
    await user.click(await screen.findByRole('tab', { name: 'People' }));
    await user.click(await screen.findByRole('button', { name: /^Change what the others see/ }));
    const sheet = within(await screen.findByRole('dialog', { name: 'If you’re overdue' }));
    await user.click(sheet.getByRole('switch', { name: ALLOW }));
    await user.click(sheet.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(sent[0]?.body).toMatchObject({ allow_nearby_asks: false });
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'If you’re overdue' })).not.toBeInTheDocument();
    });

    await act(() => router.navigate({ to: '/account' }));
    expect(await screen.findByRole('switch', { name: ALLOW })).not.toBeChecked();
    await user.click(screen.getByRole('switch', { name: /by name/i }));
    await user.click(screen.getByRole('button', { name: 'Save friend settings' }));
    await waitFor(() => {
      expect(site.puts).toEqual([{ findable_by_name: true }]);
    });
    expect(site.record.allow_nearby_asks).toBe(false);
  });

  it('stays off when the Friends card is saved before the answer to switching it off', async () => {
    const site = profileOnSite({ allow_nearby_asks: true });
    let answer: () => void = () => undefined;
    site.holds.push(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const user = userEvent.setup();
    renderAt('/account');
    await user.click(await screen.findByRole('switch', { name: ALLOW }));
    await user.click(screen.getByRole('button', { name: 'Save nearby settings' }));
    await waitFor(() => {
      expect(site.puts).toHaveLength(1);
    });
    await user.click(screen.getByRole('switch', { name: /by name/i }));
    await user.click(screen.getByRole('button', { name: 'Save friend settings' }));
    expect(await screen.findByText('Friend settings saved')).toBeInTheDocument();
    // The first save is answered last, with the record as it was before the second.
    act(answer);
    expect(await screen.findByText('Nearby settings saved')).toBeInTheDocument();
    expect(site.puts).toEqual([{ allow_nearby_asks: false }, { findable_by_name: true }]);
    expect(site.record).toMatchObject({ allow_nearby_asks: false, findable_by_name: true });
    expect(screen.getByRole('switch', { name: ALLOW })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: /by name/i })).toBeChecked();
  });

  it('sends only what was switched here, when another device switched the other off meanwhile', async () => {
    const site = profileOnSite({ allow_nearby_asks: true });
    const user = userEvent.setup();
    renderAt('/account');
    expect(await screen.findByRole('switch', { name: ALLOW })).toBeChecked();
    site.record = { ...site.record, allow_nearby_asks: false };
    await user.click(screen.getByRole('switch', { name: /^Let nearby groups ask me/ }));
    await user.click(screen.getByRole('button', { name: 'Save nearby settings' }));
    await waitFor(() => {
      expect(site.puts).toEqual([{ receive_nearby_asks: true }]);
    });
    // And the card shows it as it is.
    await waitFor(() => {
      expect(screen.getByRole('switch', { name: ALLOW })).not.toBeChecked();
    });
  });

  it('leaves out of the nearby card’s save what is only typed in the Friends card', async () => {
    const site = profileOnSite();
    renderAt('/account');
    const clicker = userEvent.setup();
    await clicker.click(await screen.findByRole('switch', { name: /by name/i }));
    await clicker.click(screen.getByLabelText(/Let nearby groups ask me if someone is overdue/i));
    await clicker.click(screen.getByRole('button', { name: 'Save nearby settings' }));
    await waitFor(() => {
      expect(site.puts).toEqual([{ receive_nearby_asks: true }]);
    });
    // What was typed there is still there.
    expect(screen.getByRole('switch', { name: /by name/i })).toBeChecked();
  });

  it('offers to try again when a request can’t be loaded', async () => {
    let answers = false;
    server.use(
      meHandler({ config: INVITE_CONFIG, user: meUser({ id: 'will', role: 'user', staff: false, name: 'Will' }) }),
      http.get('*/api/nearby/7', () =>
        answers
          ? HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'Gone' } }, { status: 404 })
          : HttpResponse.json({ error: { code: 'INTERNAL', message: 'Boom' } }, { status: 500 }),
      ),
    );
    renderAt('/trips/seen/7');
    const again = await screen.findByRole('button', { name: 'Try again' });
    answers = true;
    await userEvent.click(again);
    // One that is gone stays gone: nothing to try.
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    });
  });

  it('opens AskSheet from MissingPanel, asks once who is nearby, and sends a nearby request', async () => {
    let posted = false;
    let asked = 0;
    const t = samTrip({
      me: person(DALE, { role: 'member' }),
      people: [person(SAM, { role: 'maker' }), person(DALE, { role: 'member' })],
      now: [
        {
          user_id: SAM.id,
          state: 'leaving',
          place: { kind: 'words', item_id: null, name: 'Trailhead', area: null },
          since: new Date(Date.now() - 6 * 3600_000).toISOString(),
          back_by: new Date(Date.now() - 4 * 3600_000).toISOString(),
          heard: null,
          received_at: null,
          by_phone: false,
          vehicle: null,
          late: {
            what: 'back',
            at: new Date(Date.now() - 4 * 3600_000).toISOString(),
            place: null,
            asked_at: new Date(Date.now() - 4 * 3600_000).toISOString(),
            overdue_at: new Date(Date.now() - 3 * 3600_000).toISOString(),
            told_at: new Date(Date.now() - 3600_000).toISOString(),
            search: {
              phone: { lat: 33.5, lon: -83.5, accuracy_m: 15, at: new Date(Date.now() - 6 * 3600_000).toISOString() },
              counties: ['Greene'],
              last_online_at: null,
              contact: { phone: '+14045550199', vehicle: 'White F-150', tag: 'GA-1234' },
              nearby_ask: null,
              sightings: [],
              can_ask_nearby: true,
            },
          },
        },
      ],
    });
    server.use(
      meHandler({ config: INVITE_CONFIG, user: meUser({ id: DALE.id, role: 'user', staff: false, name: DALE.name }) }),
      ...tripHandlers(() => t, sent),
      http.get('*/api/trips/:id/people/:userId/ask', () => {
        asked += 1;
        return HttpResponse.json({
          eligible: true,
          reason: null,
          code: null,
          first_name: 'Sam',
          area_label: 'Greene County',
          overdue_since: new Date(Date.now() - 4 * 3600_000).toISOString(),
          vehicle_line: 'White F-150, tag ending 234',
          other_groups: 2,
          hunters: 1,
          recipient_count: 3,
          existing_ask_id: null,
        });
      }),
      http.post('*/api/trips/:id/people/:userId/ask', () => {
        posted = true;
        return HttpResponse.json({ ask_id: 9, recipient_count: 3, other_groups: 2, hunters: 1 });
      }),
      http.get('*/api/public-lands/:id', () => HttpResponse.json(null)),
      ...marksHandlers().handlers,
      ...freeDaysHandlers().handlers,
      ...invitesHandlers().handlers,
      friendsHandler(),
    );

    const user = userEvent.setup();
    const queryClient = renderAt('/trips/5');

    await user.click(await screen.findByRole('button', { name: 'Ask other groups' }));
    const dialog = await screen.findByRole('dialog', { name: /Ask other groups near Greene County/i });
    expect(dialog).toHaveTextContent('2 other groups and 1 hunter');
    expect(dialog).toHaveTextContent('White F-150, tag ending 234');
    // The page under it is drawn again, as it is whenever the trip or the time moves.
    act(() => {
      queryClient.setQueryData(['trip', t.id], { ...t, rev: t.rev + 1 });
    });
    act(() => {
      queryClient.setQueryData(['trip', t.id], { ...t, rev: t.rev + 2 });
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(asked).toBe(1);
    await user.click(within(dialog).getByRole('button', { name: 'Send request' }));

    await waitFor(() => {
      expect(posted).toBe(true);
    });
  });

  it('renders SeenPage, submits a sighting answer, and submits a report', async () => {
    const baseAsk: NearbyAskViewDto = {
      id: 7,
      status: 'open',
      first_name: 'Sam',
      area_label: 'Greene County',
      overdue_since: '2026-12-27T14:00:00.000Z',
      vehicle_line: 'White F-150, tag ending 234',
      requested_by_kind: 'member',
      requested_at: '2026-12-27T17:00:00.000Z',
      closed_at: null,
      my_answer: null,
      reported: false,
    };
    let answered: { saw: string; place_words?: string } | null = null;
    let reportedReason: string | null = null;
    server.use(
      meHandler({ config: INVITE_CONFIG, user: meUser({ id: 'will', role: 'user', staff: false, name: 'Will' }) }),
      http.get('*/api/nearby/7', () => HttpResponse.json({ ask: baseAsk })),
      http.post('*/api/nearby/7', async ({ request }) => {
        answered = (await request.json()) as { saw: string; place_words?: string };
        return HttpResponse.json({
          saved: true,
          ask: {
            ...baseAsk,
            my_answer: {
              saw: answered.saw as 'person' | 'vehicle' | 'neither',
              at: '2026-12-27T18:00:00.000Z',
              place_words: answered.place_words ?? '',
              note: '',
              answered_at: '2026-12-27T18:00:00.000Z',
            },
          },
        });
      }),
      http.post('*/api/nearby/7/report', async ({ request }) => {
        const body = (await request.json()) as { reason: string };
        reportedReason = body.reason;
        return HttpResponse.json({ reported: true });
      }),
      ...marksHandlers().handlers,
      ...freeDaysHandlers().handlers,
      ...invitesHandlers().handlers,
      friendsHandler(),
    );

    const user = userEvent.setup();
    renderAt('/trips/seen/7');

    expect(await screen.findByRole('heading', { level: 1, name: 'Have you seen Sam?' })).toBeInTheDocument();
    expect(screen.getByText(/Greene County/)).toBeInTheDocument();
    await user.click(screen.getByLabelText('I saw their vehicle'));
    await user.type(screen.getByLabelText(/Where\?/i), 'Gate 4');
    await user.click(screen.getByRole('button', { name: 'Send answer' }));

    await waitFor(() => {
      expect(answered).toMatchObject({ saw: 'vehicle', place_words: 'Gate 4' });
    });
    expect(await screen.findByText(/Saw their vehicle/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Report this request' }));
    const reportDialog = await screen.findByRole('dialog', { name: 'Report this request' });
    await user.type(within(reportDialog).getByLabelText(/Why are you reporting/i), 'Spam');
    await user.click(within(reportDialog).getByRole('button', { name: 'Send report' }));

    await waitFor(() => {
      expect(reportedReason).toBe('Spam');
    });
    // One report each: the button gives way to the fact.
    expect(await screen.findByText('You reported this request.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Report this request' })).not.toBeInTheDocument();
  });

  it('stops a request on StopAskPage using the signed key in the URL hash', async () => {
    let sentKey: string | null = null;
    server.use(
      meHandler(),
      http.post('*/api/nearby/stop', async ({ request }) => {
        const body = (await request.json()) as { key: string };
        sentKey = body.key;
        return HttpResponse.json({ stopped: true, already_closed: false });
      }),
    );

    const user = userEvent.setup();
    renderAt('/t/stop-ask#signed-stop-key-123');

    await user.click(await screen.findByRole('button', { name: 'Stop this request' }));
    await waitFor(() => {
      expect(sentKey).toBe('signed-stop-key-123');
    });
    expect(await screen.findByText(/Stopped\. Everyone who was asked has been sent an update\./)).toBeInTheDocument();
  });
});
