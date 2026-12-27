/** Someone on a trip misses their time: the question, what the others get, answering for them, and the email's page. */
import type { TripDto } from '@ga-hunts/api/rpc';
import { notifications } from '@mantine/notifications';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
import {
  DALE,
  late,
  MARCUS,
  person,
  pinPlan,
  place,
  question,
  SAM,
  samTrip,
  SEARCH,
  status,
  tripHandlers,
  type Sent,
} from '../msw/trips';

vi.mock('../../src/components/trips/TripMap', () => ({ default: () => <div>Trip map</div> }));

/** Sunday, Dec 27, in Georgia. */
const PM_6_40 = '2026-12-27T23:40:00Z';
const PM_9_40 = '2026-12-28T02:40:00Z';

const camp = pinPlan(10, { people: [SAM.id, DALE.id, MARCUS.id] });
const sam = person(SAM, { role: 'maker' });

/** The trip as `me` gets it. */
function tripOf(me: typeof SAM, over: Partial<TripDto> = {}): TripDto {
  const base = samTrip();
  const people = [sam, person(DALE), person(MARCUS)];
  return {
    ...base,
    me: people.find((p) => p.user.id === me.id) ?? sam,
    people,
    plans: [...base.plans, camp],
    ...over,
  };
}

const samAt = (over: Parameters<typeof status>[1]) =>
  status(SAM, { place: place('Food plot stand', 12), back_by: '2026-12-27T23:30:00.000Z', ...over });

