import type { QueryClient } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { adminWrites, type DataLoad, type DataSourceSummary } from '../../src/admin/api';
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

function renderAt(url: string, router = createAppRouter(url)): QueryClient {
  const queryClient = createQueryClient({ retry: false });
  render(<App router={router} queryClient={queryClient} />);
  return queryClient;
}

const SOURCE: DataSourceSummary = {
  key: 'wma-summaries',
  name: 'WMA hunt summaries',
  description: 'Hunters and deer or bears checked in per WMA hunt.',
  publisher: 'Georgia DNR',
  ways: ['fetch'],
  uploadExtensions: [],
  seedFiles: ['Seed file'],
  seasonal: true,
  seasonUnit: 'hunt-year',
  seasons: [2024, 2025],
  lastApplied: null,
  staged: 1,
  clash: null,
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
  openClashCount: 0,
  choices: {},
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

describe.each(['with the answer', 'while the page refreshes'] as const)(
  'a preview that is ready once someone else has signed in here, %s',
  (signsIn) => {
    const cwd: DataSourceSummary = {
      ...SOURCE,
      key: 'cwd',
      name: 'CWD Management Area',
      ways: ['form'],
      seasonal: false,
    };
    const rut: DataSourceSummary = {
      ...SOURCE,
      key: 'rut',
      name: 'Deer rut map',
      ways: ['upload', 'form'],
      uploadExtensions: ['json'],
      seasonal: false,
    };
    const routes: DataSourceSummary = {
      ...SOURCE,
      key: 'mast-routes',
      name: 'Acorn routes',
      ways: ['form'],
      seasonal: false,
    };
    const checked: DataSourceSummary = { ...SOURCE, ways: ['fetch', 'check'] };
    const inputs = {
      cwd: {
        kind: 'cwd',
        name: 'CWD',
        source_url: 'https://example.org',
        as_of: '2026-11-13',
        counties: [
          { county: 'Coffee', since: null },
          { county: 'Lowndes', since: null },
        ],
      },
      rut: {
        format: 'ga-hunts/rut/v1',
        source: { key: 'ga-map', name: 'DNR rut map', url: 'https://example.org' },
        counties: [{ county: 'Appling', peak_start: '11-03', low_sample: false }],
      },
      'mast-routes': { routes: [{ route: 'Allatoona', wma: 'Allatoona WMA', counties: [] }] },
    };
    const click = async (name: string): Promise<void> => {
      await userEvent.click(await screen.findByRole('button', { name }));
    };

    it.each([
      { what: 'Check now', source: checked, write: 'checkSource', page: '', start: () => click('Check now') },
      {
        what: 'Fetch and preview',
        source: checked,
        write: 'fetchLoad',
        page: '',
        start: () => click('Fetch and preview'),
      },
      { what: 'Restore', source: checked, write: 'restoreLoad', page: '', start: () => click('Restore') },
      {
        what: 'an upload',
        source: rut,
        write: 'uploadLoad',
        page: '',
        start: async () => {
          const send = await screen.findByRole('button', { name: 'Upload and preview' });
          const picker = document.querySelector<HTMLInputElement>('input[type="file"]');
          if (!picker) throw new Error('no file input');
          await userEvent.upload(picker, new File(['{}'], 'rut.json', { type: 'application/json' }));
          await userEvent.click(send);
        },
      },
      {
        what: 'the CWD form',
        source: cwd,
        write: 'stageForm',
        page: '/edit',
        start: async () => {
          await click('Remove Coffee');
          await click('Preview changes');
        },
      },
      {
        what: 'the rut form',
        source: rut,
        write: 'stageForm',
        page: '/edit',
        start: async () => {
          await userEvent.click(await screen.findByRole('switch', { name: 'Appling: less certain' }));
          await click('Preview changes');
        },
      },
      {
        what: 'the other forms',
        source: routes,
        write: 'stageForm',
        page: '/edit',
        start: async () => {
          await userEvent.type(await screen.findByRole('textbox', { name: 'Add a route' }), 'Burnt Mountain');
          await click('Add');
          await userEvent.type(screen.getByRole('textbox', { name: 'Burnt Mountain: counties' }), 'Pickens');
          await click('Preview changes');
        },
      },
    ] as const)('stays off their page: $what', async ({ source, write, page, start }) => {
      const next = { config: INVITE_CONFIG, user: meUser({ id: 'next' }) };
      const url = `/admin/data/${source.key}${page}`;
      const loads: string[] = [];
      server.use(
        http.get('*/api/admin/data/sources', () => HttpResponse.json([source])),
        http.get('*/api/admin/data/sources/:key/loads', () => HttpResponse.json([{ ...LOAD, status: 'applied' }])),
        http.get('*/api/admin/data/sources/:key/current', ({ params }) =>
          HttpResponse.json({ input: inputs[params.key as keyof typeof inputs] }),
        ),
        http.get('*/api/admin/lookups/county', () => HttpResponse.json({ kind: 'county', entries: [] })),
        http.get('*/api/admin/data/loads/:id', ({ params }) => {
          loads.push(String(params.id));
          return HttpResponse.json({ ...LOAD, id: 9 });
        }),
      );
      const router = createAppRouter(url);
      const queryClient = renderAt(url, router);
      const signIn = (): void => {
        server.use(meHandler(next));
        queryClient.setQueryData(['me'], next);
      };
      const sent = vi.spyOn(adminWrites, write).mockImplementation(() => {
        if (signsIn === 'with the answer') signIn();
        else {
          server.use(
            http.get('*/api/admin/data/sources', async () => {
              await delay(30);
              signIn();
              return HttpResponse.json([source]);
            }),
          );
        }
        return Promise.resolve({ ...LOAD, id: 9, outcome: 'staged', staged: [9], message: 'Changed' } as never);
      });
      await start();
      await waitFor(() => {
        expect(sent).toHaveBeenCalledOnce();
        expect(queryClient.getQueryData(['me'])).toMatchObject({ user: { id: 'next' } });
      });
      await act(() => new Promise((done) => setTimeout(done, 100)));
      sent.mockRestore();
      expect(router.state.location.pathname).toBe(url);
      expect(loads).toEqual([]);
    });
  },
);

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

  it('links each seed file of a load that writes several', async () => {
    const outlines: DataSourceSummary = {
      ...SOURCE,
      key: 'land-outlines',
      name: 'Land outlines (DNR, PAD-US)',
      seasonal: false,
      seasons: [],
      seedFiles: ['Outlines', 'Marked areas'],
      staged: 0,
      badge: { kind: 'current', label: 'Up to date', detail: null },
    };
    server.use(
      http.get('*/api/admin/data/sources', () => HttpResponse.json([outlines])),
      http.get('*/api/admin/data/sources/land-outlines/loads', () =>
        HttpResponse.json([{ ...LOAD, id: 12, sourceKey: 'land-outlines', seasonStartYear: null, status: 'applied' }]),
      ),
    );
    renderAt('/admin/data/land-outlines');
    const first = await screen.findByRole('link', { name: 'Seed file: Outlines' });
    expect(first).toHaveAttribute('href', '/api/admin/data/loads/12/seed');
    expect(screen.getByRole('link', { name: 'Seed file: Marked areas' })).toHaveAttribute(
      'href',
      '/api/admin/data/loads/12/seed?part=1',
    );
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

  it('edits a Corps project’s hunts from the list in use, then opens its preview', async () => {
    const user = userEvent.setup();
    const corps: DataSourceSummary = {
      ...SOURCE,
      key: 'corps-lands',
      name: 'Corps of Engineers lakes',
      ways: ['form'],
      seasonal: false,
      seasons: [],
      staged: 0,
      badge: { kind: 'unchecked', label: 'Not checked', detail: 'This server doesn’t check this source' },
    };
    const project = {
      key: 'hartwell',
      land: 'Hartwell Lake (USACE)',
      name: 'Hartwell Lake',
      phone: null,
      url: null,
      permit: { needed: 'some' as const, text: null, url: null },
      rules: ['Only in the designated areas.'],
      hunts: [{ animal: 'Deer', weapon: 'Archery', during: null, note: null }],
      sources: [],
      as_of: '2026-12-15',
    };
    const input = { format: 'ga-hunts/corps-lands/v1' as const, projects: [project] };
    const posted: unknown[] = [];
    server.use(
      http.get('*/api/admin/data/sources', () => HttpResponse.json([SOURCE, corps])),
      http.get('*/api/admin/data/sources/corps-lands/current', () => HttpResponse.json({ input })),
      http.post('*/api/admin/data/sources/corps-lands/form', async ({ request }) => {
        posted.push(await request.json());
        return HttpResponse.json({ ...LOAD, id: 9, sourceKey: 'corps-lands', seasonStartYear: null }, { status: 201 });
      }),
      http.get('*/api/admin/data/loads/9', () =>
        HttpResponse.json({ ...LOAD, id: 9, sourceKey: 'corps-lands', seasonStartYear: null }),
      ),
    );
    renderAt('/admin/data/corps-lands/edit');
    expect(await screen.findByRole('heading', { name: 'Edit: Corps of Engineers lakes' })).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: /Hartwell Lake/ }));
    await user.click(screen.getByRole('button', { name: 'Add a hunt' }));
    await user.type(screen.getByRole('combobox', { name: 'Hunt 2: animal' }), 'Turkey');
    await user.type(screen.getByRole('combobox', { name: 'Hunt 2: only weapon' }), 'Archery');

    await user.click(screen.getByRole('button', { name: 'Preview changes' }));
    expect(await screen.findByRole('heading', { name: 'Corps of Engineers lakes' })).toBeInTheDocument();
    expect(posted).toEqual([
      {
        season: null,
        input: {
          ...input,
          projects: [
            {
              ...project,
              hunts: [...project.hunts, { animal: 'Turkey', weapon: 'Archery', during: null, note: null }],
            },
          ],
        },
      },
    ]);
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

  describe('the rut map', () => {
    const rut: DataSourceSummary = {
      ...SOURCE,
      key: 'rut',
      name: 'Deer rut map',
      ways: ['upload', 'form'],
      uploadExtensions: ['json', 'csv'],
      seasonal: false,
      seasons: [],
      staged: 0,
      badge: { kind: 'unchecked', label: 'Not checked', detail: 'This server doesn’t check this source' },
    };
    const input = {
      format: 'ga-hunts/rut/v1' as const,
      source: { key: 'ga-dnr-dvc-2015', name: 'DNR rut map', url: 'https://georgiawildlife.com/rut-map' },
      counties: [
        { county: 'Appling', peak_start: '11-03', low_sample: false },
        { county: 'Clay', peak_start: '10-20', low_sample: true },
      ],
    };
    const staged = { ...LOAD, id: 9, sourceKey: 'rut' as const, seasonStartYear: null };
    const handlers = () => [
      http.get('*/api/admin/data/sources', () => HttpResponse.json([SOURCE, rut])),
      http.get('*/api/admin/data/sources/rut/current', () => HttpResponse.json({ input })),
      http.get('*/api/admin/data/sources/rut/loads', () => HttpResponse.json([])),
      http.get('*/api/admin/data/loads/9', () => HttpResponse.json(staged)),
    ];

    it('fixes one county’s week and flag, then opens the preview', async () => {
      const user = userEvent.setup();
      const posted: unknown[] = [];
      server.use(
        ...handlers(),
        http.post('*/api/admin/data/sources/rut/form', async ({ request }) => {
          posted.push(await request.json());
          return HttpResponse.json(staged, { status: 201 });
        }),
      );
      renderAt('/admin/data/rut/edit');
      expect(await screen.findByText('Counties (2)')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Preview changes' })).toBeDisabled();

      await user.type(screen.getByRole('textbox', { name: 'Find a county' }), 'app');
      expect(screen.queryByText('Clay')).not.toBeInTheDocument();
      await user.click(screen.getByRole('combobox', { name: 'Appling: peak week' }));
      await user.click(await screen.findByRole('option', { name: 'Oct 20', hidden: true }));
      await user.click(screen.getByRole('switch', { name: 'Appling: less certain' }));
      expect(screen.getByText('Appling: Nov 3 → Oct 20, less certain')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Preview changes' }));
      await waitFor(() => {
        expect(posted).toHaveLength(1);
      });
      expect(posted[0]).toEqual({
        season: null,
        input: {
          ...input,
          counties: [
            { county: 'Appling', peak_start: '10-20', low_sample: true },
            { county: 'Clay', peak_start: '10-20', low_sample: true },
          ],
        },
      });
    });

    it('uploads a CSV with the map’s name, key and link, then opens the preview', async () => {
      const user = userEvent.setup();
      // The fields are read from the call: a multipart body holding a jsdom File never finishes
      // streaming under msw, so the handler doesn't read it.
      const upload = vi.spyOn(adminWrites, 'uploadLoad');
      const posted: string[] = [];
      server.use(
        ...handlers(),
        http.post('*/api/admin/data/sources/rut/upload', ({ request }) => {
          posted.push(request.headers.get('content-type') ?? '');
          return HttpResponse.json(staged, { status: 201 });
        }),
      );
      renderAt('/admin/data/rut');
      expect(await screen.findByRole('heading', { name: 'Upload a file' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Fix a county' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Upload and preview' })).toBeDisabled();

      // Mantine's FileInput is a button over a hidden file input.
      const picker = document.querySelector<HTMLInputElement>('input[type="file"]');
      if (!picker) throw new Error('no file input');
      await user.upload(
        picker,
        new File(['county,peak_start,low_sample\nAppling,11/3,no'], 'rut-2027.csv', { type: 'text/csv' }),
      );
      const key = await screen.findByRole('textbox', { name: /^Map key/ });
      expect(key).toHaveValue('ga-dnr-dvc-2015');
      await user.clear(key);
      await user.type(key, 'ga-dnr-2027');
      await user.click(screen.getByRole('button', { name: 'Upload and preview' }));
      await waitFor(() => {
        expect(posted).toHaveLength(1);
      });
      expect(posted[0]).toMatch(/^multipart\/form-data/);
      const [sourceKey, file, fields] = upload.mock.calls[0] ?? [];
      expect(sourceKey).toBe('rut');
      expect(file?.name).toBe('rut-2027.csv');
      expect(fields).toEqual({
        season: null,
        sourceKey: 'ga-dnr-2027',
        sourceName: 'DNR rut map',
        sourceUrl: 'https://georgiawildlife.com/rut-map',
      });
      expect(await screen.findByRole('button', { name: 'Apply' })).toBeInTheDocument();
      upload.mockRestore();
    });
  });

  describe('the acorn survey', () => {
    const base = {
      ...SOURCE,
      uploadExtensions: [],
      staged: 0,
      badge: { kind: 'unchecked' as const, label: 'Not checked', detail: null },
    };
    const mast: DataSourceSummary = { ...base, key: 'mast', name: 'Acorn survey', ways: ['form'], seasons: [2026] };
    const routes: DataSourceSummary = {
      ...base,
      key: 'mast-routes',
      name: 'Acorn survey routes',
      ways: ['form'],
      seasonal: false,
      seasons: [],
    };
    const table = {
      routes: [
        { route: 'Allatoona', wma: 'Allatoona WMA', counties: [] },
        { route: 'Blue Ridge Lake', wma: null, counties: ['Fannin'] },
      ],
    };
    const staged = { ...LOAD, id: 9, sourceKey: 'mast' as const, seasonStartYear: 2027 };
    const handlers = () => [
      http.get('*/api/admin/data/sources', () => HttpResponse.json([SOURCE, routes, mast])),
      http.get('*/api/admin/data/sources/mast-routes/current', () => HttpResponse.json({ input: table })),
      // No survey held for 2027 yet: the form starts from the route table.
      http.get('*/api/admin/data/sources/mast/current', () => HttpResponse.json({ input: null })),
      http.get('*/api/admin/data/loads/9', () => HttpResponse.json(staged)),
    ];

    it('types a new year’s survey from the route table, with a pasted row, then opens the preview', async () => {
      const user = userEvent.setup();
      const posted: unknown[] = [];
      server.use(
        ...handlers(),
        http.post('*/api/admin/data/sources/mast/form', async ({ request }) => {
          posted.push(await request.json());
          return HttpResponse.json(staged, { status: 201 });
        }),
      );
      renderAt('/admin/data/mast/edit');
      expect(await screen.findByRole('cell', { name: 'Blue Ridge Lake' })).toBeInTheDocument();
      expect(screen.getByRole('combobox', { name: 'Survey year' })).toHaveValue('2027 (new)');
      expect(screen.getByText(/^0 of 30 ratings typed/)).toBeInTheDocument();

      await user.selectOptions(screen.getByRole('combobox', { name: 'Allatoona: Total oak' }), 'Good');
      await user.type(
        screen.getByRole('textbox', { name: /^Paste from a spreadsheet/ }),
        'North Georgia,Good,Fair,Fair,Good,Fair',
      );
      await user.click(screen.getByRole('button', { name: 'Fill in' }));
      expect(screen.getByText('Filled 1 rows.')).toBeInTheDocument();
      expect(screen.getByText(/^6 of 30 ratings typed/)).toBeInTheDocument();
      await user.type(screen.getByLabelText(/^Surveyed on/), '2027-09-07');
      await user.type(screen.getByRole('textbox', { name: /^DNR's PDF/ }), 'https://georgiawildlife.com/mast-2027.pdf');

      await user.click(screen.getByRole('button', { name: 'Preview changes' }));
      await waitFor(() => {
        expect(posted).toHaveLength(1);
      });
      const blank = { white_oak: null, red_oak: null, chestnut_oak: null, total_oak: null, hickory: null };
      expect(posted[0]).toEqual({
        season: 2027,
        input: {
          season: 2027,
          surveyed_on: '2027-09-07',
          pdf: 'https://georgiawildlife.com/mast-2027.pdf',
          routes: [
            { route: 'Allatoona', ...blank, total_oak: 'Good' },
            { route: 'Blue Ridge Lake', ...blank },
          ],
          ecoregions: [
            { ecoregion: 'blue_ridge', ...blank },
            { ecoregion: 'ridge_valley', ...blank },
            { ecoregion: 'upper_piedmont', ...blank },
          ],
          north_georgia: {
            white_oak: 'Good',
            red_oak: 'Fair',
            chestnut_oak: 'Fair',
            total_oak: 'Good',
            hickory: 'Fair',
          },
        },
      });
    });

    it('adds a region route to the route table, then opens the preview', async () => {
      const user = userEvent.setup();
      const posted: unknown[] = [];
      server.use(
        ...handlers(),
        http.post('*/api/admin/data/sources/mast-routes/form', async ({ request }) => {
          posted.push(await request.json());
          return HttpResponse.json({ ...staged, sourceKey: 'mast-routes', seasonStartYear: null }, { status: 201 });
        }),
      );
      renderAt('/admin/data/mast-routes/edit');
      expect(await screen.findByText('Routes (2)')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Preview changes' })).toBeDisabled();

      await user.type(screen.getByRole('textbox', { name: 'Add a route' }), 'Burnt Mountain');
      await user.click(screen.getByRole('button', { name: 'Add' }));
      await user.type(screen.getByRole('textbox', { name: 'Burnt Mountain: counties' }), 'Pickens, Dawson');
      expect(screen.getByText('+ Burnt Mountain')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Preview changes' }));
      await waitFor(() => {
        expect(posted).toHaveLength(1);
      });
      expect(posted[0]).toEqual({
        season: null,
        input: {
          routes: [...table.routes, { route: 'Burnt Mountain', wma: null, counties: ['Pickens', 'Dawson'] }],
        },
      });
    });
  });

  describe('the bear harvest summary', () => {
    const bear: DataSourceSummary = {
      ...SOURCE,
      key: 'bear',
      name: 'Bear harvest summary',
      ways: ['upload', 'form'],
      uploadExtensions: ['pdf'],
      seasons: [2025],
      staged: 1,
      badge: { kind: 'review', label: 'New data to review', detail: null },
    };
    const read = {
      season: 2026,
      pdf: 'https://georgiawildlife.com/bear-2026.pdf',
      county_table: 'all' as const,
      county_subtotal: { female: 6, male: 7 },
      wma_subtotal: { female: 3, male: 5 },
      counties: [
        { county: 'Union', female: 2, male: 3 },
        { county: 'Dawson', female: null, male: null },
      ],
      wmas: [{ wma: 'Cohutta', female: 3, male: 5 }],
      zones: [{ season: 2026, north: 401, central: 3, south: 120 }],
    };
    const errors = ['Type these counties from the PDF: Dawson'];
    const staged = {
      ...LOAD,
      id: 11,
      sourceKey: 'bear' as const,
      seasonStartYear: 2026,
      origin: 'upload' as const,
      preview: { ...LOAD.preview, errors },
    };

    it('sends a staged PDF read with errors to the form, where staff type the rows it couldn’t place', async () => {
      const user = userEvent.setup();
      const posted: unknown[] = [];
      server.use(
        http.get('*/api/admin/data/sources', () => HttpResponse.json([SOURCE, bear])),
        http.get('*/api/admin/data/loads/11', () => HttpResponse.json(staged)),
        http.get('*/api/admin/data/sources/bear/current', ({ request }) =>
          HttpResponse.json({ input: new URL(request.url).searchParams.get('load') === '11' ? read : null }),
        ),
        http.post('*/api/admin/data/sources/bear/form', async ({ request }) => {
          posted.push(await request.json());
          return HttpResponse.json({ ...staged, id: 12, preview: LOAD.preview }, { status: 201 });
        }),
      );
      renderAt('/admin/data/loads/11');
      expect(await screen.findByText(errors[0] ?? '')).toBeInTheDocument();
      await user.click(screen.getByRole('link', { name: 'Finish in the form' }));

      expect(await screen.findByText(/^From load #11/)).toBeInTheDocument();
      expect(screen.getByText('1 rows to type from the PDF: Dawson')).toBeInTheDocument();
      expect(screen.getAllByText('Rows don’t add up to the SubTotal row')).toHaveLength(1);
      await user.type(screen.getByRole('textbox', { name: 'Dawson: female' }), '4');
      await user.type(screen.getByRole('textbox', { name: 'Dawson: male' }), '4');
      expect(screen.getByText('Every row is typed.')).toBeInTheDocument();
      expect(screen.getAllByText('Rows add up')).toHaveLength(2);

      await user.click(screen.getByRole('button', { name: 'Preview changes' }));
      await waitFor(() => {
        expect(posted).toHaveLength(1);
      });
      expect(posted[0]).toEqual({
        season: 2026,
        input: { ...read, counties: [read.counties[0], { county: 'Dawson', female: 4, male: 4 }] },
      });
    });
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

  it('previews nothing in the name of whoever signed in here while the spelling was saved', async () => {
    const next = { config: INVITE_CONFIG, user: meUser({ id: 'next', name: 'Next Staff' }) };
    let aliases = 0;
    let previews = 0;
    server.use(
      http.get('*/api/admin/data/sources', () => HttpResponse.json([SOURCE])),
      http.get('*/api/admin/data/loads/7', () => HttpResponse.json(LOAD)),
      http.post('*/api/admin/data/aliases', () => {
        aliases++;
        server.use(meHandler(next));
        queryClient.setQueryData(['me'], next);
        return HttpResponse.json({}, { status: 201 });
      }),
      http.post('*/api/admin/data/loads/7/preview', () => {
        previews++;
        return HttpResponse.json(LOAD);
      }),
    );
    const queryClient = renderAt('/admin/data/loads/7');
    await userEvent.click(await screen.findByRole('button', { name: 'Not one of ours' }));
    await waitFor(() => {
      expect(aliases).toBe(1);
    });
    await act(() => new Promise((done) => setTimeout(done, 100)));
    expect(previews).toBe(0);
  });
});
