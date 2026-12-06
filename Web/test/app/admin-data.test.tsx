import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { DataLoad, DataSourceSummary } from '../../src/admin/api';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { adminReadHandlers } from '../msw/admin';
import { INVITE_CONFIG, meHandler, meUser } from '../msw/auth';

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

function renderAt(url: string): void {
  render(<App router={createAppRouter(url)} queryClient={createQueryClient({ retry: false })} />);
}

const SOURCE: DataSourceSummary = {
  key: 'wma-summaries',
  name: 'WMA hunt summaries',
  description: 'Hunters and deer or bears checked in per WMA hunt.',
  publisher: 'Georgia DNR',
  ways: ['fetch'],
  seasonal: true,
  seasonUnit: 'hunt-year',
  seasons: [2024, 2025],
  lastApplied: null,
  staged: 1,
  lastChecked: null,
  badge: { kind: 'review', label: '1 to review', detail: null },
};

const LOAD: DataLoad = {
  id: 7,
  sourceKey: 'wma-summaries',
  seasonStartYear: 2025,
  origin: 'fetch',
  status: 'staged',
  baseLoadId: 3,
  sourceUrl: 'https://example.org/layer',
  fileName: null,
  fileSha256: null,
  inputSha256: 'a'.repeat(64),
  archiveKeys: [`raw/wma-summaries/${'b'.repeat(64)}.json`],
  counts: { added: 1, changed: 1, removed: 0, unchanged: 40 },
  errorCount: 0,
  warningCount: 1,
  createdAt: '2026-12-05T15:00:00.000Z',
  createdBy: 'u1',
  createdByLabel: 'staff@example.org',
  appliedAt: null,
  appliedByLabel: null,
  restoredFrom: null,
  preview: {
    counts: { added: 1, changed: 1, removed: 0, unchanged: 40 },
    changes: [
      {
        kind: 'added',
        key: '9:Deer',
        label: 'Allatoona WMA: Deer · Deer Archery',
        before: null,
        after: { Place: 'Allatoona WMA', Hunters: 12 },
      },
      {
        kind: 'changed',
        key: '1:Deer',
        label: 'Allatoona WMA: Deer · Deer Firearms',
        before: { Place: 'Allatoona WMA', Hunters: 50 },
        after: { Place: 'Allatoona WMA', Hunters: 60 },
      },
    ],
    facts: [{ label: 'Rows from the source', value: 43 }],
    notMatched: ['Zzyzx Tract'],
    looseMatches: [],
    errors: [],
    warnings: ['1 area names matched none of our places; their rows won’t be stored'],
  },
};