const sent: Sent[] = [];
const server = setupServer(meHandler());

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
  vi.useFakeTimers({ toFake: ['Date'] });
});
beforeEach(() => {
  vi.setSystemTime(new Date(PM_9_40));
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

function open(me: typeof SAM, trip: () => TripDto, options: Parameters<typeof tripHandlers>[2] = {}): void {
  server.use(
    meHandler({
      config: INVITE_CONFIG,
      user: meUser({ id: me.id, role: 'user', staff: false, name: me.name, trip_now: null }),
    }),
    ...tripHandlers(trip, sent, options),
    http.get('*/api/public-lands/:id', () => HttpResponse.json(null)),
    ...marksHandlers().handlers,
    ...freeDaysHandlers().handlers,
    ...invitesHandlers().handlers,
    friendsHandler(),
  );
  render(<App router={createAppRouter('/trips/5')} queryClient={createQueryClient({ retry: false })} />);
}

describe('the question on the trip’s page', () => {
  it('is said once, and “1 more hour” counts from the tap', async () => {
    vi.setSystemTime(new Date(PM_6_40));
    let trip = tripOf(SAM, { now: [samAt({})], question: question() });
    open(SAM, () => trip);
    const user = userEvent.setup();
    const panel = await screen.findByRole('region', { name: 'Are you back at camp?' });
    expect(within(panel).getByRole('alert')).toHaveTextContent('Are you back at camp?');
    expect(panel).toHaveTextContent('At 9:30 PM we’ll tell Dale and Marcus.');
    expect(within(panel).getByRole('link', { name: '911' })).toHaveAttribute('href', 'tel:911');
    expect(within(panel).queryByRole('button', { name: 'I didn’t go' })).not.toBeInTheDocument();
    trip = { ...trip, rev: 4, question: null };
    await user.click(within(panel).getByRole('button', { name: '1 more hour' }));
    expect(await screen.findByText(/^We’ll ask you again in an hour\./)).toBeInTheDocument();
    expect(sent).toEqual([
      {
        route: 'POST due',
        body: {
          client_id: expect.stringMatching(/^[\w-]{8,64}$/) as unknown,
          answer: 'later',
          at: '2026-12-27T23:40:00.000Z',
          sent_at: '2026-12-27T23:40:00.000Z',
        },
      },
    ]);
    expect(screen.queryByRole('region', { name: 'Are you back at camp?' })).not.toBeInTheDocument();
  });

  it('an answer that gets no reply waits on the phone, and is sent again as it was tapped', async () => {
    vi.setSystemTime(new Date(PM_6_40));
    let fails = true;
    open(SAM, () => tripOf(SAM, { now: [samAt({})], question: question() }), {
      answer: (route) => {
        if (route !== 'POST due' || !fails) return undefined;
        return HttpResponse.json({ error: { code: 'INTERNAL', message: 'boom' } }, { status: 500 });
      },
    });
    await userEvent.setup().click(await screen.findByRole('button', { name: 'I’m back at camp' }));
    const waiting = await screen.findByRole('region', { name: 'Waiting for signal' });
    expect(waiting).toHaveTextContent('At Camp, site 14, tapped 6:40 PM');
    // What the others go by until it is through.
    expect(waiting).toHaveTextContent('the site still expects you by 6:30 PM, and tells the others at 9:30 PM');
    // Answered as far as this user goes: the question is gone.
    expect(screen.queryByRole('button', { name: 'I’m back at camp' })).not.toBeInTheDocument();
    fails = false;
    vi.setSystemTime(new Date('2026-12-27T23:45:00Z'));
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await waitFor(() => {
      expect(sent.at(-1)?.body).toEqual({ ...(sent[0]?.body as object), sent_at: '2026-12-27T23:45:00.000Z' });
    });
  });

  it('someone who never checked in can say they didn’t go', async () => {
    open(SAM, () => tripOf(SAM, { question: question({ what: 'home', can_say_not_going: true }) }));
    await userEvent.setup().click(await screen.findByRole('button', { name: 'I didn’t go' }));
    await waitFor(() => {
      expect(sent[0]?.body).toMatchObject({ answer: 'not_going' });
    });
  });
});

describe('for the others', () => {
  it('at 1 hour the page says so quietly, and any of them can answer', async () => {
    vi.setSystemTime(new Date('2026-12-28T00:40:00Z'));
    open(DALE, () => tripOf(DALE, { now: [samAt({ late: late() })] }));
    const line = await screen.findByRole('listitem', { name: 'Sam Hunter' });
    expect(line).toHaveTextContent('Last at Food plot stand, 2:48 PM');
    expect(line).toHaveTextContent('Overdue · due at Camp, site 14 by 6:30 PM');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await userEvent.setup().click(within(line).getByRole('button', { name: 'I’ve heard from Sam' }));
    expect(await screen.findByRole('dialog', { name: 'You’ve heard from Sam' })).toBeInTheDocument();
  });

  it('at 3 hours it has where Sam was, how to reach Sam, and what to tell 911', async () => {
    open(DALE, () => tripOf(DALE, { now: [samAt({ late: late(SEARCH) })] }));
    const panel = await screen.findByRole('region', { name: 'Sam is 3 hours overdue' });
    expect(within(panel).getByRole('alert')).toHaveTextContent('Sam is overdue. What to do is on this page.');
    expect(panel).toHaveTextContent('Last check-in: Food plot stand');
    expect(panel).toHaveTextContent('White Ford F-150, tag ABC 1234');
    expect(panel).toHaveTextContent(
      'Can’t find Sam? Call 911 and say it’s for Seminole County, Georgia. Don’t wait for morning.',
    );
    expect(within(panel).getByRole('link', { name: 'Call Sam' })).toHaveAttribute('href', 'tel:+14045550142');
    expect(within(panel).getByRole('link', { name: 'Text Sam' })).toHaveAttribute('href', 'sms:+14045550142');
  });

  it('“I’ve heard from Sam”: OK and still out with a new time, or home safe', async () => {
    let trip = tripOf(DALE, { now: [samAt({ late: late(SEARCH) })] });
    open(DALE, () => trip);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'I’ve heard from Sam' }));
    const sheet = await screen.findByRole('dialog', { name: 'You’ve heard from Sam' });
    expect(within(sheet).getByRole('radio', { name: /^Sam is OK, and still out/ })).toBeChecked();
    expect(within(sheet).getByLabelText(/^Back by/)).toHaveValue('22:45');
    expect(within(sheet).getByRole('region', { name: 'What the others will see' })).toHaveTextContent(
      'Dale says Sam is OK. Back by 10:45 PM.',
    );
    trip = { ...trip, rev: 4, now: [samAt({})] };
    await user.click(within(sheet).getByRole('button', { name: 'Tell everyone' }));
    expect(await screen.findByText('Everyone on the trip sees that Sam is OK.')).toBeInTheDocument();
    expect(sent).toEqual([
      {
        route: 'POST heard u1',
        body: {
          client_id: expect.stringMatching(/^[\w-]{8,64}$/) as unknown,
          how: 'out',
          back_by: '2026-12-28T03:45:00.000Z',
        },
      },
    ]);
    // The all-clear takes the panel away, and Undo is there for a wrong tap.
    expect(screen.queryByRole('region', { name: 'Sam is 3 hours overdue' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => {
      expect(sent[1]?.route).toBe('DELETE check-in 31');
    });
  });

  it('home safe has no time', async () => {
    open(DALE, () => tripOf(DALE, { now: [samAt({ late: late(SEARCH) })] }));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'I’ve heard from Sam' }));
    const sheet = await screen.findByRole('dialog', { name: 'You’ve heard from Sam' });
    await user.click(within(sheet).getByRole('radio', { name: /^Sam is home safe/ }));
    expect(within(sheet).queryByLabelText(/^Back by/)).not.toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'Tell everyone' }));
    await waitFor(() => {
      expect(sent[0]?.body).toEqual({ client_id: expect.any(String) as unknown, how: 'home' });
    });
  });

  it('on the last evening nobody overdue is in the button for all', async () => {
    vi.setSystemTime(new Date('2026-12-30T23:40:00Z'));
    const never = status(SAM, { state: null, since: null, late: late(null, { what: 'home', place: null }) });
    const kim = { id: 'u5', name: 'Kim Lott', image: null };
    open(DALE, () => {
      const trip = tripOf(DALE, { now: [never] });
      return { ...trip, people: [...trip.people, person(kim)] };
    });
    expect(await screen.findByRole('button', { name: 'Mark Marcus and Kim home safe' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark home safe: Sam Hunter' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'I’ve heard from Sam' })).toBeInTheDocument();
  });
});

describe('“If you’re overdue” on the People tab', () => {
  it('suggests 8 PM on the last day, and sends what was filled in', async () => {
    vi.setSystemTime(new Date(PM_6_40));
    open(SAM, () => tripOf(SAM, { contact: { phone: '+14045550142', vehicle: 'White Ford F-150', tag: '' } }));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'People' }));
    const section = await screen.findByRole('region', { name: 'If you’re overdue' });
    expect(section).toHaveTextContent('Not set: we won’t ask if you got home');
    expect(section).toHaveTextContent('(404) 555-0142');
    await user.click(within(section).getByRole('button', { name: /^Change/ }));
    const sheet = await screen.findByRole('dialog', { name: 'If you’re overdue' });
    expect(within(sheet).getByLabelText(/^Home by/)).toHaveValue('2026-12-30T20:00');
    await user.type(within(sheet).getByRole('textbox', { name: 'Tag' }), 'ABC 1234');
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(sent).toEqual([
        {
          route: 'PUT me',
          body: {
            status: 'going',
            home_by: '2026-12-31T01:00:00.000Z',
            phone: '(404) 555-0142',
            vehicle: 'White Ford F-150',
            tag: 'ABC 1234',
            allow_nearby_asks: false,
          },
        },
      ]);
    });
  });

  it('leaves the home-by time alone unless it was changed: it can’t change while the site asks about it', async () => {
    open(SAM, () => tripOf(SAM, { home_by: '2026-12-31T01:00:00.000Z' }));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'People' }));
    await user.click(await screen.findByRole('button', { name: /^Change what the others see/ }));
    const sheet = await screen.findByRole('dialog', { name: 'If you’re overdue' });
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.body).not.toHaveProperty('home_by');
  });

  it('still saves how to be reached while the site asks, with no time that would be refused', async () => {
    open(SAM, () => tripOf(SAM, { home_by: null, question: question() }));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'People' }));
    await user.click(await screen.findByRole('button', { name: /^Change what the others see/ }));
    const sheet = await screen.findByRole('dialog', { name: 'If you’re overdue' });
    expect(within(sheet).getByLabelText('Home by')).toBeDisabled();
    expect(within(sheet).getByText(/^Say whether you’re back first/)).toBeVisible();
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.body).toHaveProperty('phone');
    expect(sent[0]?.body).not.toHaveProperty('home_by');
  });
});

