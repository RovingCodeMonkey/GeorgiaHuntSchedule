import type { FriendSearchResponse, FriendsResponse } from '@ga-hunts/api/rpc';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { initials, phoneLabel } from '../../src/friends/people';
import { accountHandlers, huntInvite, INVITE_CONFIG, invitesHandlers, meHandler, meUser } from '../msw/auth';

const hunter = meUser({ id: 'u1', role: 'user', staff: false, email: 'sam@example.org', name: 'Sam Hunter' });
const lee = { id: 'u2', name: 'Lee Woods', image: null };
const jo = { id: 'u3', name: 'Jo Pine', image: null };
const since = '2026-12-01T10:00:00.000Z';

const NOBODY: FriendsResponse = { friends: [], incoming: [], outgoing: [] };
const NO_RESULTS: FriendSearchResponse = { query_kind: 'email', results: [] };

/** Bodies the page sent, by "METHOD path". */
const sent: { route: string; body: unknown }[] = [];

const server = setupServer(meHandler());

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  server.resetHandlers();
  sent.length = 0;
});
afterAll(() => {
  server.close();
});

function friendHandlers(lists: FriendsResponse, search: FriendSearchResponse) {
  return [
    meHandler({ config: INVITE_CONFIG, user: hunter }),
    http.get('*/api/me/friends', () => HttpResponse.json(lists)),
    http.post('*/api/me/friends/search', async ({ request }) => {
      sent.push({ route: 'search', body: await request.json() });
      return HttpResponse.json(search);
    }),
    http.post('*/api/me/friends/requests', async ({ request }) => {
      sent.push({ route: 'request', body: await request.json() });
      return HttpResponse.json({ outcome: 'sent' });
    }),
    http.post('*/api/me/friends/requests/:userId/accept', ({ params }) => {
      sent.push({ route: 'accept', body: params.userId });
      return HttpResponse.json({ ...NOBODY, friends: [{ user: jo, since }] });
    }),
    http.post('*/api/me/friends/invite', async ({ request }) => {
      sent.push({ route: 'invite', body: await request.json() });
      return HttpResponse.json({ status: 'sent' });
    }),
    // No hunt invites unless a test puts its own handlers first.
    ...invitesHandlers().handlers,
  ];
}

function renderAt(url: string): void {
  render(<App router={createAppRouter(url)} queryClient={createQueryClient({ retry: false })} />);
}

describe('people helpers', () => {
  it('makes initials and phone labels', () => {
    expect(initials('Lee  Woods Jr')).toBe('LW');
    expect(initials('', 'sam@example.org')).toBe('S');
    expect(phoneLabel('+14045551234')).toBe('(404) 555-1234');
    expect(phoneLabel(null)).toBe('');
  });
});

describe('Friends page', () => {
  it('finds someone by email and sends a friend request', async () => {
    server.use(...friendHandlers(NOBODY, { query_kind: 'email', results: [{ ...lee, relation: 'none' }] }));
    const user = userEvent.setup();
    renderAt('/friends');

    expect(await screen.findByRole('heading', { name: 'Friends', level: 1 })).toBeInTheDocument();
    expect(await screen.findByText('No friends yet')).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'Email, phone or name' }), 'lee@example.org');
    await user.click(screen.getByRole('button', { name: 'Search' }));

    const found = await screen.findByRole('list', { name: 'People found' });
    expect(within(found).getByText('Lee Woods')).toBeInTheDocument();
    await user.click(within(found).getByRole('button', { name: 'Add friend' }));
    await waitFor(() => {
      expect(sent).toContainEqual({ route: 'request', body: { user_id: 'u2' } });
    });
    expect(sent).toContainEqual({ route: 'search', body: { query: 'lee@example.org' } });
  });

  it('offers a site invitation when an email finds no one', async () => {
    server.use(...friendHandlers(NOBODY, { query_kind: 'email', results: [] }));
    const user = userEvent.setup();
    renderAt('/friends');

    await user.type(await screen.findByRole('textbox', { name: 'Email, phone or name' }), 'new@example.org');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await user.type(await screen.findByRole('textbox', { name: 'Their name (optional)' }), 'Pat New');
    await user.click(screen.getByRole('button', { name: 'Invite them to the site' }));

    expect(await screen.findByText(/Invitation sent/)).toBeInTheDocument();
    expect(sent).toContainEqual({ route: 'invite', body: { email: 'new@example.org', name: 'Pat New' } });
  });

  it('explains a search that is too short', async () => {
    server.use(...friendHandlers(NOBODY, { query_kind: null, results: [] }));
    const user = userEvent.setup();
    renderAt('/friends');
    await user.type(await screen.findByRole('textbox', { name: 'Email, phone or name' }), 'al');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText(/at least 3 letters of a name/)).toBeInTheDocument();
  });

  it('accepts an incoming request and shows the count on the avatar', async () => {
    server.use(
      // First match wins: this /api/me replaces the one in friendHandlers.
      meHandler({
        config: INVITE_CONFIG,
        user: { ...hunter, notices: { friend_requests: 1, hunt_invites: 0, trip_invites: 0 } },
      }),
      ...friendHandlers(
        { friends: [{ user: lee, since }], incoming: [{ user: jo, since }], outgoing: [] },
        { query_kind: 'email', results: [] },
      ),
    );
    const user = userEvent.setup();
    renderAt('/friends');

    expect(await screen.findByRole('button', { name: 'Account menu (1 friend request)' })).toBeInTheDocument();
    const requests = await screen.findByRole('region', { name: 'Friend requests' });
    expect(within(requests).getByText('Jo Pine')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Your friends' })).getByText('Lee Woods')).toBeInTheDocument();

    await user.click(within(requests).getByRole('button', { name: 'Accept' }));
    await waitFor(() => {
      expect(sent).toContainEqual({ route: 'accept', body: 'u3' });
    });
    expect(
      await within(screen.getByRole('region', { name: 'Your friends' })).findByText('Jo Pine'),
    ).toBeInTheDocument();
  });
});

