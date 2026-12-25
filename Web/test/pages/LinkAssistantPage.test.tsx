import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { LinkAssistantPage } from '../../src/pages/LinkAssistantPage';
import { InRouter } from '../router';

/** The answers sent to the consent address. The page's header asks for other things (the filter options) too. */
function consentCalls(fetchMock: Mock<typeof fetch>): Parameters<typeof fetch>[] {
  return fetchMock.mock.calls.filter(([url]) => url === '/api/auth/oauth2/consent');
}

describe('LinkAssistantPage', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    window.history.replaceState(
      null,
      '',
      '/link-assistant?client_id=https%3A%2F%2Fclaude.ai%2Foauth.json&scope=hunts%3Aread+hunts%3Awrite&sig=abc&ba_param=client_id&ba_param=scope',
    );
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('displays the host, pre-selects neither radio, and requires a choice before continuing', async () => {
    const user = userEvent.setup();
    render(
      <InRouter>
        <LinkAssistantPage />
      </InRouter>,
    );

    expect(await screen.findByText('claude.ai')).toBeInTheDocument();
    const reviewRadio = screen.getByRole('radio', { name: /I review each plan on this site/i });
    const approveRadio = screen.getByRole('radio', { name: /I approve plans in the chat/i });
    expect(reviewRadio).not.toBeChecked();
    expect(approveRadio).not.toBeChecked();

    await user.click(screen.getByRole('button', { name: /Continue/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Choose how you want to review plans/i);
  });

  it('warns when the client is on localhost and sends accept=false on decline', async () => {
    window.history.replaceState(
      null,
      '',
      '/link-assistant?client_id=http%3A%2F%2Flocalhost%3A4000%2Fclient.json&sig=abc&ba_param=client_id',
    );
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response(JSON.stringify({ redirect: true, url: 'https://example.org/cb?error=access_denied' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );
    globalThis.fetch = fetchMock;

    const user = userEvent.setup();
    render(
      <InRouter>
        <LinkAssistantPage />
      </InRouter>,
    );

    expect(await screen.findByText(/App on your own computer/i)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /I review each plan on this site/i }));
    await user.click(screen.getByRole('button', { name: /Continue/i }));

    await waitFor(() => {
      expect(consentCalls(fetchMock)).toHaveLength(1);
    });
    const [, init] = consentCalls(fetchMock)[0] ?? [];
    expect(JSON.parse(init?.body as string)).toMatchObject({ accept: false });
  });

  it('reveals Can/Cannot permissions and sends accept=true when approving in chat', async () => {
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response(JSON.stringify({ redirect: true, url: 'https://claude.ai/cb?code=123' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );
    globalThis.fetch = fetchMock;

    const user = userEvent.setup();
    render(
      <InRouter>
        <LinkAssistantPage />
      </InRouter>,
    );

    await user.click(await screen.findByRole('radio', { name: /I approve plans in the chat/i }));
    expect(screen.getByText(/Read your Going and Interested hunts/i)).toBeInTheDocument();
    expect(screen.getByText(/Remove hunts or change your free dates/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Continue/i }));
    await waitFor(() => {
      expect(consentCalls(fetchMock)).toHaveLength(1);
    });
    const [, init] = consentCalls(fetchMock)[0] ?? [];
    expect(JSON.parse(init?.body as string)).toMatchObject({ accept: true });
  });
});
