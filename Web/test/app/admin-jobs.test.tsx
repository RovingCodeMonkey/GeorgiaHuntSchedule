import { notifications } from '@mantine/notifications';
import type { Job, VerificationReport } from '@ga-hunts/api/rpc';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { adminWrites, type DataSourceSummary } from '../../src/admin/api';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { adminReadHandlers, IMPORTS, staffJob } from '../msw/admin';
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

function renderAt(url: string): void {
  render(<App router={createAppRouter(url)} queryClient={createQueryClient({ retry: false })} />);
}

/** The job as each look finds it; the last one stays. */
function looks(...states: readonly Job[]): { readonly count: () => number } {
  let count = 0;
  server.use(
    http.get('*/api/admin/jobs', () => {
      const job = states[Math.min(count, states.length - 1)];
      count++;
      return HttpResponse.json({ jobs: job ? [job] : [] });
    }),
  );
  return { count: () => count };
}

const ended = (): { startedAt: string; finishedAt: string } => ({
  startedAt: new Date().toISOString(),
  finishedAt: new Date().toISOString(),
});
const PASSED: VerificationReport = { passed: true, checks: [], areas: [] };
const pdf = (): File => new File(['%PDF-1.7'], '2026-2027 Regs.pdf', { type: 'application/pdf' });

/** Mantine keeps the file input beside its button. */
function fileInputBeside(button: HTMLElement): HTMLInputElement {
  const input = button.closest('form, td')?.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error('no file input');
  return input;
}

async function sendBooklet(): Promise<void> {
  const user = userEvent.setup();
  const send = await screen.findByRole('button', { name: 'Import' });
  await user.upload(fileInputBeside(send), pdf());
  await user.click(send);
}

describe('booklet import jobs', () => {
  it('shows how the import is going, then its summary, its rows and the new entry in the history', async () => {
    const reading = staffJob('booklet-import', {
      status: 'running',
      progress: { step: 'reading', done: 28, total: 112 },
    });
    const done = staffJob('booklet-import', {
      status: 'done',
      ...ended(),
      result: {
        seasonStartYear: 2026,
        import: {
          importId: 5,
          seasonStartYear: 2026,
          rowsInserted: 12,
          rowsReplaced: 0,
          rowsUpdated: 1100,
          rowsKept: 3,
        },
        verification: PASSED,
        records: 1112,
        warnings: 4,
      },
    });
    let history = 0;
    let looked = { count: (): number => 0 };
    server.use(
      http.post('*/api/admin/imports', () => {
        looked = looks(staffJob('booklet-import'), reading, done);
        return HttpResponse.json(staffJob('booklet-import'), { status: 202 });
      }),
      http.get('*/api/admin/imports', () => {
        history++;
        return HttpResponse.json({ imports: IMPORTS });
      }),
    );
    renderAt('/admin/imports');
    await sendBooklet();

    const card = await screen.findByRole('article', { name: 'Import of 2026-2027 Regs.pdf' });
    expect(await within(card).findByText('Reading page 28 of 112')).toBeInTheDocument();
    expect(within(card).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
    const before = history;
    expect(await within(card).findByText('1100 updated')).toBeInTheDocument();
    expect(within(card).getByText('3 staff edits kept')).toBeInTheDocument();
    expect(within(card).getByText('4 parser warnings')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Download the rows (Excel)' })).toHaveAttribute(
      'href',
      '/api/admin/jobs/21/rows?format=xlsx',
    );
    await waitFor(() => {
      expect(history).toBeGreaterThan(before);
    });

    // Nothing unfinished: after reading everything again once, the page stops asking.
    await waitFor(() => {
      expect(looked.count()).toBe(4);
    });
    await new Promise((resolve) => setTimeout(resolve, 2_300));
    expect(looked.count()).toBe(4);
  });

  it('shows how an earlier import ended, with the checks that refused it', async () => {
    looks(
      staffJob('booklet-import', {
        status: 'failed',
        ...ended(),
        error: 'Booklet verification failed',
        result: {
          seasonStartYear: 2026,
          import: null,
          verification: {
            passed: false,
            checks: [
              { name: 'Every area found', passed: false, detail: '1 of 120 is missing' },
              { name: 'Dates in the season', passed: true, detail: 'all' },
            ],
            areas: [{ name: 'Allatoona WMA', type: 'WMA', pages: '34', rows: 0, status: 'MISSING' }],
          },
          records: 900,
          warnings: 0,
        },
      }),
    );
    renderAt('/admin/imports');
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Verification failed, so the booklet was not imported')).toBeInTheDocument();
    expect(within(alert).getByText('1 of 120 is missing', { exact: false })).toBeInTheDocument();
    expect(within(alert).queryByText(/Dates in the season/)).not.toBeInTheDocument();
    expect(within(alert).getByText('Missing areas: Allatoona WMA')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Download the rows/ })).not.toBeInTheDocument();
  });

  it('leaves out a job that ended more than a day ago', async () => {
    const seen = looks(
      staffJob('booklet-import', { status: 'failed', error: 'Old', finishedAt: '2026-01-01T00:00:00.000Z' }),
    );
    renderAt('/admin/imports');
    expect(await screen.findByText('2026-2027 Regs.pdf')).toBeInTheDocument();
    await waitFor(() => {
      expect(seen.count()).toBeGreaterThan(0);
    });
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
  });

  it('says so when the same year is being imported already', async () => {
    const message = 'Job 20 already works on the 2026–2027 booklet';
    server.use(
      http.post('*/api/admin/imports', () =>
        HttpResponse.json({ error: { code: 'CONFLICT', message, requestId: 'r' } }, { status: 409 }),
      ),
    );
    renderAt('/admin/imports');
    await sendBooklet();
    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it.each([
    { kind: 'booklet-import', write: 'importBooklet' },
    { kind: 'booklet-pictures', write: 'attachBookletPdf' },
  ] as const)('keeps a $kind job off the page of whoever signed in during its upload', async ({ kind, write }) => {
    const queryClient = createQueryClient({ retry: false });
    // Held back here, not by the test server: Node's fetch gives up on a jsdom file whose answer isn't there at once.
    let answer = (): void => undefined;
    const sent = vi.spyOn(adminWrites, write).mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = () => {
            resolve(staffJob(kind));
          };
        }),
    );
    render(<App router={createAppRouter('/admin/imports')} queryClient={queryClient} />);
    if (kind === 'booklet-import') await sendBooklet();
    else {
      const attach = await screen.findByRole('button', { name: 'Attach PDF for the 2026–2027 booklet' });
      await userEvent.setup().upload(fileInputBeside(attach), pdf());
    }
    await waitFor(() => {
      expect(sent).toHaveBeenCalledOnce();
    });
    const next = { config: INVITE_CONFIG, user: meUser({ id: 'next' }) };
    server.use(meHandler(next));
    const kept: unknown[] = [];
    const stop = queryClient.getQueryCache().subscribe(({ query }) => {
      if (query.queryKey[1] === 'jobs') kept.push(...((query.state.data as readonly Job[] | undefined) ?? []));
    });
    act(() => {
      queryClient.setQueryData(['me'], next);
    });
    answer();
    await act(() => new Promise((done) => setTimeout(done, 100)));
    stop();
    sent.mockRestore();
    expect(kept).toEqual([]);
  });

  it("draws a year's page pictures from its PDF", async () => {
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
        looks(
          staffJob('booklet-pictures', { status: 'running', progress: { step: 'drawing', done: 12, total: 84 } }),
          staffJob('booklet-pictures', {
            status: 'done',
            ...ended(),
            result: { season: 2026, drawn: 84, failed: [], skipped: false },
          }),
        );
        return HttpResponse.json(staffJob('booklet-pictures'), { status: 202 });
      }),
    );
    renderAt('/admin/imports');
    const table = await screen.findByRole('table', { name: 'Page pictures' });
    expect(within(table).getByText('None')).toBeInTheDocument();
    const attach = within(table).getByRole('button', { name: 'Attach PDF for the 2026–2027 booklet' });
    await user.upload(fileInputBeside(attach), pdf());
    expect(await screen.findByText('Drawing page 12 of 84')).toBeInTheDocument();
    expect(attach).toBeDisabled();
    expect(await within(table).findByText('84 pages')).toBeInTheDocument();
    expect(sentSeason).toBe('2026');
  });
});