describe('Account page friend settings', () => {
  it('saves the phone and the friend switches', async () => {
    const saved: unknown[] = [];
    server.use(
      meHandler({ config: INVITE_CONFIG, user: hunter }),
      ...accountHandlers(hunter),
      http.put('*/api/me/profile', async ({ request }) => {
        const body = await request.json();
        saved.push(body);
        return HttpResponse.json({
          share_marks: true,
          email_notices: true,
          allow_nearby_asks: false,
          receive_nearby_asks: false,
          ...(body as object),
          phone: '+14045551234',
        });
      }),
    );
    const user = userEvent.setup();
    renderAt('/account');

    const section = await screen.findByRole('region', { name: 'Friends' });
    await user.type(await within(section).findByRole('textbox', { name: /Phone number/ }), '404 555 1234');
    await user.click(within(section).getByRole('switch', { name: 'Let people find me by name' }));
    await user.click(within(section).getByRole('button', { name: 'Save friend settings' }));

    await waitFor(() => {
      // What was changed, and nothing else.
      expect(saved).toEqual([{ phone: '404 555 1234', findable_by_name: true }]);
    });

    // The phone comes back in another spelling: left as it stands, it isn't sent again.
    expect(await within(section).findByDisplayValue('(404) 555-1234')).toBeInTheDocument();
    await user.click(within(section).getByRole('switch', { name: /^Share my Interested/ }));
    await user.click(within(section).getByRole('button', { name: 'Save friend settings' }));
    await waitFor(() => {
      expect(saved[1]).toEqual({ share_marks: false });
    });
  });

  it('refuses a phone that is not a US number before sending it', async () => {
    server.use(meHandler({ config: INVITE_CONFIG, user: hunter }), ...accountHandlers(hunter));
    const user = userEvent.setup();
    renderAt('/account');
    const section = await screen.findByRole('region', { name: 'Friends' });
    await user.type(await within(section).findByRole('textbox', { name: /Phone number/ }), '555-1234');
    await user.click(within(section).getByRole('button', { name: 'Save friend settings' }));
    expect(await within(section).findByText('Enter a 10-digit US phone number')).toBeInTheDocument();
  });

  it('accepts a hunt invite and shows the invites the user sent', async () => {
    const invites = invitesHandlers({
      incoming: [huntInvite({ note: 'Stand 4 is yours' })],
      outgoing: [
        huntInvite({
          id: 2,
          from_user: { id: 'u1', name: 'Sam Hunter', image: null },
          to_user: jo,
          days: null,
          status: 'accepted',
        }),
      ],
    });
    server.use(
      meHandler({
        config: INVITE_CONFIG,
        user: { ...hunter, notices: { friend_requests: 0, hunt_invites: 1, trip_invites: 0 } },
      }),
      ...invites.handlers,
      ...friendHandlers({ friends: [{ user: lee, since }], incoming: [], outgoing: [] }, NO_RESULTS),
    );
    const user = userEvent.setup();
    renderAt('/friends');

    expect(await screen.findByRole('button', { name: 'Account menu (1 hunt invite)' })).toBeInTheDocument();
    const section = await screen.findByRole('region', { name: 'Hunt invites' });
    const incoming = within(section).getByRole('group', {
      name: 'Lee Woods invited you: Deer · Archery · Allatoona WMA',
    });
    expect(within(incoming).getByText('Oct 3–6')).toBeInTheDocument();
    expect(within(incoming).getByText('“Stand 4 is yours”')).toBeInTheDocument();
    const outgoing = within(section).getByRole('group', { name: /^You invited Jo Pine/ });
    expect(within(outgoing).getByText('Accepted')).toBeInTheDocument();
    expect(within(outgoing).getByText('Whole hunt · Sep 12 – Oct 16, 2026')).toBeInTheDocument();

    await user.click(within(incoming).getByRole('button', { name: 'Accept' }));
    expect(await screen.findByText(/marked Going for those days/)).toBeInTheDocument();
    expect(invites.state.answered).toEqual(['accept 1']);
    await waitFor(() => {
      expect(within(section).queryByText(/Lee Woods invited you/)).not.toBeInTheDocument();
    });
  });
});
