import type { FriendDto, PublicLandDto, TripDto } from '@ga-hunts/api/rpc';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import type { PlacedSpot } from '../../src/components/trips/PinPlacer';
import {
  freeDaysHandlers,
  friendMark,
  friendMarksHandler,
  friendsHandler,
  huntMark,
  INVITE_CONFIG,
  invitesHandlers,
  marksHandlers,
  meHandler,
  meUser,
} from '../msw/auth';
import {
  DALE,
  huntPlan,
  KAYLA,
  MARCUS,
  NO_TRIPS,
  person,
  pinPlan,
  SAM,
  samTrip,
  tripHandlers,
  tripSummary,
  type Sent,
} from '../msw/trips';

// MapLibre needs WebGL, which jsdom lacks (e2e covers the map); the placer's stand-in puts the pin straight away.
vi.mock('../../src/components/trips/TripMap', () => ({ default: () => <div>Trip map</div> }));
vi.mock('../../src/components/trips/PinPlacer', () => ({
  default: ({ onPlace }: { readonly onPlace: (spot: PlacedSpot) => void }) => (
    <div role="dialog" aria-label="Where is it?">
      <button
        type="button"
        onClick={() => {
          onPlace({ lat: 30.75, lon: -84.85, radius_m: null });
        }}
      >
        Put it here
      </button>
    </div>
  ),
}));

const sent: Sent[] = [];
const server = setupServer(meHandler());

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-20T10:00:00'));
});
afterEach(() => {
  server.resetHandlers();
  sent.length = 0;
});
afterAll(() => {
  server.close();
  vi.useRealTimers();
});

const land = (id: number): Partial<PublicLandDto> => ({
  id,
  name: 'Lake Seminole WMA',
  locationType: 'WMA',
  point: { lat: 30.75, lon: -84.85 },
  outline: [],
});

/** Signed in as `who`, with this trip (as it is at each request), these friends and the list. */
function serve(
  who: FriendDto,
  trip: () => TripDto,
  friends: readonly FriendDto[] = [],
  options: Parameters<typeof tripHandlers>[2] = {},
  tripInvites = 0,
): void {
  const user = meUser({
    id: who.id,
    role: 'user',
    staff: false,
    email: 'someone@example.org',
    name: who.name,
    notices: { friend_requests: 0, hunt_invites: 0, trip_invites: tripInvites },
  });
  server.use(
    meHandler({ config: INVITE_CONFIG, user }),
    ...tripHandlers(trip, sent, options),
    http.get('*/api/public-lands/:id', ({ params }) => HttpResponse.json(land(Number(params.id)))),
    ...marksHandlers([
      huntMark({
        hunt_id: 103,
        location_name: 'Chickasawhatchee WMA',
        start_date: '2026-12-01',
        end_date: '2027-01-15',
        days: [{ from: '2026-12-27', to: '2026-12-27' }],
      }),
    ]).handlers,
    ...freeDaysHandlers([{ from: '2026-12-30', to: '2027-01-02' }]).handlers,
    ...invitesHandlers().handlers,
    friendsHandler(friends),
  );
}

function renderAt(url: string): ReturnType<typeof userEvent.setup> {
  render(<App router={createAppRouter(url)} queryClient={createQueryClient({ retry: false })} />);
  return userEvent.setup();
}

const maker = person(SAM, { role: 'maker' });
const dale = person(DALE, { role: 'editor' });
const marcus = person(MARCUS, { from: '2026-12-27', to: '2026-12-28' });
const invited = person(KAYLA, {
  status: 'invited',
  joined_at: null,
  invited_by: SAM,
  invited_at: '2026-12-20T09:00:00',
  note: 'Room in camp for one more.',
});
const camp = pinPlan(10, { days: [{ from: '2026-12-26', to: '2026-12-28' }], people: [SAM.id, DALE.id] });

/** The trip with Dale (who can edit it), Marcus (there Dec 27–28) and Kayla (invited), as `me` sees it. */
function group(me = maker, over: Partial<TripDto> = {}): TripDto {
  const trip = samTrip();
  return { ...trip, me, people: [maker, dale, marcus, invited], plans: [...trip.plans, camp], ...over };
}

/** The People tab, opened. */
async function peopleTab(user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  await user.click(await screen.findByRole('tab', { name: 'People' }));
  return screen.findByRole('region', { name: 'On this trip' });
}

