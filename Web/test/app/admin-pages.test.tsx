import { notifications } from '@mantine/notifications';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { adminHunt, adminReadHandlers, ANIMALS, managedUser, pendingValues } from '../msw/admin';
import { INVITE_CONFIG, meHandler, meUser } from '../msw/auth';

const server = setupServer(meHandler({ config: INVITE_CONFIG, user: meUser() }), ...adminReadHandlers());

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  act(() => {
    notifications.clean();
  });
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

describe('admin navigation', () => {
  it('shows every section an admin may use', async () => {
    server.use(
      http.get('*/api/admin/overview', () =>
        HttpResponse.json({
          seasons: [{ seasonStartYear: 2026, hunts: 1122, manual: 3, pending: 1 }],
          publicLands: { total: 148, withoutLocation: 2 },
          latestImport: null,
        }),
      ),
    );
    renderAt('/admin');
    const nav = await screen.findByRole('navigation', { name: 'Admin sections' });
    for (const name of [
      'Overview',
      'Hunts',
      'Public lands',
      'Lookup lists',
      'Booklet imports',
      'Users',
      'Change history',
    ]) {
      expect(within(nav).getByRole('link', { name })).toBeInTheDocument();
    }
    expect(await screen.findByText('2 without a map location')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '1' })).toHaveAttribute('href', '/admin/hunts?season=2026&pending=true');
    expect(document.title).toBe('Admin · Georgia Hunting Seasons');
  });

  it('names the browser tab after the section', async () => {
    server.use(http.get('*/api/admin/hunts/7', () => HttpResponse.json(adminHunt())));
    renderAt('/admin/hunts/7');
    await screen.findByLabelText('Bag limits and notes');
    expect(document.title).toBe('Hunts · Admin · Georgia Hunting Seasons');
  });

  it('shows the not-found page for an unknown admin address', async () => {
    renderAt('/admin/no-such-section');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });
});

