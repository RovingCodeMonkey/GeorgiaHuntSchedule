import type { MeResponse } from '@ga-hunts/api/rpc';
import { notifications } from '@mantine/notifications';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FilterOptions } from '../../src/api/client';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { resetSavedSearchVisit } from '../../src/search/useSavedSearch';
import { friendMarksHandler, INVITE_CONFIG, marksHandlers, meHandler, meUser } from '../msw/auth';
import { animalGroupsOf, ANY_SEARCH, huntPage, searchAnswer } from '../msw/hunts';
import { QUICK_FILTERS, quickFiltersHandler } from '../msw/quickFilters';
import { IN_SEASON } from '../msw/season';

const options: FilterOptions = {
  seasons: [2026],
  locationTypes: ['WMA'],
  locationNames: ['Allatoona WMA'],
  animals: ['Deer'],
  weaponTypes: ['Archery'],
  specifications: [],
  dateRange: { min: '2026-08-15', max: '2027-06-30' },
  weaponOrder: ['Archery'],
  recommendAnimals: ['Deer'],
  trophyAnimals: ['Deer'],
  landChanges: [],
  statsUrl: null,
  assistantUrl: null,
  contactEmail: null,
  ...IN_SEASON,
  quickFilters: QUICK_FILTERS,
  publicLands: [{ id: 1, name: 'Allatoona WMA' }],
  animalGroups: animalGroupsOf(['Deer']),
};

const OPEN: MeResponse['config'] = { ...INVITE_CONFIG, signupMode: 'open', providers: ['email'] };
const signedOut = (config: MeResponse['config'] = OPEN) => meHandler({ config, user: null });

const server = setupServer(
  quickFiltersHandler(),
  http.get('*/api/hunts/filters', () => HttpResponse.json(options)),
  http.post(ANY_SEARCH, ({ request }) => HttpResponse.json(searchAnswer(request, huntPage([], { limit: 25 })))),
  friendMarksHandler(),
  ...marksHandlers().handlers,
);

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
beforeEach(() => {
  resetSavedSearchVisit();
});
afterEach(() => {
  cleanup();
  notifications.clean();
  server.resetHandlers();
});
afterAll(() => {
  server.close();
});

function renderAt(url: string) {
  const router = createAppRouter(url);
  render(<App router={router} queryClient={createQueryClient({ retry: false })} />);
  return router;
}

/** Both of the header's: the one another width shows is `display: none`, which has no name to look for. */
const signInLinks = () => [...document.querySelectorAll('header a[href^="/login"]')];

describe('the header’s Sign in button', () => {
  it.each(['open', 'approval'] as const)('shows while registration is %s, and leads back here', async (signupMode) => {
    server.use(signedOut({ ...OPEN, signupMode }));
    renderAt('/hunt/georgia?animal=%5B%22Deer%22%5D&when=any');
    // An icon on phones and a word from `sm` up: only one of them shows.
    expect(await screen.findAllByRole('link', { name: 'Sign in' })).toHaveLength(1);
    const buttons = signInLinks();
    expect(buttons).toHaveLength(2);
    for (const button of buttons) {
      const href = new URL(button.getAttribute('href') ?? '', 'http://localhost');
      expect(href.pathname).toBe('/login');
      const back = new URL(href.searchParams.get('redirect') ?? '', 'http://localhost');
      expect(back.pathname).toBe('/hunt/georgia');
      expect(back.searchParams.get('when')).toBe('any');
      expect(back.searchParams.get('animal')).toBe('["Deer"]');
    }
  });

  it('never passes on what stands after the #: it can be the key to a trip', async () => {
    server.use(signedOut());
    renderAt('/hunt/georgia?when=any#secret');
    await screen.findByRole('link', { name: 'Sign in' });
    for (const button of signInLinks()) {
      expect(button.getAttribute('href')).not.toContain('secret');
    }
  });

  it.each([
    ['accounts are by invitation', INVITE_CONFIG],
    ['sign-in is off', { ...OPEN, enabled: false }],
  ])('is not there while %s', async (_when, config) => {
    let asked = false;
    server.use(
      http.get('*/api/me', () => {
        asked = true;
        return HttpResponse.json({ config, user: null });
      }),
    );
    renderAt('/hunt/georgia?when=any');
    await screen.findByRole('button', { name: /settings|share/i });
    await waitFor(() => {
      expect(asked).toBe(true);
    });
    expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument();
  });
});

