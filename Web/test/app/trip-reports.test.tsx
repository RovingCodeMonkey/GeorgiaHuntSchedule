/**
 * Trip message reporting & staff moderation UI:
 * - non-maker sees the ⋯ menu -> Report on another member's message and submits a reason
 * - ReportsPage shows only the reported message & photo (no trip name) and invokes Remove / Dismiss
 */
import type { AdminNearbyReportDto, AdminReportDto, TripEventDto } from '@ga-hunts/api/rpc';
import { notifications } from '@mantine/notifications';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { adminReadHandlers } from '../msw/admin';
import {
  freeDaysHandlers,
  friendsHandler,
  INVITE_CONFIG,
  invitesHandlers,
  marksHandlers,
  meHandler,
  meUser,
} from '../msw/auth';
import { DALE, logLine, person, SAM, samTrip, tripHandlers, type Sent } from '../msw/trips';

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
});
afterAll(() => {
  server.close();
});

const msg = (id: number, by: typeof SAM, text: string, at: string, over: Partial<TripEventDto> = {}): TripEventDto =>
  logLine(id, text, { kind: 'message', about: by, by, text, at, rev: id, ...over });

function renderAt(url: string): void {
  render(<App router={createAppRouter(url)} queryClient={createQueryClient({ retry: false })} />);
}

describe('trip message reporting', () => {
  it('shows Report in the message menu for non-makers and submits the reason', async () => {
    const t = samTrip({
      me: person(DALE, { role: 'member' }),
      people: [person(SAM, { role: 'maker' }), person(DALE, { role: 'member' })],
    });
    let reported: { eventId: string; reason: string } | null = null;
    server.use(
      meHandler({ config: INVITE_CONFIG, user: meUser({ id: DALE.id, role: 'user', staff: false, name: DALE.name }) }),
      ...tripHandlers(() => t, sent, {
        log: () => [msg(9, SAM, 'Offensive text', '2026-12-27T19:00:00.000Z', { rev: 2 })],
      }),
      http.post('*/api/trips/:id/messages/:eventId/report', async ({ params, request }) => {
        const body = (await request.json()) as { reason: string };
        reported = { eventId: String(params.eventId), reason: body.reason };
        return HttpResponse.json({ report_id: 42 }, { status: 201 });
      }),
      http.get('*/api/public-lands/:id', () => HttpResponse.json(null)),
      ...marksHandlers().handlers,
      ...freeDaysHandlers().handlers,
      ...invitesHandlers().handlers,
      friendsHandler(),
    );

    const user = userEvent.setup();
    renderAt('/trips/5?tab=messages');

    const log = await screen.findByRole('log', { name: 'Messages' });
    await user.click(within(log).getByRole('button', { name: 'Message options' }));
    // Non-maker gets Report, never Remove message.
    expect(screen.queryByRole('menuitem', { name: 'Remove message', hidden: true })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('menuitem', { name: 'Report', hidden: true }));

    const dialog = await screen.findByRole('dialog', { name: 'Report message' });
    expect(dialog).toHaveTextContent('only this message, its photo, and your reason');
    await user.type(within(dialog).getByLabelText('Reason'), 'Harassment');
    await user.click(within(dialog).getByRole('button', { name: 'Send report' }));

    await waitFor(() => {
      expect(reported).toEqual({ eventId: '9', reason: 'Harassment' });
    });
    expect(await screen.findByText('Report sent. Staff will review this message.')).toBeInTheDocument();
  });
});

