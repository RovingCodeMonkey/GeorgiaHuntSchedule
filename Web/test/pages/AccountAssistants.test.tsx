import { notifications } from '@mantine/notifications';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { LinkedAssistantsSection } from '../../src/pages/account/LinkedAssistantsSection';
import { InRouter } from '../router';

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  server.resetHandlers();
  vi.restoreAllMocks();
});
afterAll(() => server.close());

describe('LinkedAssistantsSection', () => {
  it('lists linked assistants and supports Unlink and Undo with skipped feedback', async () => {
    let unlinked = false;
    let undone = false;
    const notifySpy = vi.spyOn(notifications, 'show');
    server.use(
      http.get('/api/me/assistants', () =>
        HttpResponse.json({
          enabled: true,
          assistants: unlinked
            ? []
            : [
                {
                  client_id: 'https://claude.ai/oauth/client.json',
                  host: 'claude.ai',
                  is_localhost: false,
                  name: 'Claude',
                  scopes: ['hunts:read', 'hunts:write'],
                  linked_at: '2026-12-20T12:00:00.000Z',
                  last_used_at: '2026-12-24T12:00:00.000Z',
                  last_change: undone
                    ? null
                    : {
                        id: 7,
                        created_at: '2026-12-24T12:00:00.000Z',
                        undone_at: null,
                        summary: 'Added 2 hunts',
                        item_count: 2,
                      },
                },
              ],
        }),
      ),
      http.post('/api/me/assistants/changes/:changeId/undo', () => {
        undone = true;
        return HttpResponse.json({
          reverted: [{ hunt_id: 1, location_name: 'Mayhaw WMA' }],
          skipped: [{ hunt_id: 2, location_name: 'Allatoona WMA' }],
        });
      }),
      http.post('/api/me/assistants/unlink', () => {
        unlinked = true;
        return HttpResponse.json({ unlinked: true });
      }),
    );

    const user = userEvent.setup();
    render(
      <InRouter>
        <LinkedAssistantsSection />
      </InRouter>,
    );

    expect(await screen.findByText('claude.ai')).toBeInTheDocument();
    expect(screen.getByText(/Added 2 hunts/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() =>
      expect(notifySpy).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining('Allatoona WMA'),
        }),
      ),
    );

    await user.click(screen.getByRole('button', { name: 'Unlink' }));
    await waitFor(() => expect(screen.getByText(/No assistants are linked/i)).toBeInTheDocument());
  });
});