describe('creating an account', () => {
  const PASSWORD = 'correct horse battery staple';

  async function register(name = 'Hal Hunter') {
    const user = userEvent.setup();
    const router = renderAt('/register');
    await user.type(await screen.findByLabelText(/^Name/), name);
    await user.type(screen.getByLabelText(/^Email/), 'hal@example.org');
    await user.type(screen.getByLabelText(/^Password/), PASSWORD);
    await user.type(screen.getByLabelText(/^Confirm password/), PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    return { user, router };
  }

  it('says what an account is for, sends the link again, and starts again', async () => {
    const sent: { path: string; body: unknown }[] = [];
    const answer = async ({ request }: { request: Request }) => {
      sent.push({ path: new URL(request.url).pathname, body: await request.json() });
      return HttpResponse.json({ status: true });
    };
    server.use(
      signedOut(),
      http.post('*/api/auth/sign-up/email', answer),
      http.post('*/api/auth/send-verification-email', answer),
    );
    const { user } = await register();
    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument();
    expect(screen.getByText(/We’ve sent a link to hal@example.org/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Send it again' }));
    expect(await screen.findByText('We’ve sent it to hal@example.org again.')).toBeInTheDocument();
    const callbackURL = '/hunt/georgia?notice=verified';
    expect(sent).toEqual([
      {
        path: '/api/auth/sign-up/email',
        body: { name: 'Hal Hunter', email: 'hal@example.org', password: PASSWORD, callbackURL },
      },
      { path: '/api/auth/send-verification-email', body: { email: 'hal@example.org', callbackURL } },
    ]);

    await user.click(screen.getByRole('button', { name: 'Start again' }));
    expect(await screen.findByRole('heading', { name: 'Create an account' })).toBeInTheDocument();
    expect(screen.getByText('Mark hunts, plan with friends and keep your search on every device.')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Email/)).toHaveValue('');
    expect(screen.getByLabelText(/^Password/)).toHaveValue('');
  });

  it('says when the link was asked for too often', async () => {
    server.use(
      signedOut(),
      http.post('*/api/auth/sign-up/email', () => HttpResponse.json({ token: null })),
      http.post('*/api/auth/send-verification-email', () => HttpResponse.json({ message: 'no' }, { status: 429 })),
    );
    const { user } = await register();
    await user.click(await screen.findByRole('button', { name: 'Send it again' }));
    expect(await screen.findByText(/Too many attempts/)).toBeInTheDocument();
  });

  it('refuses a name with a web address before asking the server', async () => {
    server.use(signedOut());
    await register('Win at evil.com');
    expect(await screen.findByText('Leave web addresses out of your name')).toBeInTheDocument();
  });

  it.each([
    ['the page they came from', '/trips?hunt=7', '/trips?hunt=7'],
    ['never another site', 'https://evil.example/x', '/account'],
    ['never another site without its scheme', '//evil.example', '/account'],
  ])('leads people who use Google to %s', async (_where, redirect, callbackURL) => {
    const asked: unknown[] = [];
    server.use(
      signedOut({ ...OPEN, providers: ['email', 'google'] }),
      http.post('*/api/auth/sign-in/social', async ({ request }) => {
        asked.push(await request.json());
        return HttpResponse.json({ message: 'no' }, { status: 429 });
      }),
    );
    // From the sign-in page: its link keeps the address to return to.
    renderAt(`/login?redirect=${encodeURIComponent(redirect)}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('link', { name: 'Create an account' }));
    await screen.findByRole('heading', { name: 'Create an account' });
    expect(screen.getByText('or with your email')).toBeInTheDocument();
    const back = new URL(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href') ?? '', 'http://x');
    expect(back.searchParams.get('redirect')).toBe(redirect);
    await user.click(screen.getByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => {
      expect(asked).toEqual([expect.objectContaining({ provider: 'google', callbackURL })]);
    });
  });
});

describe('opening the link in the email', () => {
  it('says so once, signed in on the hunt search, and leaves the address clean', async () => {
    server.use(meHandler({ config: OPEN, user: meUser({ role: 'user', staff: false }) }));
    const router = renderAt('/hunt/georgia?notice=verified');
    expect(await screen.findByText('Email confirmed.')).toBeInTheDocument();
    expect(screen.getAllByText(/You’re signed in\./)).toHaveLength(1);
    await waitFor(() => {
      expect(router.state.location.href).toBe('/hunt/georgia');
    });
  });

  it('then opens the search the account remembers', async () => {
    server.use(
      meHandler({
        config: OPEN,
        user: meUser({ role: 'user', staff: false, saved_search: { animal: ['Deer'], when: 'any' } }),
      }),
    );
    const router = renderAt('/hunt/georgia?notice=verified');
    expect(await screen.findByText('Email confirmed.')).toBeInTheDocument();
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ animal: ['Deer'], when: 'any' });
    });
  });

  it('asks to sign in when it was opened on a device that isn’t signed in', async () => {
    server.use(signedOut());
    const router = renderAt('/hunt/georgia?notice=verified');
    expect(await screen.findByText('Your email is confirmed. Sign in to continue.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
  });

  it('never says "confirmed" for a link that ran out', async () => {
    server.use(signedOut());
    renderAt('/hunt/georgia?notice=verified&error=TOKEN_EXPIRED');
    expect(await screen.findByRole('alert')).toHaveTextContent(/This link has expired/);
    expect(screen.queryByText(/confirmed/)).not.toBeInTheDocument();
  });
});