describe('admin Reported messages page', () => {
  const sampleReport = (over: Partial<AdminReportDto> = {}): AdminReportDto => ({
    id: 7,
    status: 'open',
    reason: 'Inappropriate photo',
    created_at: '2026-12-27T19:10:00.000Z',
    resolved_at: null,
    resolved_by_name: null,
    reporter: { id: DALE.id, name: DALE.name, email: 'dale@example.org' },
    author: { id: SAM.id, name: SAM.name, email: 'sam@example.org' },
    message: {
      at: '2026-12-27T19:00:00.000Z',
      text: 'Look at this',
      removed: false,
      photos: [{ id: 12, width: 800, height: 600, alt: 'Reported picture', ready: true }],
    },
    ...over,
  });

  it('renders only reported message details and handles Remove and Dismiss', async () => {
    let current = [sampleReport()];
    let removedId: string | null = null;
    let dismissedId: string | null = null;
    server.use(
      meHandler({ config: INVITE_CONFIG, user: meUser() }),
      ...adminReadHandlers(),
      http.get('*/api/admin/reports/count', () =>
        HttpResponse.json({ open: current.filter((r) => r.status === 'open').length }),
      ),
      http.get('*/api/admin/reports', () =>
        HttpResponse.json({ reports: current, open: current.filter((r) => r.status === 'open').length }),
      ),
      http.post('*/api/admin/reports/:id/remove', ({ params }) => {
        removedId = String(params.id);
        const updated = sampleReport({
          status: 'removed',
          resolved_at: '2026-12-27T19:20:00.000Z',
          resolved_by_name: 'Admin',
          message: { at: '2026-12-27T19:00:00.000Z', text: '', removed: true, photos: [] },
        });
        current = [updated];
        return HttpResponse.json({ report: updated });
      }),
      http.post('*/api/admin/reports/:id/dismiss', ({ params }) => {
        dismissedId = String(params.id);
        const updated = sampleReport({ status: 'dismissed' });
        current = [updated];
        return HttpResponse.json({ report: updated });
      }),
    );

    const user = userEvent.setup();
    renderAt('/admin/reports');

    expect(await screen.findByRole('heading', { name: 'Reported messages' })).toBeInTheDocument();
    expect(await screen.findByText('Look at this')).toBeInTheDocument();
    expect(screen.getByText('Inappropriate photo')).toBeInTheDocument();
    const img = screen.getByAltText('Reported picture');
    expect(img).toHaveAttribute('src', '/api/admin/reports/7/photos/12?size=thumb');

    await user.click(screen.getByRole('button', { name: 'Remove' }));
    const confirm = await screen.findByRole('dialog', { name: 'Remove message from report #7?' });
    await user.click(within(confirm).getByRole('button', { name: 'Remove message' }));

    await waitFor(() => {
      expect(removedId).toBe('7');
    });
    expect(await screen.findByText('Message removed')).toBeInTheDocument();

    // Test Dismiss on a fresh open report.
    current = [sampleReport({ id: 8 })];
    renderAt('/admin/reports');
    const [firstDismiss] = await screen.findAllByRole('button', { name: 'Dismiss' });
    if (!firstDismiss) throw new Error('expected Dismiss button');
    await user.click(firstDismiss);
    await waitFor(() => {
      expect(dismissedId).toBe('8');
    });
  });

  it('lists reported nearby requests and dismisses one', async () => {
    let open = true;
    let dismissedId: string | null = null;
    const report = (): AdminNearbyReportDto => ({
      id: 3,
      status: open ? 'open' : 'dismissed',
      reason: 'He is not missing',
      created_at: '2026-12-27T19:10:00.000Z',
      resolved_at: null,
      resolved_by_name: null,
      reporter: { id: DALE.id, name: DALE.name, email: 'dale@example.org' },
      about: { id: SAM.id, name: SAM.name, email: 'sam@example.org' },
      requested_by: null,
      requested_by_kind: 'auto',
      area_label: 'Greene County',
      asked_at: '2026-12-27T18:10:00.000Z',
      ask_status: 'open',
    });
    server.use(
      meHandler({ config: INVITE_CONFIG, user: meUser() }),
      http.get('*/api/admin/reports/nearby', () => HttpResponse.json({ reports: open ? [report()] : [] })),
      http.post('*/api/admin/reports/nearby/:id/dismiss', ({ params }) => {
        dismissedId = String(params.id);
        open = false;
        return HttpResponse.json({ report: report() });
      }),
      http.get('*/api/admin/reports', () => HttpResponse.json({ reports: [], open: 0 })),
      ...adminReadHandlers(),
    );

    const user = userEvent.setup();
    renderAt('/admin/reports');

    expect(await screen.findByRole('heading', { name: 'Reported nearby requests' })).toBeInTheDocument();
    expect(await screen.findByText('He is not missing')).toBeInTheDocument();
    expect(screen.getByText('Greene County')).toBeInTheDocument();
    expect(screen.getByText(`${SAM.name} (sam@example.org)`)).toBeInTheDocument();
    expect(screen.getByText('The site, after 24 hours overdue')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Dismiss nearby report #3' }));
    await waitFor(() => {
      expect(dismissedId).toBe('3');
    });
    expect(await screen.findByText('No open reported requests.')).toBeInTheDocument();
  });
});