describe('the page an email’s button opens', () => {
  const KEY = '7.c2lnbmF0dXJl';
  const answers: unknown[] = [];

  function openLink(look: () => Response, answer: () => Response, url = `/t/answer#${KEY}`): void {
    answers.length = 0;
    server.use(
      http.post('*/api/answers/look', async ({ request }) => {
        expect(await request.json()).toEqual({ key: KEY });
        return look();
      }),
      http.post('*/api/answers', async ({ request }) => {
        answers.push(await request.json());
        return answer();
      }),
    );
    render(<App router={createAppRouter(url)} queryClient={createQueryClient({ retry: false })} />);
  }
  const asks = (): Response => HttpResponse.json({ question: question(), others: ['Dale', 'Marcus'] });
  const stopped = (): Response =>
    HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'This link has stopped working.' } }, { status: 404 });

  it('answers nothing by itself, then answers without signing in', async () => {
    vi.setSystemTime(new Date(PM_6_40));
    openLink(asks, () => HttpResponse.json({ answered: 'later', back_by: '2026-12-28T00:40:00.000Z' }));
    expect(await screen.findByRole('heading', { name: 'Are you back?' })).toBeInTheDocument();
    expect(screen.getByText('You said Camp, site 14 by 6:30 PM today (Sun, Dec 27).')).toBeInTheDocument();
    expect(screen.getByText('Dale and Marcus can see your answer.')).toBeInTheDocument();
    expect(answers).toEqual([]);
    await userEvent.setup().click(screen.getByRole('button', { name: '1 more hour' }));
    expect(
      await screen.findByText(/We’ll ask you again at 7:40 PM\. Dale and Marcus can see it\./),
    ).toBeInTheDocument();
    expect(answers).toEqual([
      {
        key: KEY,
        answer: 'later',
        client_id: expect.stringMatching(/^[\w-]{8,64}$/) as unknown,
        at: '2026-12-27T23:40:00.000Z',
        sent_at: '2026-12-27T23:40:00.000Z',
      },
    ]);
  });

  it('a failed answer keeps the buttons, and goes again as it was tapped', async () => {
    vi.setSystemTime(new Date(PM_6_40));
    let fails = true;
    openLink(asks, () => {
      if (!fails) return HttpResponse.json({ answered: 'back', back_by: null });
      fails = false;
      return HttpResponse.json({ error: { code: 'INTERNAL', message: 'boom' } }, { status: 500 });
    });
    const user = userEvent.setup();
    const button = await screen.findByRole('button', { name: 'I’m back at Camp, site 14' });
    await user.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent('That didn’t go out.');
    vi.setSystemTime(new Date('2026-12-27T23:45:00Z'));
    await user.click(button);
    expect(await screen.findByText(/You’re back at Camp, site 14\./)).toBeInTheDocument();
    expect(answers[1]).toEqual({ ...(answers[0] as object), sent_at: '2026-12-27T23:45:00.000Z' });
  });

  it('a link that is over or has no key says so, and how to check in', async () => {
    openLink(stopped, stopped);
    expect(await screen.findByRole('heading', { name: 'This link has stopped working' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Your trips' })).toHaveAttribute('href', '/trips');
    expect(screen.queryByRole('button', { name: '1 more hour' })).not.toBeInTheDocument();
  });

  it('without its key it asks the server nothing', async () => {
    const look = vi.fn(stopped);
    openLink(look, stopped, '/t/answer');
    expect(await screen.findByRole('heading', { name: 'This link has stopped working' })).toBeInTheDocument();
    expect(look).not.toHaveBeenCalled();
  });
});