describe('editing a hunt', () => {
  it('saves with the version it was read at, and the row becomes a staff edit', async () => {
    const user = userEvent.setup();
    let sent: Record<string, unknown> | null = null;
    let current = adminHunt();
    server.use(
      http.get('*/api/admin/hunts/7', () => HttpResponse.json(current)),
      http.put('*/api/admin/hunts/7', async ({ request }) => {
        sent = (await request.json()) as Record<string, unknown>;
        current = adminHunt({ ...sent, origin: 'manual', version: 2, edited_by: 'staff@example.org' });
        return HttpResponse.json(current);
      }),
    );
    renderAt('/admin/hunts/7');

    const notes = await screen.findByLabelText('Bag limits and notes');
    await user.type(notes, 'Two deer per day');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Hunt saved')).toBeInTheDocument();
    expect(sent).toMatchObject({
      version: 1,
      bag_limit_notes: 'Two deer per day',
      specifications: ['Quota', 'Quota: 30'],
      public_land_id: 3,
      start_date: '2026-09-12',
    });
    expect(await screen.findByText('Staff edit')).toBeInTheDocument();
  });

  it('puts a late answer to one of the staff on nobody else’s page', async () => {
    const next = { config: INVITE_CONFIG, user: meUser({ id: 'next', name: 'Next Staff' }) };
    const queryClient = createQueryClient({ retry: false });
    let answered = false;
    server.use(
      http.get('*/api/admin/hunts/7', () => HttpResponse.json(adminHunt())),
      http.put('*/api/admin/hunts/7', () => {
        server.use(meHandler(next));
        queryClient.setQueryData(['me'], next);
        answered = true;
        return HttpResponse.json(adminHunt({ version: 2, bag_limit_notes: 'For the first one' }));
      }),
    );
    render(<App router={createAppRouter('/admin/hunts/7')} queryClient={queryClient} />);
    await userEvent.type(await screen.findByLabelText('Bag limits and notes'), 'Two');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(answered).toBe(true);
    });
    await act(() => new Promise((done) => setTimeout(done, 100)));
    expect(screen.queryByText('Hunt saved')).not.toBeInTheDocument();
    expect(await screen.findByLabelText('Bag limits and notes')).not.toHaveValue('For the first one');
  });

  it('explains a conflicting edit and offers to reload', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('*/api/admin/hunts/7', () => HttpResponse.json(adminHunt())),
      http.put('*/api/admin/hunts/7', () =>
        HttpResponse.json(
          { error: { code: 'CONFLICT', message: 'Someone else changed this hunt', requestId: 'r1' } },
          { status: 409 },
        ),
      ),
    );
    renderAt('/admin/hunts/7');
    await user.type(await screen.findByLabelText('Bag limits and notes'), 'x');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('This hunt changed while you were editing')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  });

  describe('with newer booklet data waiting', () => {
    const waiting = adminHunt({
      origin: 'manual',
      version: 2,
      bag_limit_notes: 'Staff note',
      has_pending_import: true,
      pending_import: {
        import_id: 12,
        imported_at: '2026-12-05T15:00:00.000Z',
        source_file: '2026-2027 Regs.pdf',
        values: pendingValues({ source_text: 'Reprinted text' }),
      },
    });

    it('compares the changed fields, and shows the rest on request', async () => {
      const user = userEvent.setup();
      server.use(http.get('*/api/admin/hunts/7', () => HttpResponse.json(waiting)));
      renderAt('/admin/hunts/7');

      const panel = await screen.findByRole('alert', { name: /Import #12 .* has newer booklet data for this hunt/ });
      const table = within(panel).getByRole('table');
      expect(within(table).getByRole('rowheader', { name: /Bag limit notes/ })).toBeInTheDocument();
      expect(within(table).getByText('Reprinted text').tagName).toBe('MARK');
      expect(within(table).queryByRole('rowheader', { name: 'Animal' })).not.toBeInTheDocument();
      await user.click(within(panel).getByRole('button', { name: 'Show all fields' }));
      expect(within(table).getByRole('rowheader', { name: 'Animal' })).toBeInTheDocument();
    });

    it('keeps this hunt’s values with the version it was read at', async () => {
      const user = userEvent.setup();
      let sent: unknown = null;
      let current = waiting;
      server.use(
        http.get('*/api/admin/hunts/7', () => HttpResponse.json(current)),
        http.post('*/api/admin/hunts/7/pending/dismiss', async ({ request }) => {
          sent = await request.json();
          current = { ...waiting, has_pending_import: false, pending_import: null };
          return HttpResponse.json(current);
        }),
      );
      renderAt('/admin/hunts/7');
      await user.click(await screen.findByRole('button', { name: "Keep this hunt's values" }));
      expect(await screen.findByText("Kept this hunt's values")).toBeInTheDocument();
      expect(sent).toEqual({ version: 2 });
      await waitFor(() => {
        expect(screen.queryByRole('alert', { name: /has newer booklet data/ })).not.toBeInTheDocument();
      });
    });

    it('uses the import’s data after confirming', async () => {
      const user = userEvent.setup();
      let sent: unknown = null;
      let current = waiting;
      server.use(
        http.get('*/api/admin/hunts/7', () => HttpResponse.json(current)),
        http.post('*/api/admin/hunts/7/pending/accept', async ({ request }) => {
          sent = await request.json();
          current = adminHunt({ version: 3, source_text: 'Reprinted text' });
          return HttpResponse.json(current);
        }),
      );
      renderAt('/admin/hunts/7');
      await user.click(await screen.findByRole('button', { name: "Use the import's data" }));
      const dialog = await screen.findByRole('dialog');
      await user.click(within(dialog).getByRole('button', { name: "Use the import's data" }));
      expect(await screen.findByText('Hunt updated from the import')).toBeInTheDocument();
      expect(sent).toEqual({ version: 2 });
      expect(await screen.findByText('Booklet')).toBeInTheDocument();
    });
  });

  it('asks for a tag when the dates are cleared, before sending anything', async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(
      http.get('*/api/admin/hunts/7', () => HttpResponse.json(adminHunt({ start_date: null, end_date: null }))),
      http.put('*/api/admin/hunts/7', () => {
        calls++;
        return HttpResponse.json(adminHunt());
      }),
    );
    renderAt('/admin/hunts/7');
    await user.click(await screen.findByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText(/Without dates, add "Dates Not Published"/)).toBeInTheDocument();
    expect(calls).toBe(0);
  });
});

