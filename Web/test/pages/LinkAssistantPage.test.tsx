import { PAGE_USER_HEADER } from '@ga-hunts/api/page-user';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { createQueryClient } from '../../src/app/providers';
import { LinkAssistantPage } from '../../src/pages/LinkAssistantPage';
import { INVITE_CONFIG, meUser } from '../msw/auth';
import { InRouter } from '../router';

/** The answers sent to the consent address. The page's header asks for other things (the filter options) too. */
function consentCalls(fetchMock: Mock<typeof fetch>): Parameters<typeof fetch>[] {
  return fetchMock.mock.calls.filter(([url]) => url === '/api/auth/oauth2/consent');
}

const CLAUDE =
  '/?client_id=https%3A%2F%2Fclaude.ai%2Foauth.json&scope=hunts%3Aread+hunts%3Awrite&sig=abc&ba_param=client_id&ba_param=scope';

const open = (url: string) =>
  render(
    <InRouter url={url}>
      <LinkAssistantPage />
    </InRouter>,
  );

/** Answers every request as the consent address does. */
function answering(url: string): Mock<typeof fetch> {
  const fetchMock = vi.fn<typeof fetch>(() =>
    Promise.resolve(
      new Response(JSON.stringify({ redirect: true, url }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    ),
  );
  globalThis.fetch = fetchMock;
  return fetchMock;
}

describe('LinkAssistantPage', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('displays the host, pre-selects neither radio, and requires a choice before continuing', async () => {
    const user = userEvent.setup();
    open(CLAUDE);

    expect(await screen.findByText('claude.ai')).toBeInTheDocument();
    const reviewRadio = screen.getByRole('radio', { name: /I review each plan on this site/i });
    const approveRadio = screen.getByRole('radio', { name: /I approve plans in the chat/i });
    expect(reviewRadio).not.toBeChecked();
    expect(approveRadio).not.toBeChecked();

    await user.click(screen.getByRole('button', { name: /Continue/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Choose how you want to review plans/i);
  });

  it('warns when the client is on localhost and sends accept=false on decline', async () => {
    const fetchMock = answering('https://example.org/cb?error=access_denied');
    const user = userEvent.setup();
    open('/?client_id=http%3A%2F%2Flocalhost%3A4000%2Fclient.json&sig=abc&ba_param=client_id');

    expect(await screen.findByText(/App on your own computer/i)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /I review each plan on this site/i }));
    await user.click(screen.getByRole('button', { name: /Continue/i }));

    await waitFor(() => {
      expect(consentCalls(fetchMock)).toHaveLength(1);
    });
    const [, init] = consentCalls(fetchMock)[0] ?? [];
    expect(JSON.parse(init?.body as string)).toMatchObject({ accept: false });
  });

  it('reveals Can/Cannot permissions and sends accept=true, with the query as it was signed', async () => {
    const fetchMock = answering('https://claude.ai/cb?code=123');
    const user = userEvent.setup();
    open(CLAUDE);

    await user.click(await screen.findByRole('radio', { name: /I approve plans in the chat/i }));
    expect(screen.getByText(/Read your Going and Interested hunts/i)).toBeInTheDocument();
    expect(screen.getByText(/Remove hunts or change your free dates/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Continue/i }));
    await waitFor(() => {
      expect(consentCalls(fetchMock)).toHaveLength(1);
    });
    const [, init] = consentCalls(fetchMock)[0] ?? [];
    // Both `ba_param`s one by one: written as one list they would no longer match the signature.
    expect(JSON.parse(init?.body as string)).toEqual({ accept: true, oauth_query: CLAUDE.slice(2) });
  });

  describe('for an account', () => {
    const openAs = (over: Parameters<typeof meUser>[0]) =>
      render(
        <InRouter url={CLAUDE} me={{ config: INVITE_CONFIG, user: meUser(over) }}>
          <LinkAssistantPage />
        </InRouter>,
      );

    it('says whose it is, by the email when there is no name', async () => {
      const { unmount } = openAs({ name: 'Sam Carter', email: 'sam@example.org' });
      const said = await screen.findByText(/^This links it to/);
      expect(said).toHaveTextContent('This links it to Sam Carter’s account (sam@example.org).');
      unmount();
      openAs({ name: '', email: 'sam@example.org' });
      expect(await screen.findByText(/^This links it to/)).toHaveTextContent(
        'This links it to the account of sam@example.org.',
      );
    });

    it('names it to the site, and says when someone else is signed in by then', async () => {
      const said = 'Someone else is signed in here now. Sign in again to go on.';
      const fetchMock = vi.fn<typeof fetch>(() =>
        Promise.resolve(Response.json({ error: { code: 'UNAUTHORIZED', message: said } }, { status: 401 })),
      );
      globalThis.fetch = fetchMock;
      // `createQueryClient` is what tells the API client whose page this is.
      const queryClient = createQueryClient({ retry: false });
      render(
        <InRouter url={CLAUDE} queryClient={queryClient} me={{ config: INVITE_CONFIG, user: meUser({ id: 'u1' }) }}>
          <LinkAssistantPage />
        </InRouter>,
      );
      const user = userEvent.setup();
      await user.click(await screen.findByRole('radio', { name: /I approve plans in the chat/i }));
      await user.click(screen.getByRole('button', { name: /Continue/i }));
      expect(await screen.findByText(said)).toBeInTheDocument();
      const [, init] = consentCalls(fetchMock)[0] ?? [];
      expect(new Headers(init?.headers).get(PAGE_USER_HEADER)).toBe('u1');
    });
  });

  it.each([
    ['nothing at all', '/'],
    ['no signature', '/?client_id=https%3A%2F%2Fclaude.ai%2Foauth.json'],
    [
      'a client beside the signed part',
      '/?client_id=https%3A%2F%2Fclaude.ai%2Foauth.json&sig=abc&ba_param=scope&scope=x',
    ],
    [
      'another client in front of the signed one',
      '/?client_id=https%3A%2F%2Fclaude.ai%2Foauth.json&client_id=https%3A%2F%2Fevil.example.org%2Fc.json&sig=abc&ba_param=client_id',
    ],
    ['two times it runs out', `${CLAUDE}&exp=99999999999&exp=99999999998&ba_param=exp`],
  ])('has no form for an address with %s', async (_what, url) => {
    open(url);
    expect(await screen.findByText(/This link is incomplete/)).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Continue/i })).not.toBeInTheDocument();
    expect(screen.queryByText('claude.ai')).not.toBeInTheDocument();
  });

  const until = (ms: number): string => `${CLAUDE}&exp=${String(Math.floor(ms / 1000))}&ba_param=exp`;

  it('has no form for a request that has expired', async () => {
    open(until(Date.now() - 60_000));
    expect(await screen.findByText(/This request to link has expired/)).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });

  it('sends nothing once the request has expired while the page stood open', async () => {
    const fetchMock = answering('https://claude.ai/cb?code=123');
    const user = userEvent.setup();
    const now = Date.now();
    open(until(now + 600_000));
    await user.click(await screen.findByRole('radio', { name: /I approve plans in the chat/i }));
    vi.spyOn(Date, 'now').mockReturnValue(now + 700_000);
    await user.click(screen.getByRole('button', { name: /Continue/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/has expired/);
    expect(consentCalls(fetchMock)).toHaveLength(0);
  });
});
