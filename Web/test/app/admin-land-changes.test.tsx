import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { adminReadHandlers } from '../msw/admin';
import { INVITE_CONFIG, meHandler, meUser } from '../msw/auth';
import { adminLandChange, landChangeHandlers } from '../msw/landChanges';

const server = setupServer(meHandler({ config: INVITE_CONFIG, user: meUser() }), ...adminReadHandlers());

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  server.resetHandlers();
});
afterAll(() => {
  server.close();
});

const renderPage = (): void => {
  render(
    <App router={createAppRouter('/admin/public-lands/changes')} queryClient={createQueryClient({ retry: false })} />,
  );
};

describe('New and expanded land (staff)', () => {
  it('keeps, removes and restores import flags, and counts the ones to review', async () => {
    const user = userEvent.setup();
    const { handlers, state } = landChangeHandlers([
      adminLandChange({ id: 1 }),
      adminLandChange({
        id: 2,
        public_land_id: 9,
        land_name: 'Rayonier Corridor Lands WMA',
        kind: 'new',
        acres_before: null,
        acres_after: 41,
      }),
    ]);
    server.use(...handlers);
    renderPage();

    const nav = await screen.findByRole('navigation', { name: 'Admin sections' });
    expect(await within(nav).findByLabelText('2 waiting for review')).toBeInTheDocument();
    expect(await screen.findByText('6,818 → 7,589 ac')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: "Keep Allatoona WMA's flag" }));
    await waitFor(() => {
      expect(state.requests).toContainEqual({ path: '1/review', body: { version: 1 } });
    });
    expect(await within(nav).findByLabelText('1 waiting for review')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: "Remove Rayonier Corridor Lands WMA's flag" }));
    await user.click(await screen.findByRole('button', { name: 'Remove flag' }));
    await waitFor(() => {
      expect(state.requests).toContainEqual({ path: '2/dismiss', body: { version: 1 } });
    });
    await user.click(await screen.findByRole('button', { name: "Restore Rayonier Corridor Lands WMA's flag" }));
    await waitFor(() => {
      expect(state.requests).toContainEqual({ path: '2/restore', body: { version: 2 } });
    });
  });

  it('adds a flag the booklet can’t show', async () => {
    const user = userEvent.setup();
    const { handlers, state } = landChangeHandlers([]);
    server.use(...handlers);
    renderPage();

    const form = await screen.findByRole('region', { name: 'Add a flag' });
    await user.click(within(form).getByRole('combobox', { name: 'Public land' }));
    await user.click(await screen.findByRole('option', { name: 'Allatoona WMA', hidden: true }));
    await user.click(within(form).getByRole('radio', { name: 'Expanded' }));
    await user.type(within(form).getByRole('textbox', { name: 'Acres before' }), '1000');
    await user.type(within(form).getByRole('textbox', { name: 'Acres after' }), '900');
    await user.click(within(form).getByRole('button', { name: 'Add flag' }));
    expect(await within(form).findByText('More than the acres before')).toBeInTheDocument();

    await user.clear(within(form).getByRole('textbox', { name: 'Acres after' }));
    await user.type(within(form).getByRole('textbox', { name: 'Acres after' }), '1500');
    await user.click(within(form).getByRole('button', { name: 'Add flag' }));
    await waitFor(() => {
      expect(state.requests).toContainEqual({
        path: 'add',
        body: { public_land_id: 3, season: 2026, kind: 'expanded', acres_before: 1000, acres_after: 1500 },
      });
    });
  });
});