describe('lookup lists', () => {
  it('merges one spelling into another', async () => {
    const user = userEvent.setup();
    let merged: { path: string; body: unknown } | null = null;
    server.use(
      http.post('*/api/admin/lookups/animal/:id/merge', async ({ request, params }) => {
        merged = { path: String(params.id), body: await request.json() };
        return HttpResponse.json({ ...ANIMALS[1], hunts: 42 });
      }),
    );
    renderAt('/admin/lookups?kind=animal');

    await user.click(await screen.findByRole('button', { name: 'Actions for Hog' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Merge into…', hidden: true }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('combobox', { name: 'Merge into' }));
    await user.click(await screen.findByRole('option', { name: 'Feral Hog', hidden: true }));
    await user.click(within(dialog).getByRole('button', { name: 'Merge' }));

    await waitFor(() => {
      expect(merged).toEqual({ path: '3', body: { into: 2 } });
    });
  });
});

describe('booklet imports', () => {
  it('lists past imports and shows their warnings', async () => {
    const user = userEvent.setup();
    renderAt('/admin/imports');
    expect(await screen.findByText('2026-2027 Regs.pdf')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '1 warnings' }));
    expect(await screen.findByText(/Kept staff-edited hunt #7/)).toBeInTheDocument();
  });

  it("attaches a year's booklet PDF to draw its page pictures", async () => {
    const user = userEvent.setup();
    let pages = 0;
    let sentSeason: string | undefined;
    server.use(
      http.get('*/api/admin/booklets', () =>
        HttpResponse.json({ years: [{ season: 2026, pages, file: '2026-2027 Regulations.pdf' }], drawing: true }),
      ),
      http.post('*/api/admin/booklets/:season/pdf', ({ params }) => {
        sentSeason = String(params.season);
        pages = 84;
        return HttpResponse.json({ season: 2026, drawn: 84, failed: [], skipped: false });
      }),
    );
    renderAt('/admin/imports');
    const table = await screen.findByRole('table', { name: 'Page pictures' });
    expect(within(table).getByText('None')).toBeInTheDocument();
    const attach = within(table).getByRole('button', { name: 'Attach PDF for the 2026–2027 booklet' });
    // FileButton keeps its input beside the button.
    const input = attach.parentElement?.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error('no file input');
    await user.upload(input, new File(['%PDF-1.7'], '2026-2027 Regulations.pdf', { type: 'application/pdf' }));
    expect(await screen.findByText('84 pages stored')).toBeInTheDocument();
    expect(sentSeason).toBe('2026');
    expect(await within(table).findByText('84 pages')).toBeInTheDocument();
  });
});

describe('the booklet beside a hunt', () => {
  const booklet = {
    season: 2026,
    file: '2026-2027 Regulations.pdf',
    excerpt: {
      key: 'allatoona',
      page_from: 34,
      page_to: 34,
      body: {
        kind: 'listing' as const,
        name: 'ALLATOONA WMA',
        location_type: 'WMA' as const,
        lines: [
          {
            kind: 'title' as const,
            text: 'ALLATOONA WMA',
            page: 34,
            box: [300, 700, 120, 10] as [number, number, number, number],
          },
          {
            kind: 'label' as const,
            text: 'ARCHERY',
            page: 34,
            box: [300, 680, 50, 8] as [number, number, number, number],
          },
          {
            kind: 'hunt' as const,
            text: 'Sept. 12-Oct. 16',
            page: 34,
            box: [306, 670, 80, 8] as [number, number, number, number],
          },
        ],
      },
    },
    lines: [2],
    staff_edited: false,
  };

  it('shows our text, and the printed page with the hunt’s line outlined', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('*/api/admin/hunts/7', () =>
        HttpResponse.json(
          adminHunt({
            booklet,
            booklet_pages: { count: 84, scale: 2, pages: [{ page: 34, width: 1152, height: 1512 }] },
          }),
        ),
      ),
    );
    renderAt('/admin/hunts/7');
    const panel = await screen.findByRole('region', { name: 'Booklet' });
    expect(within(panel).getByText('Sept. 12-Oct. 16')).toBeInTheDocument();
    await user.click(within(panel).getByRole('tab', { name: 'Printed page' }));
    const picture = await within(panel).findByRole('img', { name: 'Page 34 of the 2026–2027 booklet' });
    expect(picture).toHaveAttribute('src', '/api/admin/booklets/2026/pages/34');
    const outline = panel.querySelector<HTMLElement>('[data-hunt-line]');
    // x 306 − 2 of 576 pt; the line's top (670 + 8 − 1 pt) is 79 pt below the 756 pt page's top.
    expect(outline?.style.left).toMatch(/^52\.7/);
    expect(outline?.style.top).toMatch(/^10\.4/);
    expect(within(panel).getByRole('link', { name: /Open full size/ })).toHaveAttribute(
      'href',
      '/api/admin/booklets/2026/pages/34',
    );
  });

  it('says how to get the pictures when this server has none', async () => {
    const user = userEvent.setup();
    server.use(http.get('*/api/admin/hunts/7', () => HttpResponse.json(adminHunt({ booklet, booklet_pages: null }))));
    renderAt('/admin/hunts/7');
    const panel = await screen.findByRole('region', { name: 'Booklet' });
    await user.click(within(panel).getByRole('tab', { name: 'Printed page' }));
    expect(
      await within(panel).findByText(/This server has no page pictures for the 2026–2027 booklet/),
    ).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'Booklet imports' })).toHaveAttribute('href', '/admin/imports');
  });
});