describe('People tab', () => {
  it('lists everyone with their own dates, and who has not answered', async () => {
    serve(SAM, group);
    const user = renderAt('/trips/5');
    expect(await screen.findByText('Kayla hasn’t answered')).toBeInTheDocument();
    const people = await peopleTab(user);
    const row = (name: string): HTMLElement => within(people).getByRole('listitem', { name });
    expect(row('Sam Hunter')).toHaveTextContent('Made this trip · Dec 26–30');
    expect(row('Dale Hughes')).toHaveTextContent('Dec 26–30 · can edit the trip');
    expect(row('Marcus Reed')).toHaveTextContent('Dec 27–28, part of the trip');
    expect(row('Kayla Moss')).toHaveTextContent('Invited today');
    expect(within(row('Kayla Moss')).getByText('No answer yet')).toBeInTheDocument();
  });

  it('the maker lets someone edit, and asks before removing them', async () => {
    serve(SAM, group);
    const user = renderAt('/trips/5');
    const people = await peopleTab(user);
    await user.click(within(people).getByRole('button', { name: 'More for Marcus Reed' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Let them edit the trip', hidden: true }));
    await waitFor(() => {
      expect(sent).toEqual([{ route: 'PATCH u3', body: { can_edit: true } }]);
    });
    await user.click(within(people).getByRole('button', { name: 'More for Marcus Reed' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Remove from this trip', hidden: true }));
    const ask = await screen.findByRole('dialog', { name: 'Remove Marcus Reed from this trip?' });
    expect(sent).toHaveLength(1);
    await user.click(within(ask).getByRole('button', { name: 'Remove' }));
    await waitFor(() => {
      expect(sent[1]).toEqual({ route: 'DELETE u3', body: null });
    });
  });

  it('a member has no menus on others and no Invite friends', async () => {
    serve(MARCUS, () => group(marcus));
    const user = renderAt('/trips/5');
    const people = await peopleTab(user);
    expect(within(people).getByRole('button', { name: 'Your dates' })).toBeInTheDocument();
    expect(within(people).queryByRole('button', { name: /^More for/ })).not.toBeInTheDocument();
    expect(within(people).queryByRole('button', { name: 'Invite friends' })).not.toBeInTheDocument();
  });

  it('Invite friends offers friends not on the trip, with a note', async () => {
    const jess = { id: 'u5', name: 'Jess Carter', image: null };
    serve(SAM, group, [DALE, KAYLA, jess]);
    const user = renderAt('/trips/5');
    const people = await peopleTab(user);
    await user.click(within(people).getByRole('button', { name: 'Invite friends' }));
    const sheet = await screen.findByRole('dialog', { name: 'Invite friends' });
    expect(await within(sheet).findAllByRole('checkbox')).toHaveLength(1);
    expect(within(sheet).getByRole('button', { name: 'Send invite' })).toBeDisabled();
    await user.click(within(sheet).getByRole('checkbox', { name: 'Jess Carter' }));
    await user.type(within(sheet).getByRole('textbox', { name: 'Note (optional)' }), 'Bring your own chair.');
    await user.click(within(sheet).getByRole('button', { name: 'Send invite' }));
    await waitFor(() => {
      expect(sent).toEqual([{ route: 'POST invites', body: { user_ids: ['u5'], note: 'Bring your own chair.' } }]);
    });
  });

  it('Your dates: a place of my own saves, then opens the map to pin it', async () => {
    serve(MARCUS, () => group(marcus));
    const user = renderAt('/trips/5');
    const people = await peopleTab(user);
    await user.click(within(people).getByRole('button', { name: 'Your dates' }));
    const sheet = await screen.findByRole('dialog', { name: 'Your dates' });
    expect(within(sheet).getByRole('radio', { name: /^Camp, site 14/ })).toBeChecked();
    expect(within(sheet).getByRole('button', { name: 'When are you there?' })).toHaveTextContent(
      'Sun, Dec 27 – Mon, Dec 28',
    );
    await user.click(within(sheet).getByRole('radio', { name: /^My own place/ }));
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    await user.click(await screen.findByRole('button', { name: 'Put it here' }));
    expect(sent).toEqual([
      { route: 'PUT me', body: { status: 'going', from: '2026-12-27', to: '2026-12-28', stay: 'own' } },
    ]);
    const pin = await screen.findByRole('dialog', { name: 'New pin' });
    expect(within(pin).getByRole('radio', { name: 'Tent' })).toBeChecked();
    expect(within(pin).getByRole('radio', { name: 'Just me' })).toBeChecked();
    expect(within(pin).getByRole('button', { name: 'Nights' })).toHaveTextContent('Sun, Dec 27 – Mon, Dec 28');
  });

  it('leaving says who has the trip next, and goes to the trips', async () => {
    serve(SAM, group, [], { answer: (route) => (route === 'PUT me' ? HttpResponse.json({ trip: null }) : undefined) });
    const user = renderAt('/trips/5');
    await user.click(await screen.findByRole('button', { name: 'More for this trip' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Leave this trip', hidden: true }));
    const ask = await screen.findByRole('dialog', { name: 'Leave this trip?' });
    expect(ask).toHaveTextContent('Dale Hughes has the trip after you.');
    await user.click(within(ask).getByRole('button', { name: 'Leave trip' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Trips' })).toBeInTheDocument();
    expect(sent).toEqual([{ route: 'PUT me', body: { status: 'left' } }]);
  });

  it('someone removed while looking at it reads so', async () => {
    let gone = false;
    serve(MARCUS, () => group(marcus), [], {
      answer: () => {
        gone = true;
        return HttpResponse.json(
          { error: { code: 'NOT_FOUND', message: 'No such trip', requestId: 'r1' } },
          { status: 404 },
        );
      },
    });
    server.use(
      http.get('*/api/trips/:id', () =>
        gone ? HttpResponse.json({ trip: null }) : HttpResponse.json({ trip: group(marcus) }),
      ),
    );
    const user = renderAt('/trips/5');
    const people = await peopleTab(user);
    await user.click(within(people).getByRole('button', { name: 'Your dates' }));
    const sheet = await screen.findByRole('dialog', { name: 'Your dates' });
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('You’re no longer on this trip')).toBeInTheDocument();
  });
});

describe('The plan with others', () => {
  it('asks once about a hunt added since; I’m in marks it', async () => {
    const silver = huntPlan(
      2,
      'Silver Lake WMA',
      8,
      { from: '2026-12-28', to: '2026-12-28' },
      {
        added_by: DALE.id,
        people: [DALE.id],
        unanswered: [SAM.id],
        hunt_days: [{ user_id: DALE.id, days: [{ from: '2026-12-28', to: '2026-12-28' }] }],
      },
    );
    serve(SAM, () => group(maker, { plans: [silver, camp] }));
    const user = renderAt('/trips/5');
    const question = await screen.findByRole('group', { name: 'Are you in for Silver Lake WMA?' });
    expect(question).toHaveTextContent('Dale added this hunt: are you in?');
    await user.click(within(question).getByRole('button', { name: 'I’m in' }));
    await waitFor(() => {
      expect(sent).toEqual([{ route: 'PUT item me', body: { on: true } }]);
    });
  });

  it('says who drives home, and offers it to someone with nowhere to stay', async () => {
    serve(MARCUS, () => group(marcus));
    const user = renderAt('/trips/5');
    expect(await screen.findByText('You · Driving home')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Driving home' }));
    await waitFor(() => {
      expect(sent).toEqual([{ route: 'PUT me', body: { status: 'going', stay: 'none' } }]);
    });
  });

  it('everyone’s camp is for all of the nights, though the one pinning it comes later', async () => {
    const late = { ...maker, from: '2026-12-27', to: '2026-12-30' };
    serve(SAM, () => samTrip({ me: late, people: [late, dale] }));
    const user = renderAt('/trips/5');
    const first = await screen.findByRole('region', { name: 'Sat, Dec 26 – Mon, Dec 28' });
    await user.click(within(first).getByRole('button', { name: 'Pin where you’re staying' }));
    await user.click(await screen.findByRole('button', { name: 'Put it here' }));
    const sheet = await screen.findByRole('dialog', { name: 'New pin' });
    await user.click(within(sheet).getByRole('button', { name: 'Save pin' }));
    await waitFor(() => {
      expect(sent).toMatchObject([
        { route: 'POST items', body: { audience: 'everyone', days: [{ from: '2026-12-26', to: '2026-12-28' }] } },
      ]);
    });
  });

  it('days only I am there stand in the day row', async () => {
    const longer = { ...marcus, from: '2026-12-28', to: '2027-01-01' };
    serve(MARCUS, () => group(longer));
    renderAt('/trips/5');
    expect(await screen.findByRole('button', { name: 'Fri 1, Friday, January 1, only you' })).toBeInTheDocument();
  });

  it('a member adds a hunt for just themselves', async () => {
    serve(MARCUS, () => group(marcus));
    const user = renderAt('/trips/5');
    await user.click(await screen.findByRole('button', { name: 'More for this trip' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Add my own hunts', hidden: true }));
    const sheet = await screen.findByRole('dialog', { name: 'Add my own hunts' });
    expect(within(sheet).queryByRole('group', { name: 'Your free days' })).not.toBeInTheDocument();
    await user.click(await within(sheet).findByRole('checkbox', { name: /Chickasawhatchee WMA/ }));
    await user.click(within(sheet).getByRole('button', { name: 'Add to trip' }));
    await waitFor(() => {
      expect(sent).toEqual([{ route: 'POST items', body: { kind: 'hunt', hunt_id: 103, audience: 'one' } }]);
    });
  });
});

describe('Answering an invite', () => {
  it('shows who asked, the note and the hunts, and joins with one unticked', async () => {
    let joined = false;
    serve(KAYLA, () => group(joined ? person(KAYLA) : invited), [SAM, DALE], {
      answer: () => {
        joined = true;
        return undefined;
      },
    });
    const user = renderAt('/trips/5');
    expect(await screen.findByText('Sam Hunter invited you')).toBeInTheDocument();
    expect(screen.getByText('“Room in camp for one more.”')).toBeInTheDocument();
    const hunts = screen.getByRole('region', { name: 'Which hunts are you in for?' });
    const silver = within(hunts).getByRole('checkbox', { name: /Silver Lake WMA/ });
    expect(within(hunts).getByRole('checkbox', { name: /Lake Seminole WMA/ })).toBeChecked();
    expect(silver).toBeChecked();
    await user.click(silver);
    expect(await screen.findByText(/You and Marcus aren’t friends on this site/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Join the trip' }));
    expect(await screen.findByRole('tab', { name: 'Plan' })).toBeInTheDocument();
    expect(sent).toEqual([
      {
        route: 'PUT me',
        body: { status: 'going', from: '2026-12-26', to: '2026-12-30', stay: 'camp', hunts: [1] },
      },
    ]);
  });

  it('declining goes to the trips', async () => {
    serve(KAYLA, () => group(invited), [SAM], { answer: () => HttpResponse.json({ trip: null }) });
    const user = renderAt('/trips/5');
    await user.click(await screen.findByRole('button', { name: 'Decline' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Trips' })).toBeInTheDocument();
    expect(sent).toEqual([{ route: 'PUT me', body: { status: 'declined' } }]);
  });
});

describe('Trips elsewhere', () => {
  const invite = tripSummary({ id: 6, name: 'Chickasawhatchee hogs', status: 'invited', role: 'member' });

  it('the list has invites, and who has not answered', async () => {
    serve(SAM, group, [], {
      list: {
        ...NO_TRIPS,
        invites: [{ ...invite, invited_by: KAYLA, from: '2027-01-09', to: '2027-01-09' }],
        coming: [tripSummary({ waiting: [KAYLA] })],
      },
    });
    renderAt('/trips');
    const row = await screen.findByRole('group', { name: 'Kayla Moss invited you: Chickasawhatchee hogs' });
    expect(within(row).getByRole('link', { name: /^See the trip/ })).toHaveAttribute('href', '/trips/6');
    expect(screen.getByText('Starts in 6 days · Kayla hasn’t answered')).toBeInTheDocument();
  });

  it('the account menu counts trip invites', async () => {
    serve(SAM, group, [], {}, 1);
    const user = renderAt('/trips');
    await user.click(await screen.findByRole('button', { name: 'Account menu (1 trip invite)' }));
    expect(await screen.findByRole('menuitem', { name: /^Trips/, hidden: true })).toHaveTextContent('1');
  });

  it('New trip invites the friends ticked', async () => {
    serve(SAM, group, [DALE, KAYLA]);
    server.use(
      friendMarksHandler({
        friends: [DALE],
        marks: [friendMark({ user_id: DALE.id, hunt_id: 103, status: 'going' })],
      }),
    );
    const user = renderAt('/trips/new?hunt=103');
    const who = await screen.findByRole('region', { name: 'Who’s coming?' });
    await user.click(await within(who).findByRole('checkbox', { name: /^Dale Hughes\s*going$/ }));
    await user.click(screen.getByRole('button', { name: 'Create trip and invite 1' }));
    await waitFor(() => {
      expect(sent[0]?.body).toMatchObject({ hunts: [{ hunt_id: 103 }], invite: [DALE.id] });
    });
  });

  it('removing a friend on a trip with me asks first', async () => {
    serve(SAM, group, [DALE], { list: { ...NO_TRIPS, coming: [tripSummary({ people: [SAM, DALE] })] } });
    const removed = vi.fn();
    server.use(
      http.delete('*/api/me/friends/:id', () => {
        removed();
        return HttpResponse.json({ friends: [], incoming: [], outgoing: [] });
      }),
    );
    const user = renderAt('/friends');
    await user.click(await screen.findByRole('button', { name: 'More for Dale Hughes' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Remove from friends', hidden: true }));
    const ask = await screen.findByRole('dialog', { name: 'Remove Dale Hughes from your friends?' });
    expect(ask).toHaveTextContent('You’re both on Seminole and Silver Lake.');
    expect(removed).not.toHaveBeenCalled();
    await user.click(within(ask).getByRole('button', { name: 'Remove from friends' }));
    await waitFor(() => {
      expect(removed).toHaveBeenCalledOnce();
    });
  });
});