describe('admin data sources', () => {
  it('lists the sources, with what is waiting, beside the booklet', async () => {
    server.use(
      http.get('*/api/admin/data/sources', () => HttpResponse.json([SOURCE])),
      http.get('*/api/admin/data/aliases', () => HttpResponse.json([])),
    );
    renderAt('/admin/data');
    expect(await screen.findByRole('link', { name: 'WMA hunt summaries' })).toBeInTheDocument();
    expect(screen.getByText('2024–26 (2 seasons)')).toBeInTheDocument();
    expect(screen.getByText('1 to review')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Hunting regulations booklet' })).toBeInTheDocument();
    // The admin menu counts the source waiting.
    expect(screen.getByLabelText('1 waiting for review')).toBeInTheDocument();
  });

  it('checks a source now and opens the load it staged', async () => {
    const user = userEvent.setup();
    const checked: DataSourceSummary = {
      ...SOURCE,
      ways: ['fetch', 'check'],
      staged: 0,
      lastChecked: '2026-12-05T08:12:00.000Z',
      badge: { kind: 'failing', label: 'Check failing', detail: 'HTTP 503 (last worked 2026-12-01)' },
    };
    let checks = 0;
    server.use(
      http.get('*/api/admin/data/sources', () => HttpResponse.json([checked])),
      http.get('*/api/admin/data/sources/wma-summaries/loads', () => HttpResponse.json([])),
      http.post('*/api/admin/data/sources/wma-summaries/check', () => {
        checks++;
        return HttpResponse.json({
          sourceKey: 'wma-summaries',
          outcome: 'staged',
          staged: [7],
          message: 'Layer edited Dec 4, 2026; figures changed for 2025–26: staged for review',
        });
      }),
      http.get('*/api/admin/data/loads/7', () => HttpResponse.json(LOAD)),
    );
    renderAt('/admin/data/wma-summaries');
    expect(await screen.findByText('Check failing')).toBeInTheDocument();
    expect(screen.getByText('HTTP 503 (last worked 2026-12-01)')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Check now' }));
    expect(await screen.findByRole('heading', { name: 'WMA hunt summaries, 2025–26' })).toBeInTheDocument();
    expect(checks).toBe(1);
  });

  it('fetches a spring source by its spring, sending the hunt year before it', async () => {
    const user = userEvent.setup();
    const turkey: DataSourceSummary = {
      ...SOURCE,
      key: 'turkey',
      name: 'Turkey harvest (Game Check)',
      seasonUnit: 'spring',
      seasons: [2021, 2022, 2023, 2024, 2025],
      staged: 0,
      badge: { kind: 'current', label: 'Up to date', detail: null },
    };
    const sent: unknown[] = [];
    server.use(
      http.get('*/api/admin/data/sources', () => HttpResponse.json([turkey])),
      http.get('*/api/admin/data/sources/turkey/loads', () =>
        HttpResponse.json([{ ...LOAD, id: 9, sourceKey: 'turkey', status: 'applied' }]),
      ),
      http.post('*/api/admin/data/sources/turkey/fetch', async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json({ ...LOAD, id: 8, sourceKey: 'turkey', seasonStartYear: 2026 }, { status: 201 });
      }),
      http.get('*/api/admin/data/loads/8', () =>
        HttpResponse.json({ ...LOAD, id: 8, sourceKey: 'turkey', seasonStartYear: 2026 }),
      ),
    );
    renderAt('/admin/data/turkey');
    expect(await screen.findByText(/Held: Springs 2022–26 \(5\)/)).toBeInTheDocument();
    expect(await screen.findByRole('cell', { name: 'Spring 2026' })).toBeInTheDocument();
    const field = screen.getByRole('textbox', { name: 'Spring' });
    await user.clear(field);
    await user.type(field, '2027');
    expect(screen.getByText('Hunt year 2026–27')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Fetch and preview' }));
    expect(
      await screen.findByRole('heading', { name: 'Turkey harvest (Game Check), Spring 2027' }),
    ).toBeInTheDocument();
    expect(sent).toEqual([{ season: 2026 }]);
  });

  it('shows a preview, and a stale apply asks to preview again', async () => {
    const user = userEvent.setup();
    let previews = 0;
    server.use(
      http.get('*/api/admin/data/sources', () => HttpResponse.json([SOURCE])),
      http.get('*/api/admin/data/loads/7', () => HttpResponse.json(LOAD)),
      http.post('*/api/admin/data/loads/7/apply', () =>
        HttpResponse.json(
          { error: { code: 'CONFLICT', message: 'Another load was applied since this preview; preview it again' } },
          { status: 409 },
        ),
      ),
      http.post('*/api/admin/data/loads/7/preview', () => {
        previews++;
        return HttpResponse.json(LOAD);
      }),
    );
    renderAt('/admin/data/loads/7');
    expect(await screen.findByRole('heading', { name: 'WMA hunt summaries, 2025–26' })).toBeInTheDocument();
    expect(screen.getByText('1 added')).toBeInTheDocument();
    expect(screen.getByText('Allatoona WMA: Deer · Deer Firearms')).toBeInTheDocument();
    expect(screen.getByText('50')).toHaveStyle({ textDecoration: 'line-through' });

    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByText('Another load was applied since this preview')).toBeInTheDocument();
    const stale = screen.getAllByRole('alert').find((a) => within(a).queryByText(/Preview it again/));
    if (!stale) throw new Error('no stale-preview alert');
    await user.click(within(stale).getByRole('button', { name: 'Preview again' }));
    await waitFor(() => {
      expect(previews).toBe(1);
    });
  });

  it('disables Apply while the preview has errors', async () => {
    server.use(
      http.get('*/api/admin/data/sources', () => HttpResponse.json([SOURCE])),
      http.get('*/api/admin/data/loads/7', () =>
        HttpResponse.json({ ...LOAD, preview: { ...LOAD.preview, errors: ['No rows for the 2025–2026 season'] } }),
      ),
    );
    renderAt('/admin/data/loads/7');
    expect(await screen.findByText('No rows for the 2025–2026 season')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
  });

  it('edits the CWD county list from the one in use, then opens its preview', async () => {
    const user = userEvent.setup();
    const cwd: DataSourceSummary = {
      ...SOURCE,
      key: 'cwd',
      name: 'CWD Management Area',
      ways: ['form'],
      seasonal: false,
      seasons: [],
      staged: 0,
      badge: { kind: 'unchecked', label: 'Not checked', detail: 'This server doesn’t check this source' },
    };
    const input = {
      kind: 'cwd' as const,
      name: 'Chronic Wasting Disease Management Area',
      source_url: 'https://georgiawildlife.com/CWD',
      as_of: '2026-11-13',
      counties: [
        { county: 'Coffee', since: '2026-11-13' },
        { county: 'Lowndes', since: null },
      ],
    };
    const posted: unknown[] = [];
    server.use(
      http.get('*/api/admin/data/sources', () => HttpResponse.json([SOURCE, cwd])),
      http.get('*/api/admin/data/sources/cwd/current', () => HttpResponse.json({ input })),
      http.get('*/api/admin/lookups/county', () =>
        HttpResponse.json({
          kind: 'county',
          entries: [{ id: 1, name: 'Brooks', hunts: 0, publicLands: 0 }],
        }),
      ),
      http.post('*/api/admin/data/sources/cwd/form', async ({ request }) => {
        posted.push(await request.json());
        return HttpResponse.json({ ...LOAD, id: 9, sourceKey: 'cwd', seasonStartYear: null }, { status: 201 });
      }),
      http.get('*/api/admin/data/loads/9', () =>
        HttpResponse.json({ ...LOAD, id: 9, sourceKey: 'cwd', seasonStartYear: null }),
      ),
    );
    renderAt('/admin/data/cwd/edit');
    expect(await screen.findByRole('heading', { name: 'Edit: CWD Management Area' })).toBeInTheDocument();
    expect(await screen.findByText('Counties (2)')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove Coffee' }));
    await user.type(screen.getByRole('combobox', { name: 'Add a county' }), 'Brooks');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await user.type(screen.getByLabelText('Brooks: since'), '2026-12-01');
    expect(screen.getByText('+ Brooks · − Coffee')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Preview changes' }));
    expect(await screen.findByRole('heading', { name: 'CWD Management Area' })).toBeInTheDocument();
    expect(posted).toEqual([
      {
        season: null,
        input: {
          ...input,
          counties: [
            { county: 'Brooks', since: '2026-12-01' },
            { county: 'Lowndes', since: null },
          ],
        },
      },
    ]);
  });

  it('marks a name that matched nothing as not one of ours, then previews again', async () => {
    const user = userEvent.setup();
    const aliases: unknown[] = [];
    let previews = 0;
    server.use(
      http.get('*/api/admin/data/sources', () => HttpResponse.json([SOURCE])),
      http.get('*/api/admin/data/loads/7', () => HttpResponse.json(LOAD)),
      http.post('*/api/admin/data/aliases', async ({ request }) => {
        aliases.push(await request.json());
        return HttpResponse.json({}, { status: 201 });
      }),
      http.post('*/api/admin/data/loads/7/preview', () => {
        previews++;
        return HttpResponse.json(LOAD);
      }),
    );
    renderAt('/admin/data/loads/7');
    expect(await screen.findByText('Zzyzx Tract')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Not one of ours' }));
    await waitFor(() => {
      expect(previews).toBe(1);
    });
    expect(aliases).toEqual([{ source_name: 'Zzyzx Tract', ignore: true }]);
  });
});