describe('land outline jobs', () => {
  const OUTLINES: DataSourceSummary = {
    key: 'land-outlines',
    name: 'Land outlines (DNR, PAD-US)',
    description: 'The outlines of our lands.',
    publisher: 'Georgia DNR',
    ways: ['fetch', 'check'],
    uploadExtensions: [],
    seedFiles: ['Outlines'],
    seasonal: false,
    seasonUnit: 'hunt-year',
    seasons: [],
    lastApplied: null,
    staged: 0,
    clash: null,
    lastChecked: null,
    badge: { kind: 'current', label: 'Up to date', detail: null },
  };

  it('checks the outlines in the background and links what it staged', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('*/api/admin/data/sources', () => HttpResponse.json([OUTLINES])),
      http.get('*/api/admin/data/sources/land-outlines/loads', () => HttpResponse.json([])),
      http.post('*/api/admin/data/sources/land-outlines/check', () => {
        looks(
          staffJob('land-outlines', { status: 'running', progress: { step: 'building', done: null, total: null } }),
          staffJob('land-outlines', {
            status: 'done',
            ...ended(),
            result: {
              loadId: 9,
              check: { sourceKey: 'land-outlines', outcome: 'staged', staged: [9], message: '2 outlines changed' },
            },
          }),
        );
        return HttpResponse.json(staffJob('land-outlines'), { status: 202 });
      }),
    );
    renderAt('/admin/data/land-outlines');
    await user.click(await screen.findByRole('button', { name: 'Check now' }));
    const card = await screen.findByRole('article', { name: 'Land outlines' });
    expect(await within(card).findByText('Matching the outlines to our lands')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fetch and preview' })).toBeDisabled();
    expect(await within(card).findByRole('link', { name: 'Review the outlines' })).toHaveAttribute(
      'href',
      '/admin/data/loads/9',
    );
    expect(within(card).getByText('2 outlines changed')).toBeInTheDocument();
  });
});