describe('users', () => {
  const users = [
    managedUser({ id: 'u1', email: 'staff@example.org', name: 'Sam Staff' }),
    managedUser({ id: 'u2', email: 'new@example.org', name: 'New Person', status: 'invited', signInMethods: [] }),
    managedUser({ id: 'u3', email: 'old@example.org', name: 'Old Hand', status: 'disabled', disabledReason: 'Left' }),
  ];

  it('lists accounts with their status; your own row links to your account page instead of actions', async () => {
    server.use(http.get('*/api/admin/users', () => HttpResponse.json({ users, total: 3, limit: 1000 })));
    renderAt('/admin/users');
    expect(await screen.findByText('new@example.org')).toBeInTheDocument();
    expect(screen.getByText('Invited')).toBeInTheDocument();
    expect(screen.getByText('Disabled')).toBeInTheDocument();
    expect(screen.getByText('Left')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Actions for Sam Staff' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Account' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Actions for New Person' })).toBeInTheDocument();
  });

  it('invites by email, name and role', async () => {
    const user = userEvent.setup();
    let sent: unknown = null;
    server.use(
      http.get('*/api/admin/users', () => HttpResponse.json({ users, total: 3, limit: 1000 })),
      http.post('*/api/admin/users/invite', async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json(managedUser({ id: 'u9', status: 'invited' }), { status: 201 });
      }),
    );
    renderAt('/admin/users');
    await user.click(await screen.findByRole('button', { name: 'Invite' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/^Email/), 'warden@example.org');
    await user.type(within(dialog).getByLabelText(/^Name/), 'Game Warden');
    await user.click(within(dialog).getByRole('button', { name: 'Send invitation' }));
    await waitFor(() => {
      expect(sent).toEqual({ email: 'warden@example.org', name: 'Game Warden', role: 'admin' });
    });
    expect(await screen.findByText('Invitation sent to warden@example.org')).toBeInTheDocument();
  });

  it('disables an account with a reason, and shows why the server refused', async () => {
    const user = userEvent.setup();
    let sent: unknown = null;
    server.use(
      http.get('*/api/admin/users', () => HttpResponse.json({ users, total: 3, limit: 1000 })),
      http.post('*/api/admin/users/u2/disable', async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json(
          { error: { code: 'CONFLICT', message: 'This is the only administrator.', requestId: 'r' } },
          { status: 409 },
        );
      }),
    );
    renderAt('/admin/users');
    await user.click(await screen.findByRole('button', { name: 'Actions for New Person' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Disable…', hidden: true }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/^Reason/), 'Duplicate account');
    await user.click(within(dialog).getByRole('button', { name: 'Disable' }));
    expect(await within(dialog).findByText('This is the only administrator.')).toBeInTheDocument();
    expect(sent).toEqual({ reason: 'Duplicate account' });
  });
});
